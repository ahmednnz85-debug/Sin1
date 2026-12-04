// Irkalla_World: plan, dimensions, river, walkability, gates, registry, the phase-02 compaction (no browser).
//   node --test tests/irkalla-world.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const I = require('../irkalla-world.js');

// phase 01 (before the compaction): the route A → E, the sailing distance between the decks
const PHASE01 = { route: 2543.4, sailing: 2487, sectors: 120, water: 0.641 };
const KURNUGI = ['E', 'U4', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'U6', 'U7'];

test('world frame: 1800 × 2000 m, 1 unit = 1 m, river surface y = 0, threshold at (0, 40, 0)', () => {
  assert.equal(I.WORLD.width, 1800); assert.equal(I.WORLD.depth, 2000);
  assert.deepEqual([I.WORLD.minX, I.WORLD.maxX, I.WORLD.minZ, I.WORLD.maxZ], [-1200, 600, -2000, 0]);
  assert.equal(I.WORLD.width / I.WORLD.sector * I.WORLD.depth / I.WORLD.sector, 90, 'sectors (phase 01: ' + PHASE01.sectors + ')');
  assert.equal(I.WORLD.water, 0);
  assert.deepEqual(I.ANCHOR.threshold, [0, 40, 0]);
  // the spec anchor table, as authored; the removed gorge C and confluence D are gone
  const table = { U2: [-320, 45, -180], A: [-768, 0.5, -440], B: [-280, 0, -600], E: [624, 0.5, -1376],
    U4: [848, 18, -1100], G1: [600, 24, -940], G2: [400, 20, -800], G3: [440, 30, -580], G4: [620, 26, -500], G5: [800, 38, -620],
    G6: [960, 34, -500], G7: [860, 48, -340], U6: [860, 52, -208], U7: [1080, 58, -160] };
  for (const [k, v] of Object.entries(table)) assert.deepEqual(I.AUTHORED_ANCHOR[k], v, k);
  assert.ok(!('C' in I.ANCHOR) && !('D' in I.ANCHOR));
  // west of the compaction: unchanged; the Kurnugi block: moved with it
  for (const k of ['threshold', 'U2', 'A', 'B']) assert.deepEqual(I.ANCHOR[k], I.AUTHORED_ANCHOR[k], k);
  for (const k of KURNUGI) {
    const [x, y, z] = I.AUTHORED_ANCHOR[k], [X, Z] = I.KURNUGI.toKingdom(x, z);
    assert.deepEqual(I.ANCHOR[k], [X, y, Z], k);
  }
});

test('compaction: the Kurnugi block moves as one rigid unit (no scaling), its data kept in the authored frame', () => {
  const K = I.KURNUGI;
  // a rigid transform: every distance between the block's anchors and every height kept, the inverse exact
  for (const a of KURNUGI) for (const b of KURNUGI) {
    const p = I.AUTHORED_ANCHOR[a], q = I.AUTHORED_ANCHOR[b], P = I.ANCHOR[a], Q = I.ANCHOR[b];
    assert.ok(Math.abs(Math.hypot(p[0] - q[0], p[2] - q[2]) - Math.hypot(P[0] - Q[0], P[2] - Q[2])) < 1e-6, a + '–' + b);
    assert.equal(P[1], p[1]);
  }
  for (const [x, z] of [[848, -1100], [0, 0], [-1200, -2000]]) {
    const [ax, az] = K.toAuthored(...K.toKingdom(x, z));
    assert.ok(Math.abs(ax - x) < 1e-9 && Math.abs(az - z) < 1e-9);
  }
  // the block's roads and courts: the same shapes, moved (widths, floors and margins kept)
  for (const p of I.PATHS) {
    const a = I.AUTHORED_PATHS.find(q => q.id === p.id);
    assert.equal(p.m, a.m);
    p.pts.forEach((q, k) => { assert.equal(q[2], a.pts[k][2]); assert.equal(q[3], a.pts[k][3]); });
  }
  for (const z of I.ZONES) { const a = I.AUTHORED_ZONES.find(q => q.id === z.id); assert.deepEqual(z.r, a.r); assert.equal(z.y, a.y); }
  // The authored palace doorway still faces the same approach from the dais.
  const L = I.PLAN.landmarks;
  const [px,,pz] = I.AUTHORED_ANCHOR.U7;
  assert.ok(Math.abs(L.palace.yaw - K.yaw - Math.PI/2) < 1e-12);
  const [x,z] = K.toAuthored(L.palace.entrance[0],L.palace.entrance[2]);
  assert.ok(Math.abs(x-px-I.PALACE.entranceOffset)<1e-9 && Math.abs(z-pz)<1e-9);
  assert.ok(!I.PLAN.solids.some(b=>b.tag==='palace'));
  for (const g of L.gates) {
    const [x, , z] = I.ANCHOR[g.id];
    assert.ok(Math.hypot(g.x - x, g.z - z) < 1e-6, g.id);
  }
  // the moved islands keep their shape and relief: the same heights around their own centres
  for (const id of ['ID', 'IT']) {
    const i = I.ISLANDS.find(q => q.id === id);
    assert.ok(i.from, id + ' authored centre');
    assert.ok(I.heightAt(i.c[0], i.c[1]) > i.peak - 1.5, id + ' summit');
  }
  // the land of the block is read in its authored frame: inside its footprint the weight is whole
  assert.equal(I.kurnugiWeight(I.ANCHOR.U4[0], I.ANCHOR.U4[2]), 1);
  assert.equal(I.kurnugiWeight(...I.ANCHOR.U7.filter((_, k) => k !== 1)), 1);
  assert.equal(I.kurnugiWeight(I.ANCHOR.U2[0], I.ANCHOR.U2[2]), 0);
  assert.equal(I.kurnugiWeight(I.ANCHOR.A[0], I.ANCHOR.A[2]), 0);
  // the whole block inside the (smaller) world
  for (const k of KURNUGI) {
    const [x, , z] = I.ANCHOR[k];
    assert.ok(x > I.WORLD.minX + 100 && x < I.WORLD.maxX - 100 && z > I.WORLD.minZ + 100 && z < I.WORLD.maxZ - 100, k);
  }
});

