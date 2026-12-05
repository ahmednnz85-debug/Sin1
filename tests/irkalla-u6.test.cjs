'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../irkalla-world.js');
const U6 = require('../irkalla-u6.js');
const root = path.join(__dirname, '..');
const glb = file => { const d = fs.readFileSync(path.join(root, file)); return JSON.parse(d.toString('utf8', 20, 20 + d.readUInt32LE(12))); };

test('U6 kit: one node per used piece, shared KTX2 material, Meshopt geometry, sizes match the plan', () => {
  const kit = glb('assets/irkalla/u6/judgment-kit.glb');
  assert.ok(kit.extensionsUsed.includes('KHR_texture_basisu') && kit.extensionsUsed.includes('EXT_meshopt_compression'));
  assert.equal(kit.materials.length, 1);
  const names = kit.nodes.filter(n => n.mesh !== undefined).map(n => n.name).sort();
  assert.deepEqual(names, Object.keys(U6.KIT).sort());
  for (const p of I.PLAN.landmarks.dais.props) assert.ok(names.includes(p.name), p.name);
  for (const f of ['floor-circle', 'frieze', 'masonry', 'walk', 'slab', 'ring', 'medallion'])
    for (const s of ['', '-n']) assert.ok(fs.statSync(path.join(root, 'assets/irkalla/u6', f + s + '.ktx2')).size > 1000, f + s);
});

test('U6 plan: seven seats (throne in the middle) on the dais, no piece on a ramp, no two solids overlapping', () => {
  const d = I.PLAN.landmarks.dais;
  assert.equal(d.seats.length, 7);
  for (const s of d.seats) assert.ok(Math.hypot(s.cx - d.x, s.cz - d.z) < d.r - 2 && s.y0 >= d.top - 1, 'seat on the dais');
  const throne = d.props.find(p => p.name === 'Throne');
  assert.ok(Math.hypot(throne.x - d.x, throne.z - d.z) > 7, 'throne at the back');
  const u6 = I.PLAN.solids.filter(b => b.tag === 'seat' || b.tag.startsWith('u6-'));
  const corners = b => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [b.cx + u * b.hx * b.c + v * b.hz * b.s, b.cz - u * b.hx * b.s + v * b.hz * b.c]);
  const apart = (a, b) => { const A = corners(a), B = corners(b);
    for (const P of [A, B]) for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4], n = [q[1] - p[1], p[0] - q[0]];
      const pa = A.map(x => x[0] * n[0] + x[1] * n[1]), pb = B.map(x => x[0] * n[0] + x[1] * n[1]);
      if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return true; } return false; };
  for (let i = 0; i < u6.length; i++) for (let j = i + 1; j < u6.length; j++)
    if (!(u6[i].tag === 'u6-wall_curved' && u6[j].tag === 'u6-wall_curved')) assert.ok(apart(u6[i], u6[j]), u6[i].tag + ' / ' + u6[j].tag);
  for (const r of d.ramps) for (const b of u6) assert.ok(apart(r.b, b), 'ramp clear of ' + b.tag);
});

test('U6 route: Seven Gates → walkway → dais → Ganzir, walked step by step with the game\'s own movement rule', () => {
  const grid = I.createGrid(); I.fillRows(grid, 0, grid.nz);
  const d = I.PLAN.landmarks.dais, [inR, outR] = d.ramps;
  const G7 = I.ANCHOR.G7, road = I.PATHS.find(p => p.id === 'U7-road').pts;
  const out = (a, r) => [d.x + Math.sin(a) * r, d.z + Math.cos(a) * r];
  const way = d.way.map(([x, z]) => I.KURNUGI.toKingdom(x, z));
  const legs = [[G7[0], G7[2]], out(inR.a, 60), out(inR.a, 33), out(inR.a, 4), [d.x, d.z], out(outR.a, 4), out(outR.a, 33), ...road.map(p => [p[0], p[1]]), way[way.length - 1]];
  // and the paved way itself, along both of its edges (4 m either side of its line), back and forth
  const side = o => way.map(([x, z], k) => { const [ax, az] = way[Math.max(0, k - 1)], [bx, bz] = way[Math.min(way.length - 1, k + 1)], L = Math.hypot(bx - ax, bz - az);
    return [x - (bz - az) / L * o, z + (bx - ax) / L * o]; });
  legs.push(...side(4).reverse(), ...side(-4));
  let [x, z] = legs[0], y = I.sampleGrid(grid, x, z), steps = 0;
  for (const [tx, tz] of legs.slice(1)) {
    for (let n = Math.ceil(Math.hypot(tx - x, tz - z) / .25), k = 1; k <= n; k++) {
      const nx = x + (tx - x) / (n - k + 1), nz = z + (tz - z) / (n - k + 1);
      const why = I.blocked(grid, nx, nz, x, z, y);
      assert.equal(why, null, 'blocked (' + why + ') at ' + nx.toFixed(1) + ',' + nz.toFixed(1));
      y = I.surfaceAt(grid, nx, nz, y).y; x = nx; z = nz; steps++;
    }
  }
  assert.ok(steps > 2000, 'steps ' + steps);
  // the ruins beside the way to Ganzir stand off its paved line (≥ 7 m), none in the forecourt's approach to the stair
  const toWay = (px, pz) => Math.min(...way.slice(1).map(([bx, bz], k) => { const [ax, az] = way[k], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }));
  for (const p of d.props.filter(p => Math.hypot(p.x - d.x, p.z - d.z) > 60)) assert.ok(toWay(p.x, p.z) >= 7, p.name + ' off the way ' + toWay(p.x, p.z).toFixed(1));
  // the pieces themselves are solid: walking from the dais centre into the throne, and into the column
  const into = (b, x0, z0, feet) => { let px = x0, pz = z0;
    for (let k = 1; k <= 200; k++) { const nx = x0 + (b.cx - x0) * k / 200, nz = z0 + (b.cz - z0) * k / 200;
      const why = I.blocked(grid, nx, nz, px, pz, feet); if (why) return why; px = nx; pz = nz; } return null; };
  assert.equal(into(d.seats[0], d.x, d.z, d.top), 'solid', 'throne');
  const col = I.PLAN.solids.find(b => b.tag === 'u6-column_intact');
  assert.equal(into(col, d.x + (col.cx - d.x) * 1.6, d.z + (col.cz - d.z) * 1.6, d.y), 'solid', 'column');
});
