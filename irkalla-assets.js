/* Irkalla — shared, reference-counted resources of the kingdom's districts (U2 Returnless Road, U3 Hubur…).
   ---------------------------------------------------------------------------------------------
   One copy of each heavy resource for every district that shows it, loaded once, released when the last
   district that holds it lets go (far-first: a district releases what it holds when Sîn is past its UNLOAD
   distance; the resource is disposed only when no other district still holds it):
     'terrain-layers'   the six ground + six rock PBR layers (KTX2 2D arrays) and their measured means
     'kit:<name>'       one photogrammetry rock of assets/irkalla/u2/kit (its LOD meshes, its maps, the
                        rock-sheet palette shared with the terrain), with its kit.json entry
     'props'            the relic pack (u2-relics.glb + its two KTX2 sheets, one material) and the ruin pack
                        (u2-ruins.glb, its own KTX2 maps), keyed meshes <Piece>_<lod>
   Nothing here is re-encoded: the approved assets are read as shipped.
   acquire(key) resolves to the resource and must be paired with exactly one release(key).
   Classic script; reads window.THREE when called. */
(function (root) {
  'use strict';
  const BASE = 'assets/irkalla/u2/';
  const entries = new Map();          // key → { refs, promise, value, dispose }
  const url = p => root.__sinAsset ? root.__sinAsset(p) : p;
  const MAP_KEYS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'];

  function acquire(key, load) {
    let e = entries.get(key);
    if (!e) {
      e = { refs: 0, value: null, dispose: null, promise: null };
      e.promise = load().then(r => {
        e.value = r.value; e.dispose = r.dispose;
        if (e.refs <= 0) { if (entries.get(key) === e) entries.delete(key); r.dispose(); }   // every holder let go meanwhile
        return r.value;
      }, err => { if (entries.get(key) === e) entries.delete(key); throw err; });
      entries.set(key, e);
    }
    e.refs++;
    return e.promise;
  }
  function release(key) {
    const e = entries.get(key);
    if (!e) return;
    if (--e.refs > 0) return;
    entries.delete(key);
    if (e.dispose) e.dispose();                     // a load still in flight disposes itself when it lands
  }
  const stats = () => Object.fromEntries([...entries].map(([k, e]) => [k, e.refs]));

  let meshopt = null;
  function decoder() {
    if (!meshopt) meshopt = (async () => {
      if (!root.MeshoptDecoder) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/meshopt_decoder.js'; s.onload = ok; s.onerror = () => bad(new Error('meshopt decoder')); document.head.appendChild(s); });
      await root.MeshoptDecoder.ready;
      return root.MeshoptDecoder;
    })().catch(err => { meshopt = null; throw err; });
    return meshopt;
  }
  async function gltfLoader(T, renderer) {
    const [K, M] = await Promise.all([root.SinIrkallaAtmosphere.ktx2(T, renderer), decoder()]);
    return new T.GLTFLoader().setMeshoptDecoder(M).setKTX2Loader(K);
  }
  function disposeScene(scene) {
    const textures = new Set();
    scene.traverse(o => {
      o.geometry?.dispose();
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) { for (const k of MAP_KEYS) if (m[k]) textures.add(m[k]); m.dispose(); }
    });
    textures.forEach(t => t.dispose());
  }

  // Kurnugi and the Seven Gates use the same immutable source meshes and texture atlas.
  const CITY_MODELS = { walls:'assets/اسوار ارض اللاعوده.glb', furniture:'assets/اثاث ارض اللاعودة.glb' };
  function cityModel(T, renderer, name) {
    return acquire('city-'+name, async () => {
      const loader = await gltfLoader(T,renderer);
      const value = await loader.loadAsync(url(CITY_MODELS[name]));
      value.scene.updateMatrixWorld(true);
      return { value, dispose:()=>disposeScene(value.scene) };
    });
  }
  function cityReliefs(T) {
    return acquire('city-reliefs',async()=>{
      const value = await new T.TextureLoader().loadAsync(url('assets/نقوش ارض اللاعودة.JPG'));
      value.colorSpace = T.SRGBColorSpace;
      value.anisotropy = 4;
      return { value,dispose:()=>value.dispose() };
    });
  }
  function cityAtlas(T) {
    return acquire('city-atlas',async()=>{
      const loader = new T.ImageLoader();
      const [a,b] = await Promise.all(['assets/خامات ارضية اللاعودة.JPG','assets/خامات ارضية اللاعوده 2.JPG']
        .map(asset=>loader.loadAsync(url(asset))));
      const w = Math.max(a.width,b.width), h = a.height+b.height;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(a,0,0);
      ctx.drawImage(b,0,a.height);
      const texture = new T.CanvasTexture(canvas);
      texture.name = 'U4_U5_GroundAtlas';
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = 8;
      texture.minFilter = T.LinearMipmapLinearFilter;
      const value = { texture, soil:[a.width/w,a.height/h,0,b.height/h], paving:[b.width/w,b.height/h,0,0] };
      return { value,dispose:()=>texture.dispose() };
    });
  }

  function huburPlants(T, renderer) {
    return acquire('hubur-plants', async () => {
      const [loader, ktx] = await Promise.all([gltfLoader(T, renderer), root.SinIrkallaAtmosphere.ktx2(T, renderer)]);
      const model = await loader.loadAsync(url('assets/irkalla/u3/hubur-plants.glb'));
      try {
        const ground = await ktx.loadAsync(url('assets/irkalla/u3/hubur-ground.ktx2'));
        ground.wrapS = ground.wrapT = T.RepeatWrapping;
        ground.anisotropy = 4;
        ground.colorSpace = T.NoColorSpace;
        const textures = new Set([ground]);
        model.scene.traverse(o => { if (o.material) for (const k of MAP_KEYS) if (o.material[k]) textures.add(o.material[k]); });
        return {value:{scene:model.scene, ground, textures}, dispose() { disposeScene(model.scene); ground.dispose(); }};
      } catch (error) {
        disposeScene(model.scene);
        throw error;
      }
    });
  }

  // ---------------------------------------------------------------- terrain layers
  function terrainLayers(T, renderer) {
    return acquire('terrain-layers', async () => {
      const K = await root.SinIrkallaAtmosphere.ktx2(T, renderer);
      const [meta, gAlb, gNrh, rAlb, rNrh] = await Promise.all([fetch(url(BASE + 'terrain-layers.json')).then(r => r.json()),
        ...['ground-albedo', 'ground-nrh', 'rock-albedo', 'rock-nrh'].map(n => K.loadAsync(url(BASE + 'terrain-' + n + '.ktx2')))]);
      // world-space tiling, trilinear mips; 8× anisotropy on the grazing ground (measured: removes the moiré)
      for (const t of [gAlb, gNrh, rAlb, rNrh]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; }
      gAlb.colorSpace = rAlb.colorSpace = T.SRGBColorSpace; gNrh.colorSpace = rNrh.colorSpace = T.NoColorSpace;
      return { value: { meta, groundAlbedo: gAlb, groundNrh: gNrh, rockAlbedo: rAlb, rockNrh: rNrh,
        groundMean: meta.ground.map(l => l.meanLinear), rockMean: meta.rock.map(l => l.meanLinear) },
        dispose() { for (const t of [gAlb, gNrh, rAlb, rNrh]) t.dispose(); } };
    });
  }

  // ---------------------------------------------------------------- photogrammetry rock kit
  let kitMetaPromise = null;
  function kitMeta() {
    if (!kitMetaPromise) kitMetaPromise = (async () => {
      const local = new URLSearchParams(root.location?.search || '').get('u2RockKit') === 'local';
      const read = async dir => {
        const r = await fetch(url(BASE + dir + '/kit.json'));
        if (!r.ok) throw new Error('Irkalla rock kit: ' + dir + ' (' + r.status + ')');
        return (await r.json()).assets.map(a => [a.name, { ...a, dir }]);
      };
      return { local, assets: new Map((await Promise.all(['kit', ...(local ? ['local'] : [])].map(read))).flat()) };
    })().catch(err => { kitMetaPromise = null; throw err; });
    return kitMetaPromise;
  }
  // The scans' own albedo, kept, with the green cast of the source photographs neutralised and the kingdom's
  // rock sheet blended in near the eye (the terrain's rock layers: the scans and the slopes read as one rock).
  function scanPalette(material, rockAlbedo, layer, strength) {
    material.onBeforeCompile = shader => {
      shader.uniforms.uRockSheet = { value: rockAlbedo };
      shader.uniforms.uRockLayer = { value: layer };
      shader.uniforms.uRockStrength = { value: strength };
      shader.vertexShader = 'varying vec3 vScanPosition;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvScanPosition = (instanceMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = `
        varying vec3 vScanPosition;
        uniform highp sampler2DArray uRockSheet;
        uniform float uRockLayer, uRockStrength;
        float scanHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float scanNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(scanHash(i), scanHash(i + vec2(1, 0)), f.x), mix(scanHash(i + vec2(0, 1)), scanHash(i + vec2(1, 1)), f.x), f.y); }
      ` + shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        vec3 rock = diffuseColor.rgb;
        float green = smoothstep(.012, .082, rock.g - rock.r);
        float lightness = dot(rock, vec3(.3, .59, .11));
        rock = mix(rock, lightness * vec3(1.05, .96, .86), green);
        vec3 n = abs(normalize(cross(dFdx(vScanPosition), dFdy(vScanPosition)) + vec3(1e-7)));
        vec2 scanUv = n.y > max(n.x, n.z) ? vScanPosition.xz : n.x > n.z ? vScanPosition.zy : vScanPosition.xy;
        float strength = uRockStrength * (1.0 - smoothstep(95.0, 260.0, length(vViewPosition)));
        if (strength > .005) {
          vec2 uv = scanUv * .14;
          vec3 ore = textureGrad(uRockSheet, vec3(uv, uRockLayer), dFdx(scanUv) * .14, dFdy(scanUv) * .14).rgb;
          rock = mix(rock, ore * (.58 + .8 * smoothstep(.025, .36, lightness)), strength);
        }
        // the Hubur (local y = 0): a wet band over the waterline (wavy, splashed higher in streaks), the rock
        // under the water absorbed by depth (red first: the river's teal), a little silt
        float wy = vScanPosition.y, wn = scanNoise(vScanPosition.xz * 0.9 + vScanPosition.y * 0.3) * 0.6 + scanNoise(vScanPosition.xz * 0.23) * 0.4;
        float scanWet = (1.0 - smoothstep(0.1 + 0.25 * wn, 0.55 + 0.9 * wn, wy)) * step(-0.2, wy);
        rock *= mix(1.0, 0.56, scanWet);
        float under = 1.0 - smoothstep(-0.12, 0.04, wy);
        if (under > 0.0) {
          float dd = clamp(-wy, 0.0, 10.0);
          rock = mix(rock, rock * exp(-dd * vec3(0.42, 0.22, 0.19)) * 0.8 + vec3(0.006, 0.012, 0.013) * smoothstep(0.0, 3.0, dd), under);
        }
        diffuseColor.rgb = rock;
      `).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.3, scanWet * 0.85);`);
    };
    material.customProgramCacheKey = () => 'u2-scan-sheet-wet';
  }
  function kit(T, renderer, name) {
    return acquire('kit:' + name, async () => {
      const [{ assets }, loader] = await Promise.all([kitMeta(), gltfLoader(T, renderer)]);
      const meta = assets.get(name);
      if (!meta) throw new Error('Missing Irkalla rock asset ' + name);
      const layers = await terrainLayers(T, renderer);          // the palette's rock sheet: held with the rock
      let gl;
      try { gl = await loader.loadAsync(url(BASE + meta.dir + '/' + name + '.glb')); }
      catch (err) { release('terrain-layers'); throw err; }
      const sc = gl.scene; sc.updateMatrixWorld(true);
      const levels = [], materials = [], textures = new Set();
      sc.traverse(o => {
        if (!o.isMesh) return;
        const m = /_LOD(\d)$/.exec(o.name) || /_LOD(\d)$/.exec(o.parent?.name || '');
        if (!m) return;
        levels[+m[1]] = { geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() };
        if (!materials.includes(o.material)) {
          const moss = /rock_face|namaqualand_cliff_01/.test(name);
          scanPalette(o.material, layers.rockAlbedo, /rock_face_02|sandstone/.test(name) ? 1 : 0, moss ? .62 : .28);
          materials.push(o.material);
        }
        for (const k of MAP_KEYS) if (o.material[k]) textures.add(o.material[k]);
      });
      return { value: { name, meta, levels: levels.filter(Boolean), textures: [...textures] },
        dispose() { disposeScene(sc); release('terrain-layers'); } };
    });
  }

  // ---------------------------------------------------------------- relic and ruin packs
  // every mesh of a pack with its node transform (KHR_mesh_quantization: the node matrix dequantises),
  // keyed by the named node above it (<prefix><Piece>_LOD<k>)
  function collect(scene, prefix, into) {
    scene.updateMatrixWorld(true);
    const re = new RegExp('^' + prefix + '(.+)_LOD(\\d)$');
    scene.traverse(o => {
      if (!o.isMesh) return;
      let n = o; while (n && !re.test(n.name)) n = n.parent;
      if (!n) return;
      const key = n.name.replace(re, '$1_$2');
      (into[key] = into[key] || []).push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() });
    });
  }
  function props(T, renderer) {
    return acquire('props', async () => {
      const [K, loader] = await Promise.all([root.SinIrkallaAtmosphere.ktx2(T, renderer), gltfLoader(T, renderer)]);
      const [relics, ruins, base, normal] = await Promise.all([loader.loadAsync(url(BASE + 'u2-relics.glb')), loader.loadAsync(url(BASE + 'u2-ruins.glb')),
        K.loadAsync(url(BASE + 'props-basecolor.ktx2')), K.loadAsync(url(BASE + 'props-normal.ktx2'))]);
      base.colorSpace = T.SRGBColorSpace; normal.colorSpace = T.NoColorSpace;
      base.flipY = normal.flipY = false;
      // the relic pack's own material, as authored: double-sided, glTF normal map (green up, derivative tangents:
      // the same y flip three's GLTFLoader applies), roughness from its flat metal-roughness map (0.72, metal 0)
      const relicMaterial = new T.MeshStandardMaterial({ name: 'U2_Relics', map: base, normalMap: normal, normalScale: new T.Vector2(1, -1),
        roughness: 0.72, metalness: 0, side: T.DoubleSide, envMapIntensity: 1.0 });
      const parts = {};
      collect(relics.scene, 'U2_', parts);
      collect(ruins.scene, 'U2R_', parts);
      const textures = new Set([base, normal]);
      ruins.scene.traverse(o => { if (o.material) for (const k of MAP_KEYS) if (o.material[k]) textures.add(o.material[k]); });
      return { value: { parts, relicMaterial, textures: [...textures] },
        dispose() { disposeScene(relics.scene); disposeScene(ruins.scene); relicMaterial.dispose(); base.dispose(); normal.dispose(); } };
    });
  }

  root.SinIrkallaAssets = { acquire, release, stats, decoder, gltfLoader, cityModel, cityReliefs, cityAtlas, huburPlants, terrainLayers, kit, kitMeta, props, scanPalette, collect };
})(typeof window !== 'undefined' ? window : globalThis);