test('Hubur: route A → E ≤ 40 % of phase 01, widths, depths, basin B, no tributaries, three islands, five moorings', () => {
  assert.equal(I.RIVER_GUIDE.length, 7);
  const m = I.measure();
  assert.ok(m.routeLength >= 800 && m.routeLength <= 0.4 * PHASE01.route, 'route ' + m.routeLength);
  assert.ok(m.sailingAE >= 750 && m.sailingAE <= 0.4 * PHASE01.sailing, 'sailing ' + m.sailingAE);
  assert.ok(m.widths.main[0] >= 100 && m.widths.main[1] <= 144, 'main ' + m.widths.main);
  assert.ok(m.widths.outlet[0] >= 45 && m.widths.outlet[0] <= 65 && m.widths.outlet[1] <= 124, 'outlet ' + m.widths.outlet);
  assert.equal(I.TRIBS.length, 0);
  assert.deepEqual(I.BASINS.map(b => b.id), ['B']);
  for (const b of I.BASINS) assert.ok(2 * Math.min(...b.r) >= 244 && 2 * Math.min(...b.r) <= 316, b.id);
  assert.ok(m.depth[0] >= 5 && m.depth[1] <= 18);
  assert.equal(I.ISLANDS.filter(i => !i.islet).length, 3);
  // every main island stands in basin B (the islets are the authored rocks of its shores)
  const B = I.BASINS[0];
  for (const i of I.ISLANDS.filter(q => !q.islet)) {
    const dx = i.c[0] - B.c[0], dz = i.c[1] - B.c[1], c = Math.cos(B.rot), s = Math.sin(B.rot);
    assert.ok(Math.hypot((dx * c + dz * s) / B.r[0], (-dx * s + dz * c) / B.r[1]) < 0.85, i.id);
  }
  const moor = I.PLAN.landmarks.moorings;
  assert.equal(moor.length, 5);
  assert.deepEqual(moor.filter(q => q.kind === 'main').map(q => q.size), [[30, 8], [30, 8]]);
  assert.deepEqual(moor.filter(q => q.kind === 'sub').map(q => q.size), [[18, 5], [18, 5], [18, 5]]);
  assert.deepEqual([I.BOAT.length, I.BOAT.beam], [6.4, 1.92]);
});

test('structures: seven gates 36 × 26 × 10 (opening 14 × 19), dais Ø30 × 2 in a Ø100 court with seven seats, Ganzir has an authored exterior and a raised sill', () => {
  assert.deepEqual({ ...I.GATE }, { width: 36, height: 26, depth: 10, openW: 14, openH: 19 });
  const L = I.PLAN.landmarks;
  assert.equal(L.gates.length, 7);
  for (const g of L.gates) for (const w of g.walls) assert.ok(w.y1 - g.y >= 18 && w.y1 - g.y <= 24, g.id + ' side wall height');
  assert.equal(L.dais.r * 2, 30); assert.equal(L.dais.top - L.dais.y, 2); assert.equal(L.dais.seats.length, 7);
  const P = L.palace;
  assert.ok(P.entrance[1] > P.y);
  assert.equal(P.parts,undefined,'procedural exterior no longer part of the plan');
});

test('Ganzir terrain meets the raised wing foundations and preserves the lower arrival', () => {
  const U7 = I.AUTHORED_ANCHOR.U7;
  const field = (u,v)=>I.heightAt(...I.KURNUGI.toKingdom(U7[0]+I.PALACE.entranceOffset+v,U7[2]+u));
  assert.ok(Math.abs(field(0,-22.15)-58)<.2,'lower stair landing');
  assert.ok(field(20,8)>64,'terrain under the model wings');
  assert.ok(Math.abs(field(70,8)-58)<.2,'outside U7 footing');
});

// The full 4 m grid (the game's own collision field) is built once for the remaining checks.
const grid = I.createGrid();
I.fillRows(grid, 0, grid.nz);

