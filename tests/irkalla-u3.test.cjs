// U3 — Hubur River: the reshaped banks, the rock courses, the navigation lane, wiring (no browser).
//   node --test tests/irkalla-u3.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const I = require('../irkalla-world.js');
require('../irkalla-u2-geology.js');
require('../irkalla-u2.js');
require('../irkalla-u3.js');
const U2 = globalThis.SinIrkallaU2, U3 = globalThis.SinIrkallaU3;

const grid = I.createGrid();
I.fillRows(grid, 0, grid.nz);
const { vgrid, comp: c2 } = U2.plan(I, grid);
const before = Float32Array.from(vgrid.h);
const comp = U3.plan(I, vgrid, { avoid: c2.photo });
const R = I.ROUTE;

test('relief: the banks are reshaped, never where anyone walks, never in the boat\'s lane', () => {
  const rel = comp.relief;
  assert.ok(rel && rel.moved > 50000, 'the corridor is reshaped (' + (rel && rel.moved) + ' cells)');
  let open = 0;
  for (let k = 0; k < before.length; k++) {
    if (Math.abs(before[k] - vgrid.h[k]) <= 0.01) continue;
    const i = k % vgrid.nx, j = Math.floor(k / vgrid.nx), x = I.WORLD.minX + i * I.WORLD.cell, z = -j * I.WORLD.cell;
    if (I.opennessAt(x, z) > 0.05) open++;
  }
  assert.equal(open, 0, 'walkable ground moved');
  // the boat clears the whole route on the reshaped bed
  let blocked = 0;
  for (let k = 0; k < R.length - 1; k++) { const a = R[k], b = R[k + 1]; if (!I.boatClear(vgrid, a.x, a.z, Math.atan2(b.x - a.x, b.z - a.z))) blocked++; }
  assert.equal(blocked, 0, 'route samples blocked for the boat');
  // the moorings keep their ground
  const old = { ...vgrid, h: before };
  for (const m of I.PLAN.landmarks.moorings) for (const [u, v] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) {
    const x = m.b.cx + u, z = m.b.cz + v;
    assert.ok(Math.abs(I.sampleGrid(vgrid, x, z) - I.sampleGrid(old, x, z)) < 0.01, m.id + ' moved');
  }
});

test('relief: no 4 m staircase on the sculpted land (continuous faces), the shelf under the banks', () => {
  const rel = comp.relief, b = rel.box;
  let worst = 0, steps = 0, n = 0;
  for (let j = 1; j < b.RH - 1; j++) for (let i = 1; i < b.RW - 1; i++) {
    const k = j * b.RW + i, cv = vgrid.u3Carved.mask;
    if (rel.keep[k] < 0.99 || rel.keep[k + 1] < 0.99) continue;
    if (cv[k] || cv[k + 1]) continue;                                 // carved: under the rock scans
    const g = (b.j0 + j) * vgrid.nx + b.i0 + i, y0 = vgrid.h[g], y1 = vgrid.h[g + 1];
    if (y0 < 0 && y1 < 0) continue;                                   // under the water: the bed
    const d = Math.abs(y1 - y0); n++;
    worst = Math.max(worst, d); if (d > 11) steps++;
  }
  assert.ok(n > 20000);
  assert.ok(worst < 14, 'steepest land step ' + worst.toFixed(1) + ' m');
  assert.ok(steps / n < 0.002, 'steps over 11 m: ' + steps);
  // the carve under the scans: substantial, bounded
  assert.ok(vgrid.u3Carved.cells > 20000 && vgrid.u3Carved.depth < 45, JSON.stringify({ cells: vgrid.u3Carved.cells, depth: vgrid.u3Carved.depth }));
  // shallows: water beside the land is shallow (the shelf), deep water is mid-river
  let shallow = 0, edge = 0;
  for (let k = 0; k < R.length; k += 4) {
    const p = R[k], nx = -(R[Math.min(R.length - 1, k + 1)].z - p.z), nz = R[Math.min(R.length - 1, k + 1)].x - p.x, l = Math.hypot(nx, nz) || 1;
    for (const side of [-1, 1]) {
      let d = 0; while (d < 220 && I.sampleGrid(vgrid, p.x + nx / l * side * d, p.z + nz / l * side * d) < 0) d += 1;
      if (d >= 220 || d < 6) continue;
      edge++;
      const y = I.sampleGrid(vgrid, p.x + nx / l * side * (d - 3), p.z + nz / l * side * (d - 3));
      if (y > -2.2) shallow++;
    }
  }
  assert.ok(edge > 100 && shallow / edge > 0.8, 'shallow margins ' + shallow + ' / ' + edge);
});

