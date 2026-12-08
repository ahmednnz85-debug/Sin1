'use strict';
// Abzu, Blockout V2.1 (docs/abzu-v2.1): the package frame, no land bypass, spawns and moorings, the temple levels,
// the crossing hook and the chapter wiring (abzu-world.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const A = require('../abzu-world.js');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let gridPromise = null;
const grid = () => gridPromise || (gridPromise = A.buildGrid(() => Promise.resolve()));

// on foot every 0.3 m: the stage's own blocked() and surfaceAt() decide, as a player's step
function walk(g, pts) {
  let [x, z] = pts[0], y = A.surfaceAt(g, x, z, (pts[0][2] ?? 60) + .3).y;
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, az] = pts[s], [bx, bz] = pts[s + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / .3);
    for (let i = 1; i <= n; i++) {
      const nx = ax + (bx - ax) * i / n, nz = az + (bz - az) * i / n, why = A.blocked(g, nx, nz, x, z, y);
      if (why) return { blocked: why, at: [+nx.toFixed(1), +nz.toFixed(1)], y };
      x = nx; z = nz; y = A.surfaceAt(g, x, z, y).y;
    }
  }
  return { blocked: null, y };
}

test('the package: 700 × 950 m, the layout and relief generated from docs/abzu-v2.1', () => {
  assert.deepEqual([A.WORLD.minX, A.WORLD.maxX, A.WORLD.minZ, A.WORLD.maxZ], [-350, 350, -475, 475]);
  const out = require('child_process').execFileSync('python3', [path.join(ROOT, 'tools/abzu-layout.py'), '--check'], { encoding: 'utf8' });
  assert.match(out, /match docs\/abzu-v2\.1/);
  assert.deepEqual(Object.keys(A.REGIONS), ['A1', 'A3', 'A4', 'A5', 'A6', 'A7']);
  assert.deepEqual(A.DOCKS.map(d => d.id), ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
});

// flood fill on foot (1 m lattice, the stage's own blocked() and surfaceAt()): the envelopes reached from a spawn
function reach(g, sp) {
  const id = (i, j, f) => i + ',' + j + ',' + Math.round(f * 2), zones = new Set();
  const f0 = A.surfaceAt(g, Math.round(sp[0]), Math.round(sp[2]), sp[1] + .3).y, q = [[Math.round(sp[0]), Math.round(sp[2]), f0]], seen = new Set([id(...q[0])]);
  while (q.length) {
    const [i, j, f] = q.pop();
    zones.add(g.zone[A.nodeOf(i, j)]);
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      let px = i, pz = j, pf = f, ok = true;
      for (let s = 1; s <= 6 && ok; s++) {
        const qx = i + di * s / 6, qz = j + dj * s / 6;
        if (A.blocked(g, qx, qz, px, pz, pf)) ok = false; else { pf = A.surfaceAt(g, qx, qz, pf).y; px = qx; pz = qz; }
      }
      if (!ok) continue;
      const k = id(i + di, j + dj, pf);
      if (!seen.has(k)) { seen.add(k); q.push([i + di, j + dj, pf]); }
    }
  }
  return [...zones].filter(z => z !== A.ZONE.water).sort();
}
test('no way round on foot: the boat is needed, the ridge trail is the only land link (A6 ↔ A7)', async () => {
  const g = await grid(), I = k => A.REGIONS[k].index;
  for (const k of ['A1', 'A3', 'A4', 'A5']) assert.deepEqual(reach(g, A.PLAN.spawns[k]), [I(k)], k);
  assert.deepEqual(reach(g, A.PLAN.spawns.A6), [I('A6'), I('A7'), A.ZONE.trail].sort());
  assert.deepEqual(reach(g, A.PLAN.spawns.A7), [I('A6'), I('A7'), A.ZONE.trail].sort());
});

test('no soft-lock: from every cell reached on foot the spawn can be reached again (tools/abzu-softlocks.cjs)', async () => {
  const found = await require('../tools/abzu-softlocks.cjs').find(await grid());
  assert.equal(found.size, 0, 'run node tools/abzu-softlocks.cjs');
});