test('terrain meets the anchors; walkable routes stay gentle; the river is navigable all the way', () => {
  for (const k of ['threshold', 'U2', 'U4', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'U6', 'U7']) {
    const [x, y, z] = I.ANCHOR[k];
    assert.ok(Math.abs(I.sampleGrid(grid, x, z) - y) < 1.2, k + ' terrain ' + I.sampleGrid(grid, x, z));
  }
  for (const p of I.ROUTE.filter((_, i) => i % 3 === 0)) {
    const n = I.ROUTE[Math.min(I.ROUTE.length - 1, I.ROUTE.indexOf(p) + 1)];
    assert.ok(I.boatClear(grid, p.x, p.z, Math.atan2(n.x - p.x, n.z - p.z)), 'boat at ' + p.x.toFixed(0) + ',' + p.z.toFixed(0));
  }
});

test('Hubur boat can berth alongside the dock and cannot cut through it', () => {
  const { b, yaw } = I.PLAN.landmarks.moorings.find(m => m.id === 'A');
  const alongside = gap => {
    const u = b.hx + I.BOAT.beam / 2 + gap, v = b.hz - 4.5;
    return [b.cx + u * Math.cos(yaw) + v * Math.sin(yaw), b.cz - u * Math.sin(yaw) + v * Math.cos(yaw)];
  };
  assert.ok(I.boatClear(grid, ...alongside(.06), yaw));
  assert.ok(I.boatClear(grid, ...alongside(.06), yaw + Math.PI));
  assert.equal(I.boatClear(grid, ...alongside(-.08), yaw), false);
  assert.equal(I.boatClear(grid, ...alongside(.06), yaw + .12), false);
});

test('movement rules: no deep water, no cliff, no world edge, the gate leaves block, the dais only by its ramps', () => {
  const L = I.PLAN.landmarks;
  const deep = I.ROUTE[200];
  assert.equal(I.blocked(grid, deep.x, deep.z, deep.x + 0.1, deep.z, 0), 'water');
  assert.equal(I.blocked(grid, I.WORLD.maxX - 1, -500, I.WORLD.maxX - 2, -500, 40), 'bounds');
  assert.ok(I.blocked(grid, 0, 3, 0, -1, 40), 'the sealed gate behind the threshold');
  const g = L.gates[0], pyl = [g.x + Math.cos(g.yaw) * 12, g.z - Math.sin(g.yaw) * 12];
  assert.equal(I.blocked(grid, pyl[0], pyl[1], pyl[0] + 0.2, pyl[1], g.y), 'solid');
  assert.equal(I.blocked(grid, g.x, g.z, g.x + 0.2 * Math.sin(g.yaw), g.z + 0.2 * Math.cos(g.yaw), g.y), null, 'the opening is free');
  const d = L.dais;
  assert.equal(I.blocked(grid, d.x + 14.8, d.z, d.x + 15.3, d.z, d.y), 'step', 'the dais edge');
});

test('the AGENTS area registry: chapter irkalla after u1 with a direct boot, six areas with safe local spawns', () => {
  const src = fs.readFileSync(path.join(ROOT, 'irkalla-world.js'), 'utf8');
  assert.match(src, /SinAreas\.chapter\(\{ stage: 'irkalla', order: 50/);
  assert.deepEqual(I.AREAS.map(a => a[0]), ['U2_ReturnlessRoad', 'U3_HuburRiver', 'U4_Kurnugi', 'U5_SevenGates', 'U6_JudgmentDais', 'U7_Ganzir']);
  for (const [id] of I.AREAS) {
    const s = I.areaSpawn(id), [x, y, z] = s.irk;
    const surf = I.surfaceAt(grid, x, z, y + 0.3);
    assert.ok(Math.abs(surf.y - y) < 1.2, id + ' spawn on its surface');
    assert.equal(I.blocked(grid, x + 0.2, z, x, z, surf.y), null, id + ' spawn is free to move');
  }
  // the game never calls the developer hub
  assert.ok(!/SinDevHub/.test(src));
});

test('the gate crossing: one way, through the sealed-chapter loader', () => {
  const palace = fs.readFileSync(path.join(ROOT, 'palaceInterior.js'), 'utf8');
  const sealed = fs.readFileSync(path.join(ROOT, 'r3-sealed-zone.js'), 'utf8');
  const under = fs.readFileSync(path.join(ROOT, 'r3-underworld.js'), 'utf8');
  assert.match(under, /crossed\(x, z\) \{\s*if \(!gate \|\| gate\.state\.phase !== 'open'\) return false;/);
  assert.match(sealed, /if \(chapter === 'irkalla'\) return mountIrkalla/);
  assert.match(palace, /r3Entry\.chapter === 'u1' && r3Stage\.crossing\?\.\(/);
  assert.match(palace, /function beginIrkalla\(ctx\)/);
  // the retirement of every earlier chapter is the same as at every boundary
  assert.match(palace, /const releaseStage = retireBeforeChapter\(ctx, R3, memory/);
});
