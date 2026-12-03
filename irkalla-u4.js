/* Kurnugi — the authored ruins collection arranged on the existing U4 approach. */
(function (root) {
  'use strict';
  const MODEL = 'assets/اثاث ارض اللاعودة.glb';
  const GROUND = 'assets/خامات ارضية اللاعودة.JPG';
  const RELIEFS = 'assets/نقوش ارض اللاعودة.JPG';
  const HEADING = Math.atan2(44, 60), S = Math.sin(HEADING), C = Math.cos(HEADING);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const q = clamp((x - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
  const point = (a, u, v) => [a[0] - C * u + S * v, a[2] + S * u + C * v];
  const local = (a, x, z) => [-C * (x - a[0]) + S * (z - a[2]), S * (x - a[0]) + C * (z - a[2])];
  function within(a, x, z, pad = 0) {
    const [u, v] = local(a, x, z);
    return Math.abs(u) < 51 + pad && v > -62 - pad && v < 58 + pad;
  }

  // Local u faces screen-right from the road. Each group is placed independently in the composition.
  // [asset, u, v, scale (or x/y/z), turn, embed, collision footprint]
  const LAYOUT = [
    ['Processional_Temple_Gate', 0, 24.2, [3.18, 3.04, 2.25], 0, 0],
    ['Ruined_Stairway', 0, 13.7, [2.52, 1.58, 8.5], 0, .06],
    ['Lamassu_Fortified_Wall', -27.3, 12.4, [2.87, 3.35, 2.65], .22, .28, [8.2, 1.55]],
    ['Ruined_Double_Arch_Wall', -27.5, 31, [3.52, 4.9, 3], -.12, .24, [11, 1.45]],
    ['Ruined_Double_Arch_Wall', 26, 31.4, [3.64, 4.7, 3.2], .13, .34, [11.1, 1.53]],
    ['Ruined_Double_Arch_Wall', 44, 34.7, [2.55, 3.28, 3], -.31, .35, [7.6, 1.37]],
    ['Ruined_Double_Arch_Wall', -41.4, 45, [3.4, 3.8, 3], .24, .35, [10.8, 1.5]],
    ['Ruined_Double_Arch_Wall', 35, 49, [4.8, 3.95, 3], -.22, .35, [15.4, 1.5]],
    ['Ruined_Rectangular_Portal', -11.7, -5.9, 2.2, .14, .12],
    ['Four_Bay_Colonnade', 18.9, 6.2, [3.37, 3.27, 2.4], -.66, .13],
    ['Inscribed_Royal_Stela', 19.7, -14.7, 2.05, -.21, .17, [.97, .29]],
    ['Inscribed_Royal_Stela', -8.2, -25.3, 1.02, .18, .34, [.56, .27]],
    ['Ruined_Double_Arch_Wall', 14.8, -25.8, 1.04, -.24, .20, [3.12, .43]],
    ['Column_Tall_Capital', 9.8, -5.7, 1.75, .19, .15, [.53, .53]],
    ['Column_Small_Capital', 6.9, -1.8, 1.74, -.32, .14, [.48, .48]],
    ['Column_Broken_Medium', 7.3, -6.9, 1.36, -.12, .20, [.48, .48]],
    ['Column_Broken_Stump', 13.5, -10.2, 1.35, .31, .17, [.47, .47]],
    ['Column_Broken_Tall', -12.3, 2.3, 1.75, .26, .18, [.54, .54]],
    ['Column_Broken_Medium', -17.2, 5.7, 1.35, .38, .23, [.41, .42]],
    ['Column_Broken_Stump', -4.9, 2.1, 1.15, .4, .29, [.49, .49]],
    ['Dead_Gnarled_Tree', -8.9, -31.5, 2.88, -.23, .24, [.63, .68]],
    ['Fallen_Royal_Head', -6.6, -32.9, [1.31, 1.36, 1.42], .32, 1.19, [1.62, .59]],
    ['Carved_Stone_Trough', -6, -39.1, 1.10, -.32, .39, [1.93, .49]],
    ['Relief_Drum_Pedestal', 4.8, -37.4, 1.31, .09, .12, [1.19, 1.19]],
    ['Brazier_With_Fire', 6.7, -30.7, 1.10, .08, .12, [.68, .68]],
    ['Brazier_Unlit', 8.6, -29.3, 1.22, -.24, .13, [.76, .76]],
    ['Tattered_Sun_Banner', 16.6, -16.4, 1.81, .20, .12, [.29, .29]],
    ['Brazier_With_Fire', -2.4, 19.5, .63, -.33, -3.34, [.39, .39]],
    ['Brazier_With_Fire', 2.2, 19.5, .61, .51, -3.34, [.39, .39]],
    ['Fallen_Masonry_Rubble', -12.4, -11.3, 1.39, -.37, .46, [2.6, .62]],
    ['Fallen_Masonry_Rubble', 12, -32.1, 1.51, .26, .43, [2.65, .73]],
    ['Fallen_Masonry_Rubble', 6.1, -11.4, .92, -.49, .33],
    ['Fallen_Masonry_Rubble', -19.7, 1.5, 1.72, .18, .55],
    ['Fallen_Masonry_Rubble', 14.5, 12.3, 1.86, -.42, .48],
    ['Fallen_Masonry_Rubble', -10.5, 17.3, 1.36, .29, .42],
    ['Fallen_Masonry_Rubble', -4.2, -35.3, .65, -.22, .22],
    ['Fallen_Masonry_Rubble', 6.1, -43.1, .92, .40, .27],
    ['Fallen_Masonry_Rubble', 6.9, -22.2, 1.08, .26, .34],
    ['Boulder_Low', -4.5, -27.6, .77, .32, .31],
    ['Boulder_Upright', -8.2, -34.5, 1.31, -.05, .55, [.85, .59]],
    ['Boulder_Low', -3.95, -30.1, 1.2, .70, .48, [.94, .36]],
    ['Boulder_Upright', 10.7, -39.6, 1.85, -.29, .56, [1.51, .78]],
    ['Boulder_Low', 7.6, -42.7, 1.13, .55, .32, [1.00, .39]],
    ['Boulder_Upright', 18.9, -19.1, 1.66, -.49, .46, [1.28, .72]],
    ['Boulder_Low', -13.4, -33.8, 1.45, .43, .49],
    ['Dry_Reeds_Tall', -6.6, -42.2, .86, -.47, .18],
    ['Dry_Reeds_Tall', 8, -39.3, .91, .29, .14],
    ['Dry_Reeds_Tall', -9.9, -34.8, 1.06, -.26, .17],
    ['Dry_Reeds_Tall', 11.0, -34.3, .72, .45, .14],
    ['Dry_Grass_Clump', -3.7, -38.4, .60, .14, .11],
    ['Dry_Grass_Clump', 3.9, -41.4, .61, -.61, .12],
    ['Dry_Grass_Clump', 4.3, -28.0, .72, .42, .14],
    ['Dry_Grass_Clump', -5.5, -23.2, .68, -.33, .16],
    ['Dry_Thorn_Bush', 12.8, -20.4, .84, .35, .18],
    ['Dry_Thorn_Bush', -13.9, -13.7, .69, -.45, .16]
  ];

  function backdrop(a,x,z,pad = 0) {
    const [u,v] = local(a,x,z);
    return Math.abs(u) < 178 + pad && v > 44 - pad && v < 286 + pad;
  }
  function lightWeight(a,x,z) {
    const [u,v] = local(a,x,z);
    return (1-smooth(34,69,Math.abs(u))) * smooth(-81,-51,v) * (1-smooth(47,76,v));
  }
  const id = 'U4', YAW = HEADING + Math.PI;
  const UP = 3.45;
  // Match the original stair and keep its side routes at grade. The shallow terrace behind the façade also
  // lets players exit the central portal, independently of the original road to the Seven Gates.
  function terrain(a, grid, I) {
    const { nx, nz, h } = grid, { minX, cell } = I.WORLD;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = minX + i * cell, z = -j * cell;
      if (Math.abs(x - a[0]) > 292 || z < a[2] - 145 || z > a[2] + 285) continue;
      const [u, v] = local(a, x, z);
      const k = j * nx + i;
      const w = (1 - smooth(37, 56, Math.abs(u))) * smooth(-64, -42, v) * (1 - smooth(51, 70, v));
      const plaza = a[1] - .40 * (1 - smooth(-42, 0, v));
      const terrace = UP * smooth(16.6, 20.1, v) * (1 - smooth(29, 43, v)) * (1 - smooth(17.5, 29, Math.abs(u)));
      h[k] += w * (plaza + terrace - h[k]);
    }
  }

  const stoneShader = `
    varying vec3 u4StonePoint;
    uniform sampler2D u4Reliefs;
    vec3 u4WallTile(vec2 p, vec2 cell) {
      return texture2D(u4Reliefs, (cell + .07 + fract(p) * .86) / vec2(4.,3.)).rgb;
    }
  `;
  function wallMaterial(m, atlas) {
    m.onBeforeCompile = shader => {
      shader.uniforms.u4Reliefs = { value: atlas };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 u4StonePoint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nu4StonePoint=position;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + stoneShader)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 u4Abs = abs(normalize(cross(dFdx(u4StonePoint), dFdy(u4StonePoint))));
          vec2 u4Projection = (u4Abs.y > max(u4Abs.x,u4Abs.z) ? u4StonePoint.xz :
            u4Abs.x > u4Abs.z ? u4StonePoint.zy : u4StonePoint.xy) * 2.4;
          vec3 u4Masonry = u4WallTile(u4Projection, vec2(1.,1.));
          diffuseColor.rgb *= mix(vec3(1.), clamp(u4Masonry * 3.8, .48, 1.46), .63);`);
    };
    m.customProgramCacheKey = () => 'u4-reliefs-v1';
  }

  function disposeImported(scene) {
    const materials = new Set(), geometry = new Set(), textures = new Set();
    scene.traverse(o => {
      if (o.geometry) geometry.add(o.geometry);
      if (o.material) for (const m of [o.material].flat()) materials.add(m);
    });
    for (const m of materials) {
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
      m.dispose();
    }
    for (const g of geometry) g.dispose();
    for (const t of textures) t.dispose();
  }

  function create(T, ctx) {
    const I = root.SinIrkalla, a = I.ANCHOR.U4, group = new T.Group();
    group.name = 'U4_ReturnlessLand_Authored';
    const state = { phase: 'idle', placements: LAYOUT.length, triangles: 0, draws: 0, error: null };
    const url = src => root.__sinAsset ? root.__sinAsset(src) : src;
    const lightDirection = [S, C];
    const samples = [], flames = new Map();
    let scene = null, pending = null, textures = [], active = false, disposed = false, clock = 0;
    const floor = (x,z) => I.sampleGrid(ctx.grid,x,z);
    const base = (name, x, z, embed) => name === 'Processional_Temple_Gate' ? a[1] + UP - .04 : floor(x,z) - embed;
    const boxes = [];
    function solid(u,v,hx,hz,y,h,yaw) {
      const [cx,cz] = point(a,u,v);
      boxes.push({ cx, cz, hx, hz, y0:y-.15, y1:y+h, yaw, c:Math.cos(yaw), s:Math.sin(yaw), tag:'u4-authored' });
    }
    for (const [name,u,v,scale,turn,embed,shape] of LAYOUT) {
      if (!shape) continue;
      const [x,z] = point(a,u,v), y = base(name,x,z,embed);
      solid(u,v,...shape,y, Math.max(.62, (Array.isArray(scale) ? scale[1] : scale) * 2.1-embed),YAW+turn);
    }
    // The portal colliders leave the actual openings free. There are no visible collision proxies.
    solid(-10.3,-5.7,.66,.51, a[1],6,YAW+.14);
    solid(-13.1,-6.1,.66,.51, a[1],6,YAW+.14);
    solid(-10.7,24.2,6.5,1.87,a[1]+2.1,15,YAW);
    solid(10.7,24.2,6.5,1.87,a[1]+2.1,15,YAW);
    // The four retained colonnade bases, never the open arcade bays.
    for (const x of [-5.1,-1.7,1.7,5.1]) {
      const u=18.9+x*Math.cos(-.66), v=6.2+x*Math.sin(-.66);
      solid(u,v,.46,.46,a[1]-.5,7,YAW-.66);
    }

    function clear() {
      ctx.material().userData.setU4Ground?.(null);
      group.removeFromParent();
      for (const o of group.children) if (o.isInstancedMesh) o.dispose();
      group.clear();
      if (scene) disposeImported(scene);
      for (const t of textures) t.dispose();
      scene = null; textures = []; flames.clear(); samples.length = 0;
    }
    async function load() {
      state.phase = 'loading';
      state.error = null;
      const loader = await root.SinIrkallaAssets.gltfLoader(T, ctx.renderer());
      if (disposed) return;
      const image = new T.TextureLoader();
      const [model, ground, reliefs] = await Promise.allSettled([
        loader.loadAsync(url(MODEL)), image.loadAsync(url(GROUND)), image.loadAsync(url(RELIEFS))
      ]);
      const results = [model,ground,reliefs];
      scene = model.value?.scene || null;
      textures = [ground.value, reliefs.value].filter(Boolean);
      if (disposed || !active) { clear(); if (!disposed) state.phase = 'idle'; return; }
      const failure = results.find(r=>r.status === 'rejected');
      if (failure) throw failure.reason;
      for (const t of textures) { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; }
      scene.updateMatrixWorld(true);
      const matrix = new T.Matrix4(), rotation = new T.Quaternion(), height = new T.Vector3(), sizing = new T.Vector3();
      const groups = new Map();
      for (const [name,u,v,scale,turn,embed] of LAYOUT) {
        const template = scene.getObjectByName(name);
        if (!template) throw Error('Missing U4 asset: ' + name);
        if (!groups.has(template)) groups.set(template,[]);
        const [x,z] = point(a,u,v), y = base(name,x,z,embed);
        height.set(x,y,z);
        rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP,YAW+turn);
        if (Array.isArray(scale)) sizing.fromArray(scale);
        else sizing.setScalar(scale);
        groups.get(template).push(new T.Matrix4().compose(height,rotation,sizing));
      }
      state.triangles = state.draws = 0;
      for (const [template, placements] of groups) {
        matrix.copy(template.matrixWorld).invert();
        template.traverse(mesh => {
          if (!mesh.isMesh) return;
          const relative = matrix.clone().multiply(mesh.matrixWorld);
          const mats = [mesh.material].flat();
          for (const m of mats) {
            if (m.name === 'Weathered_Sandstone' && !m.userData.u4) { wallMaterial(m,reliefs.value); m.userData.u4 = true; }
            if (m.name.startsWith('Fire_Emissive')) flames.set(m, m.emissiveIntensity);
          }
          const item = new T.InstancedMesh(mesh.geometry, mesh.material, placements.length);
          item.name = 'U4_' + template.name;
          placements.forEach((p,i)=>item.setMatrixAt(i,p.clone().multiply(relative)));
          item.computeBoundingSphere();
          item.receiveShadow = true;
          item.castShadow = /Lamassu|Temple|Tree|Column_Tall|Stela/.test(template.name);
          item.userData.noReflect = true;
          group.add(item);
          state.draws += mats.length;
          state.triangles += (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * placements.length;
          if (template.name === 'Ruined_Stairway') samples.push(item);
        });
      }
      ctx.material().userData.setU4Ground?.({ map:ground.value, origin:a, direction:lightDirection });
      group.updateMatrixWorld(true);
      stair = [];
      for (let i=0;i<=140;i++) {
        const [px,pz] = point(a,0,6+i*.11);
        stair.push(stairHeight(px,pz));
      }
      ctx.root.add(group);
      group.updateMatrixWorld(true);
      state.phase = 'ready';
    }

    let ray, origin, down, stair = null;
    function stairHeight(x,z) {
      if (!samples.length) return null;
      const [u,v] = local(a,x,z);
      if (Math.abs(u) > 5.82 || v < 6.0 || v > 21.45) return null;
      if (!ray) { ray = new T.Raycaster(); origin = new T.Vector3(); down = new T.Vector3(0,-1,0); }
      origin.set(x,a[1]+6,z);
      ray.set(origin,down);
      const hit = ray.intersectObjects(samples,false)[0];
      return hit ? hit.point.y : null;
    }
    // Bake exact tread heights when the model becomes resident. Ground and stairs then use the same local floor.
    function floorAt(x,z) {
      if (!samples.length) return null;
      const [u,v] = local(a,x,z);
      if (!stair || Math.abs(u) > 5.82 || v < 6 || v > 21.4) return null;
      return stair[Math.round((v-6)/.11)];
    }

    return { id, state, boxes, floorAt, viewDirection:lightDirection,
      lightWeight: (x,z) => lightWeight(a,x,z),
      update(x,z) {
        const d = Math.hypot(x-a[0],z-a[2]);
        if (d < 190) {
          active = true;
          if (!pending && state.phase === 'idle') pending = load().catch(e=>{
            clear(); if (!disposed) { state.error = String(e); state.phase = 'failed'; console.error('[U4]',e); }
          }).finally(()=>{ pending = null; });
        } else if (d > 245 && active) {
          active = false;
          if (!pending) { clear(); stair = null; state.phase = 'idle'; }
        }
      },
      frame(dt) {
        if (state.phase !== 'ready') return;
        clock += dt;
        for (const [m,n] of flames) m.emissiveIntensity = n * (.87 + .06*Math.sin(clock*7.1) + .035*Math.sin(clock*11.3));
      },
      ready() { return pending || Promise.resolve(); },
      dispose() { disposed = true; active = false; clear(); state.phase = 'disposed'; }
    };
  }
  root.SinIrkallaU4 = { id, point, local, within, backdrop, lightWeight, terrain, create, heading:HEADING };
  if (typeof module === 'object') module.exports = root.SinIrkallaU4;
})(typeof window === 'undefined' ? globalThis : window);