test('rock courses: the real scans from base to summit, grounded, facing the water, deterministic', () => {
  const kinds = comp.counts;
  assert.ok(kinds.shore > 150 && kinds.wall > 600 && kinds.crest > 60, JSON.stringify(kinds));
  for (const p of comp.pieces) {
    assert.ok(U3.KIT[p.asset], p.asset);
    // a scan never floats: its base is at or under the lowest ground of its footprint
    assert.ok(p.y <= I.sampleGrid(vgrid, p.cx, p.cz) + 0.05, 'floating ' + p.asset + ' at ' + p.cx.toFixed(0) + ',' + p.cz.toFixed(0));
    assert.ok(Number.isFinite(p.yaw) && p.sx > 0 && p.sy > 0 && p.sz > 0);
  }
  // levels: rows from the waterline to the crests
  const heights = comp.pieces.map(p => p.y + p.h);
  assert.ok(Math.max(...heights) > 80, 'the courses reach the crests');
  // the lane stays open: no scan in the boat's channel
  const F = U3.routeFrame(I);
  for (const p of comp.pieces) if (p.y + p.h > -1.2) {
    const s = R.reduce((b, q) => Math.min(b, Math.hypot(q.x - p.cx, q.z - p.cz)), Infinity);
    const r = I.riverAt(p.cx, p.cz);
    assert.ok(s > Math.min(12, (r.seg >= 0 ? r.hw : 40) * 0.5) || I.sampleGrid(vgrid, p.cx, p.cz) > 0, 'a rock in the lane at ' + p.cx.toFixed(0) + ',' + p.cz.toFixed(0));
  }
  // the route A → E since the compaction (phase 02): ~0.9 km (phase 01: 2.5 km)
  assert.ok(F.length > 800 && F.length < 1020, 'route ' + F.length);
  // deterministic
  const g2 = I.createGrid(); I.fillRows(g2, 0, g2.nz);
  const again = U3.plan(I, U2.plan(I, g2).vgrid, { avoid: c2.photo });
  assert.equal(again.pieces.length, comp.pieces.length);
  assert.deepEqual(again.pieces.slice(0, 50).map(p => [p.x, p.y, p.z]), comp.pieces.slice(0, 50).map(p => [p.x, p.y, p.z]));
});

test('no bank or skyline rock blocks a road: the routes through Kurnugi and the gates stay open', () => {
  const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const blocking = [];
  for (const c of comp.colliders.filter(q => q.tag === 'u3-rock')) for (const p of I.PATHS)
    for (let k = 0; k < p.pts.length - 1; k++) if (seg(c.x, c.z, p.pts[k], p.pts[k + 1]) < c.r + 0.4) blocking.push([p.id, +c.x.toFixed(0), +c.z.toFixed(0), +c.r.toFixed(1)]);
  assert.deepEqual(blocking, []);
  // the skyline masses stand on the high ground, never on walkable ground
  for (const q of comp.pieces.filter(q => q.kind === 'crest')) assert.ok(I.opennessAt(q.cx, q.cz) <= 0.2, 'crest on walkable ground at ' + q.cx.toFixed(0) + ',' + q.cz.toFixed(0));
});

test('the reference tableau: lamassu at A, the inscribed cylinder in the shallows, arch, columns, tower', () => {
  const names = [...comp.ruins, ...comp.relics].map(r => r.name);
  for (const n of ['LamassuReliefA', 'InscribedJar', 'CuneiformTablet', 'Arch', 'ColumnTall']) assert.ok(names.includes(n), n);
  const A = I.PLAN.landmarks.moorings.find(m => m.id === 'A');
  const lam = comp.relics.find(r => r.name === 'LamassuReliefA'), jar = comp.relics.find(r => r.name === 'InscribedJar');
  assert.ok(Math.hypot(lam.x - A.shore[0], lam.z - A.shore[1]) < 25, 'the relief beside dock A');
  const jy = I.sampleGrid(vgrid, jar.x, jar.z);
  assert.ok(jy < -0.2 && jy > -1.6, 'the cylinder lies in the shallows (' + jy.toFixed(2) + ')');
  assert.ok(comp.ruins.filter(r => r.name === 'Arch' && r.sy > 3).length === 2, 'the tower');
  // the water's contact rings: rocks and ruins standing in the water
  assert.ok(comp.emergent.length > 20);
});

test('splat: one pair over the kingdom grid, cavities shaded, the rectangle and mask sane', async () => {
  const sp = await U3.splat(null, I, vgrid, comp, null);
  assert.equal(sp.nx, Math.round((U3.SPLAT.x1 - U3.SPLAT.x0) / U3.SPLAT.cell) + 1);
  // the splat covers exactly the kingdom grid
  assert.deepEqual([U3.SPLAT.x0, U3.SPLAT.x1, U3.SPLAT.z0, U3.SPLAT.z1], [I.WORLD.minX, I.WORLD.maxX, I.WORLD.maxZ, I.WORLD.minZ]);
  let mn = 255, mask = 0;
  for (let k = 0; k < sp.B.length; k += 4) { mn = Math.min(mn, sp.B[k + 3]); if (sp.B[k + 2] === 255) mask++; }
  assert.ok(mn >= 96 && mn < 200, 'cavity shading ' + mn);
  assert.ok(mask / (sp.B.length / 4) > 0.9);
});

