#!/usr/bin/env node
/* Irkalla_World plan check (no browser): builds the real 4 m height grid of irkalla-world.js and verifies
   the architecture with the game's own movement rules.

   node tools/irkalla-plan.cjs [--out dir]

   - measurements: world, river route length, widths, depths, cliff heights, moorings, gates, dais, palace
   - path gradients along every walkable route (target ≤ 12 %)
   - connectivity (flood fill on the walking rules): the threshold side reaches U2 and mooring A only;
     mooring E reaches Kurnugi, the Seven Gates, the dais and Ganzir; closing any gate's opening cuts the
     chain there (no bypass); every island deck is an island of its own
   - boat: the sailing route A → E is navigable along its whole length (hull clearance, 1 m draught)
   - the Kurnugi block's probes are given in its authored frame and moved with it (I.KURNUGI)
   Writes <out>/plan.json and <out>/height.f32 / walk.u8 for tools/irkalla-plan-map.py. */
'use strict';
const fs = require('fs'), path = require('path');
const I = require('../irkalla-world.js');
const args = process.argv.slice(2);
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'irkalla-plan';
fs.mkdirSync(OUT, { recursive: true });
const W = I.WORLD, NX = W.width / W.cell + 1, NZ = W.depth / W.cell + 1;
const t0 = Date.now();
const grid = I.createGrid();
I.fillRows(grid, 0, NZ);
const gridMs = Date.now() - t0;
const at = (x, z) => I.sampleGrid(grid, x, z);
const report = { gridMs, world: { width: W.width, depth: W.depth, areaKm2: W.width * W.depth / 1e6 }, ...I.measure() };

