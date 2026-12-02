// U2 — Returnless Road environment production: assets, composition, colliders, walkability (no browser).
//   node --test tests/irkalla-u2.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const I = require('../irkalla-world.js');
require('../irkalla-u2-geology.js');
require('../irkalla-u2.js');
const U2 = globalThis.SinIrkallaU2;

const grid = I.createGrid();
I.fillRows(grid, 0, grid.nz);
const plan0 = Array.from(grid.h);
const { geo, vgrid, comp } = U2.plan(I, grid);
const ELEMENTS = ['AssyrianHead', 'InscribedJar', 'LamassuReliefA', 'CuneiformTablet', 'LamassuReliefB', 'JaggedOutcrop', 'Rubble', 'BronzeDisc'];

test('assets: the uploaded originals stay, the optimised set exists (KTX2 + meshopt GLB)', () => {
  for (const f of ['اثاث طريق اللاعودة.glb', 'خامات طريق اللاعودة.JPG', 'سماء مملكة اركالا.PNG', 'خامات الجبال 11.PNG', 'خامات ارضية 22.PNG']) assert.ok(fs.existsSync(path.join(ROOT, 'assets', f)), f);
  for (const f of ['u2/terrain-ground-albedo.ktx2', 'u2/terrain-ground-nrh.ktx2', 'u2/terrain-rock-albedo.ktx2', 'u2/terrain-rock-nrh.ktx2', 'u2/props-basecolor.ktx2', 'u2/props-normal.ktx2', 'sky.ktx2']) {
    const b = fs.readFileSync(path.join(ROOT, 'assets/irkalla', f));
    assert.equal(b.slice(1, 7).toString(), 'KTX 20', f);
  }
  const layers = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/terrain-layers.json'), 'utf8'));
  assert.equal(layers.rock.length, 6); assert.equal(layers.ground.length, 6);
  for (const l of [...layers.rock, ...layers.ground]) assert.ok(l.meanLinear.every(v => v > 0.005 && v < 0.8), l.name);
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/irkalla/sky.json'), 'utf8'));
  assert.equal(meta.sunUV.length, 2); assert.ok(meta.sunUV[1] > 0 && meta.sunUV[1] < 0.5, 'the sun is above the horizon');
});

test('relic pack: eight named elements, three LODs each, meshopt compressed, no textures inside', () => {
  const b = fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/u2-relics.glb'));
  const jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
  const names = j.nodes.map(n => n.name).filter(Boolean);
  for (const e of ELEMENTS) for (const k of [0, 1, 2]) assert.ok(names.includes('U2_' + e + '_LOD' + k), e + ' LOD' + k);
  assert.ok((j.extensionsUsed || []).includes('EXT_meshopt_compression'));
  assert.equal((j.images || []).length, 0);
  const rep = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/u2-relics.json'), 'utf8'));
  for (const e of rep.elements) assert.ok(e.triangles[0] > e.triangles[1] && e.triangles[1] > e.triangles[2], e.name + ' LODs decrease');
});

test('ruins pack: chosen pieces only, LOD0 / LOD1, the sources\' KTX2 textures carried unchanged', () => {
  const b = fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/u2-ruins.glb'));
  const jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
  const names = j.nodes.map(n => n.name);
  for (const n of ['Arch', 'ColumnTall', 'ColumnShort', 'MasonryRubble', 'StoneFragment', 'DrumRubble']) for (const k of [0, 1]) assert.ok(names.includes('U2R_' + n + '_LOD' + k), n + k);
  assert.ok(j.images.every(im => im.mimeType === 'image/ktx2'));
  assert.ok((j.extensionsUsed || []).includes('EXT_meshopt_compression'));
  // the base colour is byte-identical to the source's (no second compression)
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'اصول درج السنين.glb')), sl = src.readUInt32LE(12), sj = JSON.parse(src.slice(20, 20 + sl).toString());
  const img = (buf, jj, l, name) => { const im = jj.images.find(q => q.name === name), bv = jj.bufferViews[im.bufferView]; return buf.slice(20 + l + 8 + (bv.byteOffset || 0), 20 + l + 8 + (bv.byteOffset || 0) + bv.byteLength); };
  assert.ok(img(b, j, jl, 'Weathered_Ochre_Stone_BaseColor').equals(img(src, sj, sl, 'Weathered_Ochre_Stone_BaseColor')));
});