test('wiring: U3 loads before the world, no developer-mode dependency, registered area', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const at = f => html.indexOf('data-src="' + f);
  for (const f of ['irkalla-terrain.js', 'irkalla-assets.js', 'irkalla-u2.js', 'irkalla-u3.js', 'irkalla-water.js', 'irkalla-boat.js']) {
    assert.ok(at(f) > 0, f); assert.ok(at(f) < at('irkalla-world.js'), f + ' before the world');
    assert.ok(!/SinDevHub/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f);
  }
  assert.ok(at('irkalla-assets.js') < at('irkalla-u2.js'), 'the shared cache before the districts');
  assert.ok(I.AREAS.some(a => a[0] === 'U3_HuburRiver'));
  // no archive is fetched at runtime
  for (const f of ['irkalla-u3.js', 'irkalla-water.js', 'irkalla-assets.js']) assert.ok(!/\.zip\b/i.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f);
});

test('an arch is lowered until both of its real piers touch the shaped bank', { skip: !process.env.THREE_DIR }, () => {
  const T = require(path.resolve(process.env.THREE_DIR, 'build/three.cjs'));
  const geometry = new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([
    -1.4, 0, 0, -1.4, .2, .2, 1.4, 0, 0, 1.4, .2, -.2, 0, 3, 0
  ], 3));
  const matrix = new T.Matrix4();
  const arch = { name: 'Arch', x: 0, y: 1, z: 0, yaw: 0, tilt: 0, roll: 0, scale: 1 };
  const drop = U3.foundationDrop(T, arch, [[{ geometry, matrix }]], matrix, x => x > 0 ? -2 : 2);
  assert.equal(drop, 3.22);
});

test('the Hubur waterline supports all five islands and both banks without altering the bed or blocking landings', async () => {
  const plants=require('../irkalla-u3-vegetation.js');
  const bed=Float32Array.from(vgrid.h);
  const field=await plants.shoreline(I,vgrid);
  const tiles=await plants.plan(I,vgrid,comp,field,{avoid:c2.photo});
  const entries=tiles.flatMap(tile=>tile.plants);
  const dry=plants.blockers(I,comp,c2.photo);
  assert.deepEqual(vgrid.h,bed);
  assert.ok(entries.length>2700 && entries.length<10500, 'planned roots ' + entries.length);
  for(const island of I.ISLANDS) {
    const cover=entries.filter(plant=>plant.island===island.id);
    assert.ok(cover.some(p=>p.kind==='grass') && cover.some(p=>p.kind==='reed'), island.id);
    assert.ok(cover.every(p=>p.y>=-.24));
  }
  const route=I.ROUTE;
  const banks=new Set();
  let reeds=0;
  for(const p of entries) {
    assert.equal(I.sampleGrid(vgrid,p.x,p.z),p.y);
    assert.ok(!dry(p.x,p.z,0));
    if(p.kind==='reed') { assert.ok(p.dist<13 && p.y<3.25); reeds++; }
    if(p.island) continue;
    let best=0;
    for(let i=1;i<route.length-1;i++){
      if((route[i].x-p.x)**2+(route[i].z-p.z)**2 < (route[best].x-p.x)**2+(route[best].z-p.z)**2) best=i;
    }
    const a=route[best],b=route[best+1];
    banks.add(Math.sign((b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x)));
  }
  assert.ok(banks.has(1) && banks.has(-1));
  assert.ok(reeds>100);
  const flowers=entries.filter(p=>p.name==='Lupine');
  assert.ok(flowers.length>=12 && flowers.length<=35, 'lupines ' + flowers.length);
  for(const island of I.ISLANDS) assert.ok(flowers.some(p=>p.island===island.id), island.id);
  assert.deepEqual(plants.groundWeights(39,37,.6,false,.5),[0,0,0]);
  const sp=await U3.splat(null,I,vgrid,comp,null,field);
  assert.ok(sp.cover.some(value=>value>200));
});

test('the vegetation runtime pack contains rooted LODs and keeps the shared terrain within 16 samplers', () => {
  const glb=fs.readFileSync(path.join(ROOT,'assets/irkalla/u3/hubur-plants.glb'));
  const g=JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)));
  assert.ok(g.extensionsRequired.includes('EXT_meshopt_compression'));
  assert.ok(g.extensionsRequired.includes('KHR_texture_basisu'));
  const names=g.nodes.map(n=>n.name);
  for(const species of ['Grass','Tussock','Shrub','ReedA','ReedB','ReedC','Lupine']) {
    assert.ok(names.includes(species+'_0') && names.includes(species+'_1'));
  }
  assert.equal(g.meshes[g.nodes.find(n=>n.name==='Lupine_0').mesh].primitives.length,1);
  assert.ok(g.asset.extras.sources.some(source=>source.title?.includes('Yellow bush lupine')));
  assert.ok(g.materials.every(m=>m.alphaMode!=='BLEND'));
  assert.equal(fs.readFileSync(path.join(ROOT,'assets/irkalla/u3/hubur-ground.ktx2')).readUInt32LE(32),6);
  const shader=fs.readFileSync(path.join(ROOT,'irkalla-terrain.js'),'utf8');
  assert.equal([...shader.matchAll(/uniform\s+(?:highp\s+)?sampler\w+\s+/g)].length+3,16);
});