// ---- path gradients (surface along the centre line, 10 m windows)
report.paths = {};
for (const p of I.PATHS) {
  let worst = 0, len = 0, prev = null, ys = [];
  for (let k = 0; k < p.pts.length - 1; k++) {
    const a = p.pts[k], b = p.pts[k + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
    for (let s = 0; s <= n; s++) {
      const x = a[0] + (b[0] - a[0]) * s / n, z = a[1] + (b[1] - a[1]) * s / n;
      if (prev) len += Math.hypot(x - prev[0], z - prev[1]);
      ys.push([len, at(x, z)]); prev = [x, z];
    }
  }
  for (let i = 0; i < ys.length; i++) for (let j = i + 1; j < ys.length && ys[j][0] - ys[i][0] <= 10.5; j++)
    if (ys[j][0] - ys[i][0] >= 9.5) worst = Math.max(worst, Math.abs(ys[j][1] - ys[i][1]) / (ys[j][0] - ys[i][0]));
  report.paths[p.id] = { length: +len.toFixed(1), maxGrade: +(worst * 100).toFixed(1), from: +ys[0][1].toFixed(1), to: +ys[ys.length - 1][1].toFixed(1) };
}

// ---- anchors: the terrain under every spec anchor
report.anchors = Object.fromEntries(Object.entries(I.ANCHOR).map(([k, [x, y, z]]) => [k, { spec: y, terrain: +at(x, z).toFixed(2) }]));

// ---- cliffs: highest bank within 90 m of the outlet gorge's centre line (inside the world), relative to the water
{
  const last = 4 + I.RIVER_GUIDE.length - 1;
  const gorge = I.MAIN.filter(p => p.u >= last + 1.2 && p.u <= last + 3 && p.x > W.minX + 20 && p.z > W.minZ + 20);
  let lo = Infinity, hi = 0;
  for (const p of gorge.filter((_, i) => i % 6 === 0)) {
    for (const side of [-1, 1]) {
      let top = 0;
      const n = gorge[Math.min(gorge.length - 1, gorge.indexOf(p) + 1)];
      if (n === p) continue;
      for (let d = p.hw; d < p.hw + 90; d += 2) {
        const tx = n.x - p.x, tz = n.z - p.z, l = Math.hypot(tx, tz);
        top = Math.max(top, at(p.x - tz / l * d * side, p.z + tx / l * d * side));
      }
      lo = Math.min(lo, top); hi = Math.max(hi, top);
    }
  }
  report.gorgeCliffs = [+lo.toFixed(1), +hi.toFixed(1)];
}

// ---- walkability (the game's rules) on the 4 m lattice
const C = W.cell;
const walkable = new Uint8Array(NX * NZ);
const xOf = i => W.minX + i * C, zOf = j => -j * C;
const solidsClosed = [];
function cellOK(x, z, y) {
  if (y < I.WADE) return false;
  if (!(x > W.minX + 8 && x < W.maxX - 8 && z > W.minZ + 8 && z < 6)) return false;
  if (I.solidHit(x, z, y, 0.32)) return false;
  for (const b of solidsClosed) { const dx = x - b.cx, dz = z - b.cz, u = dx * b.c - dz * b.s, v = dx * b.s + dz * b.c; if (Math.abs(u) < b.hx + 0.3 && Math.abs(v) < b.hz + 0.3) return false; }
  return true;
}
function flood(seeds) {
  const seen = new Uint8Array(NX * NZ), surf = new Float32Array(NX * NZ), q = [];
  for (const [x, z, y] of seeds) {
    const i = Math.round((x - W.minX) / C), j = Math.round(-z / C), k = j * NX + i;
    seen[k] = 1; surf[k] = I.surfaceAt(grid, xOf(i), zOf(j), y).y; q.push(k);
  }
  while (q.length) {
    const k = q.pop(), i = k % NX, j = (k - i) / NX, y0 = surf[k];
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= NX || b >= NZ) continue;
      const n = b * NX + a;
      if (seen[n]) continue;
      const x = xOf(a), z = zOf(b), s = I.surfaceAt(grid, x, z, y0 + C * I.MAX_SLOPE);
      if (Math.abs(s.y - y0) > C * I.MAX_SLOPE + 0.3) continue;
      if (!s.platform && I.slopeGrid(grid, x, z) > I.MAX_SLOPE) continue;
      if (!cellOK(x, z, s.y)) continue;
      // the step must also be clear half way (solids thinner than a cell)
      const hx = (x + xOf(i)) / 2, hz = (z + zOf(j)) / 2;
      if (!cellOK(hx, hz, (s.y + y0) / 2)) continue;
      seen[n] = 1; surf[n] = s.y; q.push(n);
    }
  }
  return seen;
}
const reach = (seen, x, z) => seen[Math.round(-z / C) * NX + Math.round((x - W.minX) / C)] === 1;
const L = I.PLAN.landmarks, deck = id => { const m = L.moorings.find(q => q.id === id); return [m.b.cx, m.b.cz, 0.5]; };
// the Kurnugi block's probes are authored (phase 01 frame) and moved with it
const K = (x, z) => I.KURNUGI.toKingdom(x, z);
const probes = {
  U2: [-322, -184], A: deck('A').slice(0, 2), E: deck('E').slice(0, 2), U4: K(848, -1100), G1court: K(505, -875), G2ravine: K(420, -680),
  G3court: K(530, -536), G4path: K(720, -525), G5court: K(880, -575), G6gorge: K(915, -410), U6: K(860, -230), U7hall: K(1080, -160),
  IB: deck('IB').slice(0, 2), ID: deck('ID').slice(0, 2), IT: deck('IT').slice(0, 2)
};
const T0 = Date.now();
const west = flood([[0, -14, 40]]), east = flood([[...deck('E')]]);
for (let k = 0; k < walkable.length; k++) walkable[k] = west[k] ? 1 : east[k] ? 2 : 0;
report.connectivity = {
  fromThreshold: Object.fromEntries(Object.entries(probes).map(([k, [x, z]]) => [k, reach(west, x, z)])),
  fromE: Object.fromEntries(Object.entries(probes).map(([k, [x, z]]) => [k, reach(east, x, z)]))
};
report.islands = Object.fromEntries(['IB', 'ID', 'IT'].map(id => {
  const f = flood([[...deck(id)]]);
  let n = 0; for (const v of f) n += v;
  return [id, { cells: n, areaM2: n * C * C, reachesMainland: reach(f, ...probes.U2) || reach(f, ...probes.U4) }];
}));
// close one gate at a time: the chain must be cut exactly there
const order = ['U4', 'G1court', 'G2ravine', 'G3court', 'G4path', 'G5court', 'G6gorge', 'U6'];
report.gateBypass = L.gates.map((g, k) => {
  solidsClosed.length = 0;
  const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  solidsClosed.push({ cx: g.x, cz: g.z, hx: I.GATE.openW / 2 + 0.5, hz: I.GATE.depth / 2, c, s });
  const f = flood([[...deck('E')]]);
  const before = order.slice(0, k + 1).every(p => reach(f, ...probes[p]));
  const after = order.slice(k + 1).some(p => reach(f, ...probes[p]));
  return { gate: g.id, before, bypassed: after };
});
solidsClosed.length = 0;
report.floodMs = Date.now() - T0;