test('composition: the fixed tableau of the reference, all eight relic elements, ruins, blocks, grounded', () => {
  assert.deepEqual(comp.relics.map(r => r.name).sort(), ['AssyrianHead', 'BronzeDisc', 'CuneiformTablet', 'InscribedJar', 'LamassuReliefA', 'LamassuReliefB']);
  assert.ok(comp.blocks.some(b => b.kind === 'Rubble') && comp.blocks.some(b => b.kind === 'StoneFragment'), 'outcrop pack rubble and fragments');
  for (const n of ['Arch', 'ColumnTall', 'ColumnShort', 'MasonryRubble', 'DrumRubble']) assert.ok(comp.ruins.some(r => r.name === n), n);
  // restraint: a tableau, not a ruined city nor a forest of rocks
  assert.ok(comp.ruins.length <= 14 && comp.blocks.length <= 60, comp.ruins.length + ' / ' + comp.blocks.length);
  // deterministic: the same plan twice
  const again = U2.plan(I, grid).comp;
  assert.deepEqual(again.relics.map(r => [r.x, r.z, r.y]), comp.relics.map(r => [r.x, r.z, r.y]));
  const R = U2.RECT;
  for (const p of [...comp.relics, ...comp.ruins, ...comp.blocks]) {
    assert.ok(p.x > R.x0 && p.x < R.x1 && p.z < R.z0 && p.z > R.z1);
    assert.ok(p.y <= I.sampleGrid(vgrid, p.x, p.z) + 0.01, 'floating at ' + p.x + ',' + p.z);
  }
  // the foreground relics stand on reachable ground, inside the plaza
  for (const r of comp.relics.filter(r => r.name !== 'LamassuReliefB')) assert.ok(Math.hypot(r.x - U2.PLAZA.c[0], r.z - U2.PLAZA.c[1]) < 75, r.name);
});

test('the roads and the plaza stay clear: no collider on a U2 centre line, the plaza centre is free', () => {
  I.clearSolids(); I.addSolids(comp.colliders);
  try {
    for (const p of I.PATHS.filter(p => /^U2-/.test(p.id))) for (let i = 0; i < p.pts.length - 1; i++) {
      const a = p.pts[i], b = p.pts[i + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
      for (let s = 0; s <= n; s++) {
        const x = a[0] + (b[0] - a[0]) * s / n, z = a[1] + (b[1] - a[1]) * s / n, y = I.sampleGrid(grid, x, z);
        const hit = I.solidHit(x, z, y, 0.35);
        assert.ok(!hit || !/^u2-/.test(hit.tag || ''), p.id + ' blocked at ' + x.toFixed(1) + ',' + z.toFixed(1));
      }
    }
    // the trail across the plaza is open too
    for (let i = 0; i < U2.TRAIL.length - 1; i++) for (let s = 0; s <= 40; s++) {
      const a = U2.TRAIL[i], b = U2.TRAIL[i + 1], x = a[0] + (b[0] - a[0]) * s / 40, z = a[1] + (b[1] - a[1]) * s / 40;
      const hit = I.solidHit(x, z, I.sampleGrid(grid, x, z), 0.35);
      assert.ok(!hit || !/^u2-/.test(hit.tag || ''), 'trail blocked at ' + x.toFixed(1) + ',' + z.toFixed(1) + ' by ' + (hit && hit.tag));
    }
    // and the relics do block (the head stops Sîn), the arch's opening does not
    const h = comp.relics.find(r => r.name === 'AssyrianHead');
    assert.ok(I.solidHit(h.x, h.z, I.sampleGrid(grid, h.x, h.z), 0.35));
    const arch = comp.ruins.find(r => r.name === 'Arch'), ah = I.solidHit(arch.x, arch.z, I.sampleGrid(grid, arch.x, arch.z) , 0.35);
    assert.ok(!ah || ah.tag !== 'u2-arch', 'the arch opening is passable');
  } finally { I.clearSolids(); }
});

test('ground relief and bank grading use the collision grid and keep the U2 routes walkable', () => {
  const R = U2.RECT;
  let moved = 0;
  for (let j = 0; j < grid.nz; j++) for (let i = 0; i < grid.nx; i++) {
    const k = j * grid.nx + i, x = I.WORLD.minX + i * 4, z = -j * 4, dh = grid.h[k] - plan0[k];
    if (!dh) continue;
    moved++;
    const [d, width] = comp.road(x, z);
    assert.ok(x >= R.x0 - 4 && x <= R.x1 + 4 && z <= R.z0 + 4 && z >= R.z1 - 4, 'moved outside U2 at ' + x + ',' + z);
    assert.ok(Math.abs(dh) <= (d <= width + 4 ? 3 : 41), 'relief ' + dh);
  }
  assert.ok(moved > 5000, 'the ground is reshaped (' + moved + ' cells)');
  for (const p of I.PATHS.filter(p => /^U2-/.test(p.id))) for (let i = 0; i < p.pts.length - 1; i++) for (let t = 0; t <= 1; t += 0.025) {
    const a = p.pts[i], b = p.pts[i + 1], x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    assert.ok(I.slopeGrid(grid, x, z) < I.MAX_SLOPE * 0.75, p.id + ' too steep at ' + x.toFixed(0) + ',' + z.toFixed(0));
  }
  // the gate threshold and the landing keep their plan heights
  for (const [x, z] of [[0, -4], [0, -6], [-746, -410]]) assert.equal(I.sampleGrid(grid, x, z), (() => { const g2 = I.createGrid(); I.fillRows(g2, 0, g2.nz); return I.sampleGrid(g2, x, z); })());
  assert.equal(geo.vis, grid.h, 'the mountain silhouette is provided by the scan meshes');
  const { i0, j0, W, H } = geo.box;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, g = (j0 + j) * grid.nx + i0 + i, x = I.WORLD.minX + (i0 + i) * 4, z = -(j0 + j) * 4;
    if (geo.dist[k] === 0) { assert.equal(geo.vis[g], grid.h[g]); assert.ok(Math.abs(geo.visualHeight(x, z) - grid.h[g]) < 1e-3, 'reachable ground moved at ' + x + ',' + z); }
    assert.ok(geo.vis[g] >= grid.h[g]);
  }
  for (const p of I.PATHS.filter(p => /^U2-/.test(p.id))) for (const q of p.pts) {
    const i = Math.round((q[0] - I.WORLD.minX) / 4) - i0, j = Math.round(-q[1] / 4) - j0;
    if (i >= 0 && j >= 0 && i < W && j < H) assert.equal(geo.dist[j * W + i], 0, p.id + ' ' + q);
  }
  // outside the district nothing changes
  for (const [x, z] of [[300, -500], [600, -1300], [-1000, -900]]) assert.equal(geo.visualHeight(x, z), I.sampleGrid(grid, x, z));
});