test('spawns on free floor; six moorings with clear berths', async () => {
  const g = await grid();
  for (const [k, sp] of Object.entries(A.PLAN.spawns)) {
    const y = A.surfaceAt(g, sp[0], sp[2], sp[1] + .3).y;
    assert.equal(A.blocked(g, sp[0], sp[2], sp[0], sp[2], y), null, k);
  }
  for (const m of A.PLAN.moorings) {
    const ok = [-1, 1].some(side => { const b = A.berthPosition(m, side, 0); return A.boatClear(g, b.x, b.z, m.yaw); });
    assert.ok(ok, m.id + ' berth');
    assert.ok(A.boatClear(g, m.approach[0], m.approach[1], m.yaw) || A.boatClear(g, m.approach[0], m.approach[1], m.yaw + Math.PI / 2), m.id + ' approach');
  }
});

// A1, the arrival mooring (abzu-arrival.js): one walk joins every level of the composition; the moat and the culverts
// are closed to walking and to the boat; the geometry carries normals and UVs on every surface slot
test('A1: every level is joined on foot from the gate, the moat stays water', async () => {
  const g = await grid(), R = require('../abzu-arrival.js'), S = A.PLAN.spawns;
  const sp = S.A1, id = (i, j, f) => i + ',' + j + ',' + Math.round(f * 2);
  const f0 = A.surfaceAt(g, Math.round(sp[0]), Math.round(sp[2]), sp[1] + .3).y, q = [[Math.round(sp[0]), Math.round(sp[2]), f0]], seen = new Map([[id(...q[0]), q[0]]]);
  while (q.length) {
    const [i, j, f] = q.pop();
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      let px = i, pz = j, pf = f, ok = true;
      for (let s = 1; s <= 6 && ok; s++) { const qx = i + di * s / 6, qz = j + dj * s / 6; if (A.blocked(g, qx, qz, px, pz, pf)) ok = false; else { pf = A.surfaceAt(g, qx, qz, pf).y; px = qx; pz = qz; } }
      if (!ok) continue;
      const k = id(i + di, j + dj, pf); if (!seen.has(k)) { seen.set(k, [i + di, j + dj, pf]); q.push([i + di, j + dj, pf]); }
    }
  }
  const at = (u, v, y) => { const [x, z] = R.W(u, v); return [...seen.values()].some(([i, j, f]) => Math.hypot(i - x, j - z) < 1.6 && Math.abs(f - y) < .05); };
  const L = R.LV;
  const levels = { 'gate plaza': [0, 5, L.gate], causeway: [0, 20, L.gate], 'ring terrace': [-26, R.VC, L.ring], 'ring terrace (right)': [26, R.VC, L.ring],
    platform: [0, R.VC, L.circle], 'bridge': [-33, R.VC, L.circle], 'promenade': [-44, R.VC - 6, L.circle], 'side walkway': [55, R.VC, L.tier],
    'rear landing': [0, 96, L.tier], 'harbour terrace': [-30, 112, L.harbour], 'stair landing': [-23, 126.4, R.STAIR.midY], quay: [0, 128, L.quay],
    'pier deck': [0, R.PIER.root + 9, L.deck] };
  for (const [name, [u, v, y]] of Object.entries(levels)) assert.ok(at(u, v, y), name + ' reached on foot');
  for (const k of ['A1C', 'A1H', 'A1Q', 'A1S']) { const p = S[k], y = A.surfaceAt(g, p[0], p[2], p[1] + .3).y; assert.ok(seen.has(id(Math.round(p[0]), Math.round(p[2]), A.surfaceAt(g, Math.round(p[0]), Math.round(p[2]), y + .3).y)), k); }
  // nothing above the harbour terrace (no parapet or cheek top to walk on)
  assert.ok([...seen.values()].every(([, , f]) => f <= L.harbour + .01));
  // the moat, the culverts and the basin under the quay: water to Sîn, too shallow for the boat
  for (const [u, v] of [[-12, 33], [-35, R.VC + 8], [-15, 100], [22, 115], [-22, 120], [30, 127]]) {
    const [x, z] = R.W(u, v), under = v > R.HB.v0;                  // under the harbour terrace (culverts) and the shelf
    if (!under) assert.equal(A.blocked(g, x, z, x, z, A.sampleGrid(g, x, z)), 'water', 'moat ' + u + ',' + v);
    assert.equal(A.boatClear(g, x, z, R.THETA), false, 'boat ' + u + ',' + v);
  }
  // the gate: the machine's frame on the plaza, Sîn's spawn before the ring, facing the platform
  assert.equal(A.GATE_FRAME[1], L.gate);
  assert.ok(Math.abs(A.surfaceAt(g, sp[0], sp[2], L.gate + .3).y - L.gate) < 1e-6);
});

