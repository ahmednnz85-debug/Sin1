// Irkalla_World phase 01 greybox: plan, dimensions, river, walkability, gates, registry (no browser).
//   node --test tests/irkalla-world.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const I = require('../irkalla-world.js');

test('world frame: 2400 × 2000 m, 1 unit = 1 m, river surface y = 0, threshold at (0, 40, 0)', () => {
  assert.equal(I.WORLD.width, 2400); assert.equal(I.WORLD.depth, 2000);
  assert.deepEqual([I.WORLD.minX, I.WORLD.maxX, I.WORLD.minZ, I.WORLD.maxZ], [-1200, 1200, -2000, 0]);
  assert.equal(I.WORLD.water, 0);
  assert.deepEqual(I.ANCHOR.threshold, [0, 40, 0]);
  // the spec anchor table
  const table = { U2: [-320, 45, -180], A: [-768, 0.5, -440], B: [-280, 0, -600], C: [-20, 0, -980], D: [60, 0, -1304], E: [624, 0.5, -1376],
    U4: [848, 18, -1100], G1: [600, 24, -940], G2: [400, 20, -800], G3: [440, 30, -580], G4: [620, 26, -500], G5: [800, 38, -620],
    G6: [960, 34, -500], G7: [860, 48, -340], U6: [860, 52, -208], U7: [1080, 58, -160] };
  for (const [k, v] of Object.entries(table)) assert.deepEqual(I.ANCHOR[k], v, k);
});

test('Hubur: the guide centres, route length 2500–2800 m, widths, depths, basins, three islands, five moorings', () => {
  assert.equal(I.RIVER_GUIDE.length, 15);
  const m = I.measure();
  assert.ok(m.routeLength >= 2500 && m.routeLength <= 2800, 'route ' + m.routeLength);
  assert.ok(m.widths.main[0] >= 100 && m.widths.main[1] <= 144, 'main ' + m.widths.main);
  assert.ok(m.widths.gorge[0] >= 45 && m.widths.gorge[1] <= 65, 'gorge ' + m.widths.gorge);
  for (const [, w] of m.widths.tributaries) assert.ok(w >= 60 && w <= 80);
  for (const b of I.BASINS.filter(b => b.id !== 'Tpool')) assert.ok(2 * Math.min(...b.r) >= 244 && 2 * Math.min(...b.r) <= 316, b.id);
  assert.ok(m.depth[0] >= 5 && m.depth[1] <= 18);
  assert.equal(I.ISLANDS.filter(i => !i.islet).length, 3);
  const moor = I.PLAN.landmarks.moorings;
  assert.equal(moor.length, 5);
  assert.deepEqual(moor.filter(q => q.kind === 'main').map(q => q.size), [[30, 8], [30, 8]]);
  assert.deepEqual(moor.filter(q => q.kind === 'sub').map(q => q.size), [[18, 5], [18, 5], [18, 5]]);
  assert.deepEqual([I.BOAT.length, I.BOAT.beam], [6.4, 1.92]);
  assert.ok(I.BOAT.speed >= 4 && I.BOAT.speed <= 5.5);
});

test('structures: seven gates 36 × 26 × 10 (opening 14 × 19), dais Ø30 × 2 in a Ø100 court with seven seats, Ganzir 210 × 100 × 48', () => {
  assert.deepEqual({ ...I.GATE }, { width: 36, height: 26, depth: 10, openW: 14, openH: 19 });
  const L = I.PLAN.landmarks;
  assert.equal(L.gates.length, 7);
  for (const g of L.gates) for (const w of g.walls) assert.ok(w.y1 - g.y >= 18 && w.y1 - g.y <= 24, g.id + ' side wall height');
  assert.equal(L.dais.r * 2, 30); assert.equal(L.dais.top - L.dais.y, 2); assert.equal(L.dais.seats.length, 7);
  const zs = L.palace.parts.flatMap(b => [b.cz - b.hz, b.cz + b.hz]), ys = L.palace.parts.map(b => b.y1);
  assert.equal(Math.max(...zs) - Math.min(...zs), 210);
  assert.equal(Math.max(...ys) - L.palace.y, 48);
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
  assert.equal(I.blocked(grid, 1199, -500, 1198, -500, 40), 'bounds');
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