test('wiring: scripts load before the world, the build id moves, no developer-mode dependency', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const at = f => html.indexOf('data-src="' + f);
  for (const f of ['irkalla-terrain.js', 'irkalla-atmosphere.js', 'irkalla-u2-geology.js', 'irkalla-u2.js']) { assert.ok(at(f) > 0, f); assert.ok(at(f) < at('irkalla-world.js'), f + ' before the world'); }
  for (const f of ['irkalla-terrain.js', 'irkalla-atmosphere.js', 'irkalla-u2-geology.js', 'irkalla-u2.js']) assert.ok(!/SinDevHub/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f);
});

test('photogrammetry kit: CC0 assets only in the repository, sizes, LODs, KTX2', () => {
  const kit = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/kit/kit.json'), 'utf8'));
  for (const a of kit.assets) {
    assert.match(a.licence, /CC0/, a.name + ' must be CC0 to be committed');
    if (U2.PHOTO_KIT[a.name]) assert.deepEqual(U2.PHOTO_KIT[a.name], a.size, a.name);
    for (let k = 1; k < a.triangles.lods.length; k++) assert.ok(a.triangles.lods[k] < a.triangles.lods[k - 1], a.name + ' LOD' + k);
    const b = fs.readFileSync(path.join(ROOT, 'assets/irkalla/u2/kit', a.name + '.glb')), jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
    assert.ok(j.images.every(im => im.mimeType === 'image/ktx2'), a.name + ' textures');
    assert.ok((j.extensionsUsed || []).includes('EXT_meshopt_compression'));
    assert.equal(a.stitchedEdges.length, a.triangles.lods.length, a.name);
    assert.ok(a.stitchedEdges.every(n => n > 0), a.name + ' has a stitched rim at every level');
    assert.ok(j.materials.every(m => !m.doubleSided), a.name + ' renders outward faces');
    // UVs never quantised (the earlier atlas distortion): TEXCOORD_0 stays float
    for (const m of j.meshes) for (const p of m.primitives) assert.equal(j.accessors[p.attributes.TEXCOORD_0].componentType, 5126, a.name);
  }
  // the Quixel / Fab scans are never committed (public repository): only the git-ignored local folder may hold them
  assert.ok(kit.excluded.some(e => /Quixel/.test(e.source)));
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.ok(/assets\/irkalla\/u2\/local\//.test(ignore));
  for (const f of fs.readdirSync(path.join(ROOT, 'assets/irkalla/u2/kit'))) assert.ok(!/vmjecjd|vmnmaax|vmiecie/.test(f), f);
});

test('the slice: scanned cliffs from base to summit, faces to the road, seated, routes clear', () => {
  const slice = comp.photo.filter(p => !p.lookout);
  assert.ok(slice.length >= 20, 'slice pieces ' + slice.length);
  for (const k of ['wall', 'upper']) assert.ok(slice.some(p => p.kind === k), k);
  for (const p of slice) {
    assert.ok(U2.sliceDist(p.cx, p.cz) < U2.SLICE.radius + 45, 'outside the slice and its bordering mountains: ' + p.cx + ',' + p.cz);
    const seated = p.y <= I.sampleGrid(vgrid, p.cx, p.cz) + .5;
    assert.ok(seated || slice.some(w => w.kind === 'wall' && p.kind === 'upper' &&
      p.y < w.y + w.h * .8 && Math.hypot(w.x - p.x, w.z - p.z) < w.s * 12), p.kind + ' floating');
  }
  // walls: their front stays at the walkable edge (the scan never narrows the road)
  for (const p of slice.filter(q => q.kind === 'wall')) {
    const [w, h, d] = U2.PHOTO_KIT[p.asset], fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    const front = [p.x + fx * d * p.s * 0.5, p.z + fz * d * p.s * 0.5];
    // at least 5 m of clear half-width from the route's centre line (the corridor is ~12 m wide between its walls)
    assert.ok(comp.road(front[0], front[1])[0] >= 5, 'wall front intrudes on the road at ' + front.map(v => v.toFixed(1)));
  }
  // no curtain chain is built inside the slice any more (the scans are the cliff there)
  assert.ok(!comp.kit.some(b => b.tier >= 0), 'only scree remains of the block kit');
});

test('the lookout: authored scans frame both banks and leave the route and river approach open', () => {
  const scans = comp.photo.filter(p => p.lookout && !p.ridgeShoulder), { eye, r } = comp.frame;
  assert.ok(scans.length >= 68 && scans.length <= 80, 'lookout pieces ' + scans.length);
  assert.ok(comp.photo.filter(p => p.ridgeShoulder).length >= 20, 'continuous shoulders on the upper road');
  const sides = new Set();
  for (const p of scans) {
    const [distance, width] = comp.road(p.x, p.z);
    if (p.distance < 620) {
      const reach = p.toe ? p.depth * .64 + p.width * .09 : Math.hypot(p.width, p.depth) * .5;
      assert.ok(distance >= width + reach + 2);
      assert.ok(p.y < geo.visualHeight(p.x, p.z));
    }
    sides.add(Math.sign((p.x - eye[0]) * r[0] + (p.z - eye[1]) * r[1]));
  }
  assert.deepEqual(sides, new Set([-1, 1]));
  assert.deepEqual(new Set(scans.map(p => p.asset)), new Set([
    'namaqualand_cliff_01', 'namaqualand_cliff_02', 'mountainside', 'rock_face_01', 'rock_face_02',
    'huge_sandstone_cliff_vmjecjd', 'massive_sandstone_cliff_vmnmaax', 'sandstone_cliff_vmiecie'
  ]));
  assert.ok(scans.some(p => p.distance > 1250));
});

test('rock debris uses the scanned relic geometry and the boat has separately named parts', () => {
  assert.ok(comp.pebbles.length > 100 && comp.pebbles.length < 800);
  assert.deepEqual(new Set(comp.pebbles.map(p => p.kind)), new Set(['Rubble', 'JaggedOutcrop']));
  const file = fs.readFileSync(path.join(ROOT, 'assets/irkalla/boat.glb'));
  const j = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)));
  assert.deepEqual(j.nodes.filter(n => n.mesh !== undefined).map(n => n.name).sort(), ['BoatHull', 'BoatOar']);
  assert.equal(j.meshes[0].primitives[0].material, j.meshes[1].primitives[0].material);
});