test('A1: procedural geometry, every surface slot with normals and UVs (metres), within the mobile budget', async () => {
  const T = await import('../vendor/three/build/three.module.js'), R = require('../abzu-arrival.js');
  const parts = R.build(T);
  assert.deepEqual([...parts.keys()].sort(), Object.keys(R.MATS).sort());
  let tris = 0;
  for (const [key, geo] of parts) {
    for (const a of ['position', 'normal', 'uv']) assert.ok(geo.attributes[a] && geo.attributes[a].array.every(Number.isFinite), key + ' ' + a);
    assert.equal(geo.attributes.uv.count, geo.attributes.position.count, key);
    tris += geo.index.count / 3;
  }
  assert.ok(tris < 60000, 'A1 triangles ' + tris);
  // the colliders: oriented boxes, discs and annular sectors with finite spans
  for (const c of R.PLAN.colliders) assert.ok(Number.isFinite(c.y0) && Number.isFinite(c.y1) && c.y1 > c.y0, c.tag);
  assert.ok(R.PLAN.colliders.some(c => c.arc) && R.PLAN.flights.length >= 11 && R.PLAN.falls.length >= 10);
});

// the A1 cladding (abzu-arrival-cladding.js, assets/abzu/a1 from tools/abzu-a1-textures.py): the layer orders the
// shaders read agree with the manifest and with abzu-arrival.js CLAD, every sheet is present at its declared size
// (each side ≤ 2560 px, under the WebKit decoder limit), and every vertex carries a valid `clad` attribute
function jpegSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.readUInt16BE(0), 0xffd8, file);
  for (let i = 2; i < b.length;) {
    const m = b.readUInt16BE(i), len = b.readUInt16BE(i + 2);
    if (m >= 0xffc0 && m <= 0xffcf && m !== 0xffc4 && m !== 0xffc8 && m !== 0xffcc) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error('no SOF in ' + file);
}
test('A1 cladding: the texture sets, their manifest and the clad attribute of every surface', async () => {
  const C = require('../abzu-arrival-cladding.js'), R = require('../abzu-arrival.js'), T = await import('../vendor/three/build/three.module.js');
  const man = JSON.parse(read(C.MANIFEST));
  assert.deepEqual(Object.keys(man.sets).sort(), Object.keys(C.ORDER).sort());
  const byIndex = o => Object.entries(o).sort((a, b) => a[1] - b[1]).map(e => e[0]);
  assert.deepEqual(C.ORDER.stone, byIndex(R.CLAD.STONE), 'stone layers = CLAD.STONE');
  assert.deepEqual(C.ORDER.band, byIndex(R.CLAD.BAND).filter(k => R.CLAD.BAND[k] < C.ORDER.band.length), 'band layers = CLAD.BAND');
  let bytes = 0;
  for (const [name, set] of Object.entries(man.sets)) {
    assert.deepEqual(set.layers, C.ORDER[name], name + ' layer order');
    const [cols, rows] = set.grid;
    assert.ok(cols * rows >= set.layers.length, name + ' grid');
    for (const f of [set.albedo, set.pbr]) {
      const [w, h] = jpegSize(path.join(ROOT, C.DIR, f));
      assert.deepEqual([w, h], [cols * set.width, rows * set.height], f);
      assert.ok(w <= 2560 && h <= 2560, f + ' ' + w + '×' + h);
      bytes += fs.statSync(path.join(ROOT, C.DIR, f)).size;
    }
  }
  assert.ok(bytes < 12 * 1024 * 1024, 'A1 cladding download ' + bytes);
  // the three source sheets the tool reads stay out of the published bundle, and the runtime index never names them
  const sheets = [...read('tools/abzu-a1-textures.py').matchAll(/os\.path\.join\(ROOT, 'assets', '([^']+\.PNG)'\)/g)].map(m => m[1]);
  assert.equal(sheets.length, 3);
  for (const f of sheets) {
    assert.ok(read('.github/pages/exclude.txt').includes('/assets/' + f + '\n'), 'source sheet excluded from the bundle: ' + f);
    assert.ok(!read(C.MANIFEST).includes(f.replace(/\.PNG$/, '')), 'the manifest names no excluded sheet: ' + f);
  }
  const parts = R.build(T), stones = Object.keys(R.CLAD.STONE).length, bands = Object.keys(R.CLAD.BAND).length;
  for (const [key, geo] of parts) {
    const c = geo.attributes.clad;
    assert.ok(c && c.itemSize === 4 && c.count === geo.attributes.position.count, key + ' clad');
    for (let i = 0; i < c.count; i++) {
      const bu = c.getX(i), bv = c.getY(i), band = c.getZ(i), stone = c.getW(i);
      assert.ok(Number.isFinite(bu) && Number.isFinite(bv), key + ' band uv');
      assert.ok(Number.isInteger(band) && band >= 0 && band < bands, key + ' band layer ' + band);
      assert.ok(Number.isInteger(stone) && stone >= 0 && stone < stones, key + ' stone layer ' + stone);
    }
  }
  // load order, relative paths only, nothing reaches the developer hub
  const tags = [...read('index.html').matchAll(/data-src="([^"?]+)/g)].map(m => m[1]), at = f => tags.indexOf(f);
  assert.ok(at('abzu-arrival.js') >= 0 && at('abzu-arrival.js') < at('abzu-arrival-cladding.js') && at('abzu-arrival-cladding.js') < at('abzu-world.js'));
  const src = read('abzu-arrival-cladding.js');
  assert.ok(!/SinDevHub/.test(src) && !/['"`]\/(Sin1\/|assets)/.test(src));
});

test('the temple: L0 hall on the slab, the guardian arena at +18 under it, its flights to the upper landing', async () => {
  const g = await grid(), S = A.PLAN.spawns;
  assert.equal(A.surfaceAt(g, S.HALL[0], S.HALL[2], 30.3).y, 30);
  assert.equal(A.surfaceAt(g, S.ARENA[0], S.ARENA[2], 18.3).y, 18);
  const f1 = A.PLAN.flights.find(f => f.id === 'T71 flight 1'), f2 = A.PLAN.flights.find(f => f.id === 'T71 flight 2');
  assert.deepEqual([f2.low[2], f2.high[2], f1.low[2], f1.high[2]], [18, 24, 24, 30]);
  const r = walk(g, [[S.ARENA[0], S.ARENA[2], 18], [f2.low[0] - 4, f2.low[1] + 2], [f2.low[0], f2.low[1] + .5], [f2.high[0], f2.high[1] - .5], [f1.low[0], f1.low[1]], [f1.high[0], f1.high[1] - 1]]);
  assert.equal(r.blocked, null, JSON.stringify(r)); assert.ok(Math.abs(r.y - 30) < .1);
});

test('the save and the area registry', () => {
  assert.equal(A.SAVE, 'sin:abzu-world:v1');
  const src = read('abzu-world.js');
  assert.match(src, /SinAreas\.chapter\(\{ stage: 'abzu'/);
  for (const id of ['A1_ArrivalGate', 'A2_SacredLake', 'A3_PalmBeach', 'A4_SacredIsland', 'A5_SunkenCity', 'A6_WaterfallValley', 'A7_TempleOfEnki', 'L67_RidgeTrail'])
    assert.ok(A.NAMES.some(n => n[0] === id), id);
  // the developer hub does not write the real save
  assert.match(src, /if \(!opts\.developer\) writeSave/);
});

test('the crossing hook: the transit gate hands its black to the next chapter and never fades back', async () => {
  const T = await import('../vendor/three/build/three.module.js');
  const Transit = require('../irkalla-u7-transit.js'), Activation = require('../irkalla-u8-transit-activation.js');
  const room = new T.Group(); room.updateMatrixWorld(true);
  const gem = (x, y, z) => ({ material: new T.MeshStandardMaterial(), box: new T.Box3(new T.Vector3(x - .2, y - .1, z - .2), new T.Vector3(x + .2, y, z + .2)),
    tip: new T.Vector3(x, y, z), centre: new T.Vector3(x, y - .05, z) });
  const anchors = { room, gems: { altar: gem(-3.83, 1.29, 4.95), obelisks: [gem(-6.27, 4.98, 5.92), gem(6.27, 4.98, 5.92), gem(-5.79, 3.8, 8.83), gem(5.79, 3.8, 8.83)] },
    gate: { ...Transit.GATE, centre: new T.Vector3(0, Transit.GATE.centreY, Transit.GATE.plane) }, medallion: new T.Vector3(0, 0, 3.95), consoleYaw: .28,
    ornaments: new T.MeshStandardMaterial(), lights: { purple: { intensity: 10.6 } }, filaments: { value: 1 }, sheen: { value: 1 }, setSurge() {} };
  let asked = 0, blackAtAsk = null;
  const a = Activation.create(T, anchors, { active: true, onCrossed: () => { asked++; blackAtAsk = a.inspect().phase; return true; } });
  const hero = new T.Object3D(); room.add(hero);
  const camera = new T.PerspectiveCamera(50, 2, .1, 100);
  const ctx = { hero, camera, setFacing: v => { hero.rotation.y = v; }, chapterCinematicAllowed: true };
  const step = (n = 1, dt = 1 / 30) => { for (let i = 0; i < n; i++) { a.update(dt, ctx, hero.position.x, hero.position.y, hero.position.z); a.frame(camera, () => {}); } };
  step(30);
  assert.equal(a.inspect().phase, 'open', 'a machine awake in the save can be crossed at once');
  hero.position.set(0, 1.58, 9.70); step(); hero.position.z = 9.85; step();
  assert.equal(a.inspect().phase, 'cross');
  for (let i = 0; i < 30 * 10 && a.inspect().phase !== 'beyond'; i++) step();
  assert.equal(a.inspect().phase, 'beyond');
  assert.equal(asked, 1); assert.equal(blackAtAsk, 'black', 'asked at full black');
  step(30 * 6);
  const e = a.inspect();
  assert.equal(e.phase, 'beyond', 'no fade back into the room');
  assert.equal(a.active(), true, 'controls stay with the transition');
  assert.equal(e.clipped, false, 'Sîn is whole again for the next chapter');
  assert.equal(asked, 1);
  a.dispose();
  // without a next chapter the crossing ends in the room as before
  const b = Activation.create(T, anchors, { active: true, onCrossed: () => false });
  const ctx2 = { ...ctx };
  const step2 = (n = 1) => { for (let i = 0; i < n; i++) { b.update(1 / 30, ctx2, hero.position.x, hero.position.y, hero.position.z); b.frame(camera, () => {}); } };
  step2(30); hero.position.set(0, 1.58, 9.70); step2(); hero.position.z = 9.85; step2();
  for (let i = 0; i < 30 * 10 && b.inspect().phase !== 'done'; i++) step2();
  assert.equal(b.inspect().phase, 'done');
  b.dispose();
});

test('wiring: the chapter after Ganzir, its loader and «continue»', () => {
  const html = read('index.html'), pi = read('palaceInterior.js'), zone = read('r3-sealed-zone.js'), irk = read('irkalla-world.js'), u7 = read('irkalla-u7.js');
  const tags = [...html.matchAll(/data-src="([^"?]+)/g)].map(m => m[1]);
  const at = f => tags.indexOf(f);
  assert.ok(at('abzu-layout.js') >= 0 && at('abzu-layout.js') < at('abzu-world.js'));
  assert.ok(at('abzu-arrival.js') >= 0 && at('abzu-arrival.js') < at('abzu-world.js'), 'abzu-arrival.js loads before abzu-world.js');
  assert.ok(at('abzu-world.js') > at('irkalla-boat-runtime.js') && at('abzu-world.js') > at('irkalla-water.js') && at('abzu-world.js') > at('irkalla-world.js'));
  assert.match(html, /const abzuCheckpoint=/);
  assert.match(html, /resumeAt=abzuCheckpoint\(\)\?'abzu':ganzirCheckpoint\(\)\?'irkalla':null/);
  assert.match(html, /متابعة من مملكة الأبزو/);
  assert.match(html, /stage==='abzu'\?PalaceInterior\.resumeAbzu\(ctx\)/);
  assert.match(html, /boatStageNow=\(\)=>window\.PalaceInterior\?\.boatStage\?\.\(\)/);
  assert.match(u7, /onCrossed:\(\)=>options\.onTransitCrossed\?\.\(\)===true/);
  assert.match(irk, /onTransitCrossed\(\)/);
  assert.match(irk, /abzuCrossed: \(\) => abzuCrossed/);
  assert.match(pi, /r3Entry\.chapter === 'irkalla' && r3Stage\.abzuCrossed\?\.\(\)/);
  assert.match(pi, /function beginAbzu\(ctx\)/);
  assert.match(pi, /chapter === 'abzu' \? abzuMemory/);
  assert.match(zone, /if \(chapter === 'abzu'\) return mountAbzu/);
  // nothing in the game reaches the developer hub
  assert.ok(!/SinDevHub/.test(read('abzu-world.js')));
  assert.ok(!/SinDevHub/.test(read('abzu-arrival.js')));
});
