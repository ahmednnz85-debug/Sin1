/* SÎN — Abzu A1 forest ecosystem.
   Artist-directed, deterministic and mobile-first. It owns only A1 decoration; the
   Abzu relief, paths, moorings and collision plan remain authoritative. */
(function (root) {
  'use strict';
  const A1 = Object.freeze({ seed: 0xA1F023, tile: 18, radius: 230, heroGap: 12 });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(x, z, salt = 0) { let n = Math.imul((x | 0) ^ A1.seed ^ salt, 0x45d9f3b); n = Math.imul(n ^ n >>> 16, 0x45d9f3b) ^ Math.imul((z | 0) + salt * 17, 0x27d4eb2d); return ((n ^ n >>> 16) >>> 0) / 4294967296; }
  function inside(poly, x, z) { let yes = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) yes = !yes; } return yes; }
  function edge(poly, x, z) { let d = Infinity; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[j], b = poly[i], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t)); } return d; }
  function nearestPath(paths, x, z) { let d = Infinity; for (const p of paths || []) for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1); d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t)); } return d; }
  function terrainAt(grid, x, z) { const gx = (x - grid.minX) / grid.cell, gz = (z - grid.minZ) / grid.cell, i = clamp(Math.floor(gx), 0, grid.nx - 2), j = clamp(Math.floor(gz), 0, grid.nz - 2), u = gx - i, v = gz - j, k = j * grid.nx + i; return grid.h[k] * (1 - u) * (1 - v) + grid.h[k + 1] * u * (1 - v) + grid.h[k + grid.nx] * (1 - u) * v + grid.h[k + grid.nx + 1] * u * v; }
  function sample(grid, x, z) { const y = terrainAt(grid, x, z), e = .5, dx = (terrainAt(grid, x + e, z) - terrainAt(grid, x - e, z)) / (2 * e), dz = (terrainAt(grid, x, z + e) - terrainAt(grid, x, z - e)) / (2 * e); return { y, slope: Math.hypot(dx, dz), dx, dz }; }
  function cells(grid, poly, paths) {
    const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]), out = [], minX = Math.floor(Math.min(...xs) / A1.tile), maxX = Math.ceil(Math.max(...xs) / A1.tile), minZ = Math.floor(Math.min(...zs) / A1.tile), maxZ = Math.ceil(Math.max(...zs) / A1.tile);
    const forbidden = (x, z, r) => { if (!inside(poly, x, z)) return true; if (nearestPath(paths, x, z) < 8 + r) return true; const gx = Math.round((x - grid.minX) / grid.cell), gz = Math.round((z - grid.minZ) / grid.cell), k = clamp(gz, 0, grid.nz - 1) * grid.nx + clamp(gx, 0, grid.nx - 1); return grid.reserved[k] || grid.zone[k] === 8 || grid.zone[k] === 7; };
    for (let j = minZ; j <= maxZ; j++) for (let i = minX; i <= maxX; i++) {
      const x = (i + .17 + hash(i, j, 1) * .66) * A1.tile, z = (j + .17 + hash(i, j, 2) * .66) * A1.tile, s = sample(grid, x, z);
      const wi = Math.max(0, Math.min(grid.wet.length - 1, Math.round((z - grid.minZ) / grid.cell) * grid.nx + Math.round((x - grid.minX) / grid.cell)));
      const wet = grid.wet[wi] || 999, moisture = 1 - smooth(5, 42, wet), edgeLight = smooth(7, 26, edge(poly, x, z));
      const zone = { x, z, y: s.y, slope: s.slope, moisture, edgeLight, forbidden };
      if (forbidden(x, z, 1.2) || s.y < .6 || s.slope > .58) continue;
      const add = (kind, salt, chance, minGap) => { if (hash(i, j, salt) > chance || forbidden(x, z, minGap)) return; if (out.some(p => p.kind === kind && Math.hypot(p.x - x, p.z - z) < minGap)) return; out.push({ ...zone, kind, scale: .78 + hash(i, j, salt + 1) * .5, yaw: hash(i, j, salt + 2) * Math.PI * 2 }); };
      const dense = smooth(0.12, .8, edgeLight) * (1 - smooth(.45, .9, s.slope));
      add('tree', 21, .22 + dense * .40, 7.5); add('shrub', 31, .26 + moisture * .35, 3.2); add('fern', 41, .18 + moisture * .42, 2.4); add('grass', 51, .32 + dense * .34, 1.5); add('rock', 61, .08 + s.slope * .26, 3.5);
      if (moisture > .2) add('reed', 71, moisture * .7, 1.7);
    }
    // Hero trees are deliberately fixed composition points, selected from A1's safe interior.
    const candidates = out.filter(p => p.kind === 'tree').sort((a, b) => b.edgeLight - a.edgeLight);
    const first = candidates[0], second = first && (candidates.find(p => Math.hypot(p.x - first.x, p.z - first.z) >= A1.heroGap) || candidates[1]);
    const hero = [first, second].filter(Boolean).map((p, n) => ({ ...p, kind: n ? 'hero2' : 'hero1', scale: 1.35 + n * .14 }));
    return { plants: out.filter(p => p.kind !== 'tree').concat(hero), hero };
  }
  function collect(scene, re) { const out = []; scene.traverse(o => { if (o.isMesh && (!re || re.test(o.name || '') || out.length === 0)) out.push(o); }); return out; }
  function bakeMesh(T, mesh) { const g = mesh.geometry.clone(); g.applyMatrix4(mesh.matrixWorld); g.computeBoundingSphere(); return g; }
  function material(T, source, wind, name) { const m = source.clone ? source.clone() : source; m.name = 'ABZU_A1_' + name + '_' + (m.name || 'material'); const base = m.onBeforeCompile; m.onBeforeCompile = shader => { base?.(shader); shader.uniforms.abzuWind = wind; shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float abzuWind;').replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef USE_INSTANCING\nvec3 wp=instanceMatrix[3].xyz; float h=max(position.y,0.0); float gust=sin(abzuWind*1.17+dot(wp.xz,vec2(.071,.113)))+.35*sin(abzuWind*2.31+dot(wp.xz,vec2(.19,-.11))); transformed.xz += vec2(.018,.013)*h*h*gust;\n#endif`); }; m.customProgramCacheKey = () => 'abzu-a1-wind-v2'; if ('alphaTest' in m) m.alphaTest = Math.max(m.alphaTest || 0, .22); m.side = T.DoubleSide; return m; }
  async function create(T, opts) {
    const { group, grid, region, paths, asset = p => root.__sinAsset ? root.__sinAsset(p) : encodeURI(p), renderer } = opts;
    const wind = { value: 0 }, made = [], colliders = [], batches = [], stats = { planned: 0, visible: 0, calls: 0, triangles: 0, hero: 0, assets: 0 };
    const art = cells(grid, region.envelope, paths), lists = new Map(); for (const p of art.plants) { const d = Math.hypot(p.x, p.z); if (d < A1.radius) { const k = p.kind; if (!lists.has(k)) lists.set(k, []); lists.get(k).push(p); } } stats.planned = art.plants.length; stats.hero = art.hero.length;
    const loader = new T.GLTFLoader(); const pathsByKind = { hero1: 'assets/abzu/a1/trees/ancient-trees.glb', hero2: 'assets/abzu/a1/trees/ancient-trees.glb', shrub: 'assets/abzu/a1/plants/bush__ivy_pack_lowpoly.glb', fern: 'assets/abzu/a1/plants/polyhaven-fern-02.glb', grass: 'assets/abzu/a1/plants/grass-meadow/a1-meadow-grass.gltf', reed: 'assets/abzu/a1/plants/a1-reed-pack.glb', rock: 'assets/abzu/a1/cliffs/rock_face_01.glb' };
    const loaded = new Map();
    async function get(kind) { if (loaded.has(kind)) return loaded.get(kind); const gltf = await loader.loadAsync(asset(pathsByKind[kind])); gltf.scene.updateMatrixWorld(true); const re = kind === 'hero1' ? /ancient_tree_1/i : kind === 'hero2' ? /ancient_tree_2/i : null; const meshes = collect(gltf.scene, re); const parts = meshes.slice(0, kind.startsWith('hero') ? 12 : 8).map(m => ({ geometry: bakeMesh(T, m), material: material(T, m.material, wind, kind) })); const data = { parts }; loaded.set(kind, data); stats.assets++; return data; }
    const up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), yaw = new T.Quaternion(), pos = new T.Vector3(), scale = new T.Vector3(), matrix = new T.Matrix4(), temp = new T.Object3D();
    for (const [kind, list] of lists) { const data = await get(kind); for (const part of data.parts) { const cap = kind.startsWith('hero') ? list.length : Math.min(list.length, 420); const mesh = new T.InstancedMesh(part.geometry, part.material, Math.max(1, cap)); mesh.name = 'ABZU_A1_' + kind + '_Instanced'; mesh.instanceMatrix.setUsage(T.StaticDrawUsage); mesh.castShadow = kind !== 'grass'; mesh.receiveShadow = true; let n = 0; for (const p of list) { if (n >= cap) break; const lean = kind === 'grass' || kind === 'reed' ? .12 : 0; q.setFromUnitVectors(up, new T.Vector3(-p.dx * lean, 1, -p.dz * lean).normalize()); yaw.setFromAxisAngle(up, p.yaw); q.multiply(yaw); const sy = (kind.startsWith('hero') ? 1.0 : kind === 'rock' ? .65 : kind === 'grass' ? 1.35 : 1) * p.scale; matrix.compose(pos.set(p.x, p.y, p.z), q, scale.set(sy, sy, sy)); mesh.setMatrixAt(n++, matrix); if (kind.startsWith('hero')) colliders.push({ cx: p.x, cz: p.z, hx: .58 * p.scale, hz: .58 * p.scale, yaw: 0, y0: -1, y1: 80, tag: 'A1 forest trunk', cam: false }); } mesh.count = n; mesh.computeBoundingSphere(); if (n) { group.add(mesh); made.push(mesh); batches.push(mesh); } else { mesh.dispose(); } } }
    return { stats, colliders, hero: art.hero, tick(dt) { wind.value = (wind.value + Math.min(dt, .05)) % 10000; }, update(camera) { if (!camera) return; let visible = 0, triangles = 0; for (const mesh of batches) { const d = mesh.getWorldPosition(temp.position).distanceTo(camera.position); mesh.visible = d < (mesh.name.includes('hero') ? 330 : mesh.name.includes('grass') ? 120 : 210); if (mesh.visible) { visible++; triangles += (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * mesh.count; } } stats.visible = visible; stats.calls = visible; stats.triangles = Math.round(triangles); }, dispose() { for (const m of made) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } for (const [, v] of loaded) for (const p of v.parts) p.geometry.dispose(); } };
  }
  root.SinAbzuA1Forest = { create, cells };
  if (typeof module === 'object' && module.exports) module.exports = root.SinAbzuA1Forest;
})(typeof window !== 'undefined' ? window : globalThis);