// ---- boat: the whole route navigable with the hull's clearance
{
  let bad = [], shallow = Infinity;
  for (const p of I.ROUTE.filter((_, i) => i % 2 === 0)) {
    const n = I.ROUTE[Math.min(I.ROUTE.length - 1, I.ROUTE.indexOf(p) + 1)], yaw = Math.atan2(n.x - p.x, n.z - p.z);
    if (!I.boatClear(grid, p.x, p.z, yaw)) bad.push([+p.x.toFixed(0), +p.z.toFixed(0)]);
    shallow = Math.min(shallow, -at(p.x, p.z));
  }
  report.boatRoute = { blocked: bad.length, firstBlocked: bad.slice(0, 5), minCentreDepth: +shallow.toFixed(2) };
  // moored boat start and every deck tip reachable by water
  report.deckTips = L.moorings.map(m => ({ id: m.id, kind: m.kind, size: m.size, depthAtTip: +(-at(...m.tip)).toFixed(2), offsetFromGuide: +m.offset.toFixed(1) }));
}
report.gates = L.gates.map(g => ({ id: g.id, x: g.x, y: g.y, z: g.z, yawDeg: +(g.yaw * 180 / Math.PI).toFixed(1), terrain: +at(g.x, g.z).toFixed(2) }));
report.dais = { centre: [L.dais.x, L.dais.y, L.dais.z], diameter: 2 * L.dais.r, height: L.dais.top - L.dais.y, seats: L.dais.seats.length, court: 100 };
{
  const xs = L.palace.parts.flatMap(b => [b.cx - b.hx, b.cx + b.hx]), zs = L.palace.parts.flatMap(b => [b.cz - b.hz, b.cz + b.hz]), ys = L.palace.parts.map(b => b.y1);
  report.palace = { depthX: Math.max(...xs) - Math.min(...xs), widthZ: Math.max(...zs) - Math.min(...zs), height: Math.max(...ys) - L.palace.y, base: L.palace.y };
}
report.areas = I.AREAS.map(([id]) => ({ id, spawn: I.areaSpawn(id) }));
// for the map: the frame, the anchors, the route, the moorings and the islands
{
  let water = 0;
  for (let k = 0; k < grid.h.length; k++) if (grid.h[k] < 0) water++;
  report.waterAreaKm2 = +(water * C * C / 1e6).toFixed(3);
  report.frame = { minX: W.minX, maxX: W.maxX, minZ: W.minZ, maxZ: W.maxZ, cell: C, nx: NX, nz: NZ, sector: W.sector };
  report.anchorXZ = Object.fromEntries(Object.entries(I.ANCHOR).map(([k, [x, , z]]) => [k, [+x.toFixed(1), +z.toFixed(1)]]));
  report.routeXZ = I.ROUTE.filter((_, i) => i % 6 === 0).map(p => [+p.x.toFixed(1), +p.z.toFixed(1)]);
  report.mooringXZ = L.moorings.map(m => ({ id: m.id, kind: m.kind, shore: m.shore.map(v => +v.toFixed(1)), tip: m.tip.map(v => +v.toFixed(1)) }));
  report.islandXZ = I.ISLANDS.map(i => ({ id: i.id, c: i.c, islet: !!i.islet }));
}
fs.writeFileSync(path.join(OUT, 'plan.json'), JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(OUT, 'height.f32'), Buffer.from(grid.h.buffer));
fs.writeFileSync(path.join(OUT, 'walk.u8'), Buffer.from(walkable.buffer));
console.log(JSON.stringify({ gridMs, floodMs: report.floodMs, route: report.routeLength, sailingAE: report.sailingAE, waterAreaKm2: report.waterAreaKm2, gorgeCliffs: report.gorgeCliffs, connectivity: report.connectivity, gateBypass: report.gateBypass, islands: report.islands, boatRoute: report.boatRoute }, null, 1));
