'use strict';
// Abzu, phase 01 (architectural blockout): the world frame, the seven areas, walkable routes, the boat's water,
// the gate at the arrival, the crossing hook and the chapter wiring (abzu-world.js).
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

test('the frame: 600 × 800 m, north is −Z, the seven areas where the plan puts them', () => {
  assert.equal(A.WORLD.maxX - A.WORLD.minX, 600);
  assert.equal(A.WORLD.maxZ - A.WORLD.minZ, 800);
  const want = { A1: [0, 230, 60, 70], A2: [0, 0, 260, 340], A3: [-195, 100, 120, 150], A4: [0, -10, 70, 80],
    A5: [200, -100, 140, 160], A6: [-195, -115, 120, 180], A7: [0, -255, 120, 140] };
  for (const [k, [x, z, w, d]] of Object.entries(want)) assert.deepEqual([...A.AREA[k].c, ...A.AREA[k].size], [x, z, w, d], k);
  // A7 (the temple) lies north of the lake, A1 (the arrival) south: −Z is north
  assert.ok(A.AREA.A7.c[1] < A.AREA.A2.c[1] && A.AREA.A1.c[1] > A.AREA.A2.c[1]);
  // every spawn lies in its own area
  for (const [k, s] of Object.entries(A.PLAN.spawns)) {
    const { c: [cx, cz], size: [w, d] } = A.AREA[k];
    assert.ok(Math.abs(s[0] - cx) <= w / 2 && Math.abs(s[2] - cz) <= d / 2, k + ' spawn inside its area');
  }
});

test('the border: mountains 40–85 m high and 25–50 m wide around the whole kingdom', () => {
  for (let t = 0; t <= 1; t += .05) {
    const edges = [[A.WORLD.minX + 1, -380 + 760 * t], [A.WORLD.maxX - 1, -380 + 760 * t], [-280 + 560 * t, A.WORLD.minZ + 1], [-280 + 560 * t, A.WORLD.maxZ - 1]];
    for (const [x, z] of edges) {
      const h = A.naturalAt(x, z, 90);
      assert.ok(h >= 40 && h <= 95, 'crest ' + h.toFixed(1) + ' at ' + x.toFixed(0) + ',' + z.toFixed(0));
    }
  }
  // 55 m in from the border the land is back to the valley
  assert.ok(A.naturalAt(-300 + 55, 0, 90) < 25 && A.naturalAt(300 - 55, 150, 90) < 25);
});

test('spawns and landings stand on free floor; the arrival faces the lake with the gate behind', async () => {
  const g = await grid();
  for (const [k, s] of [...Object.entries(A.PLAN.spawns), ...Object.entries(A.PLAN.landings)]) {
    const y = A.surfaceAt(g, s[0], s[2], s[1] + .3).y;
    assert.ok(Math.abs(y - s[1]) < .3, k + ' floor ' + y.toFixed(2));
    assert.equal(A.blocked(g, s[0] + .3, s[2], s[0], s[2], y), null, k + ' free');
    assert.ok(y > A.WADE, k + ' dry');
  }
  const [x, , z, yaw] = A.PLAN.spawns.A1, gateZ = A.GATE_FRAME[2] + 10.58;
  assert.equal(x, A.GATE_FRAME[0]);
  assert.ok(gateZ - z > 3 && gateZ - z < 6.5, 'the ring stands a few metres behind Sîn');
  assert.ok(Math.abs(Math.cos(yaw) + 1) < 1e-9, 'he looks north, over the plaza to the lake and the arrival deck');
  // the arrival deck M1 is straight ahead, down the stair, nothing in between
  assert.equal(walk(g, [[0, 244, 4.4], [0, 226], [0, 212], [0, 190], [0, 166]]).blocked, null);
});

test('six moorings: decks over deep water, berths and manoeuvring water clear on both sides', async () => {
  const g = await grid();
  assert.deepEqual(A.PLAN.moorings.map(m => m.id), ['M1', 'M2', 'M3', 'M4', 'M5', 'M6']);
  for (const m of A.PLAN.moorings) {
    for (const side of [-1, 1]) { const b = A.berthPosition(m, side, 0); assert.ok(A.boatClear(g, b.x, b.z, m.yaw), m.id + ' berth ' + side); }
    const [tx, tz] = m.tip, out = [Math.sin(m.yaw), Math.cos(m.yaw)];
    for (let a = 0; a < 16; a++) {
      const x = tx + out[0] * 14 + Math.cos(a / 16 * 6.283) * 10, z = tz + out[1] * 14 + Math.sin(a / 16 * 6.283) * 10;
      assert.ok(A.boatClear(g, x, z, a / 16 * 6.283), m.id + ' turning circle ' + a);
    }
    assert.ok(A.sampleGrid(g, tx, tz) < -2, m.id + ' deep water at the tip');
  }
  // the canals of the sunken city are closed to the boat by their sill at the lake
  assert.equal(A.boatClear(g, 119, -106, Math.PI / 2), false);
});

test('routes on foot: paths, stairs, bridges, interiors and the temple halls', async () => {
  const g = await grid(), P = A.PLAN;
  for (const p of P.paths) {
    const r = walk(g, p.pts.map(q => [q[0], q[1], q[2]]));
    assert.equal(r.blocked, null, 'path ' + p.pts[0] + ' → ' + JSON.stringify(r));
  }
  const routes = {
    'A4 stair and shrine': [[28, -10, 1], [16, -10], [0, -10], [0, -22], [0, -30]],
    'A5 bridges and B4': [[195, -60, 2.1], [215, -70], [232, -70], [250, -70]],
    'A5 north bridge': [[195, -50, 2.1], [195, -90], [181, -96], [181, -116], [195, -125]],
    'A5 B2 roof': [[204.6, -127, 2.1], [204.6, -144], [200, -144.6], [195, -140]],
    'A5 B8': [[237, -158, 2.1], [237, -172]],
    'A6 cave': [[-139, -115, 1], [-150, -106], [-170, -95], [-200, -95], [-212, -95]],
    'A6 lookout': [[-170, -180, 20], [-170, -198]],
    'A7 entrance → main hall → puzzle room': [[0, -184, 1], [0, -230], [0, -262], [0, -290], [0, -313], [0, -332], [0, -345]],
    'A7 west passage and corridors': [[0, -288, 15], [-12, -292], [-20.5, -292], [-20.5, -331], [0, -331]]
  };
  for (const [name, pts] of Object.entries(routes)) assert.equal(walk(g, pts).blocked, null, name);
  // the wade into the sunken court, never into deep water
  assert.equal(walk(g, [[152, -80, 2.1], [152, -86]]).blocked, null);
  assert.equal(walk(g, [[160, -112, 2.1], [160, -125]]).blocked, 'water');
  // the sealed wall closes the guardian arena (a later phase opens it)
  assert.equal(walk(g, [[0, -350, 15], [0, -357]]).blocked, 'solid');
});

test('no seam where a flight meets its landing; the temple doors are open under their lintels', async () => {
  const g = await grid();
  // the B2 roof flight ends at z −143, its landing begins there
  assert.ok(Math.abs(A.surfaceAt(g, 204.6, -143, 9.72).y - 10) < .3);
  // the temple entrance: open at Sîn's height, a lintel above the door
  const lintel = A.PLAN.colliders.find(c => c.tag === 'lintel' && Math.abs(c.cx) < .1 && Math.abs(c.cz + 284.5) < 1);
  assert.ok(lintel && lintel.y0 > 26 && lintel.y0 < 28);
  assert.equal(A.blocked(g, 0, -284, 0, -282, 15), null);
});

test('the save and the area registry', () => {
  assert.equal(A.SAVE, 'sin:abzu-world:v1');
  const src = read('abzu-world.js');
  assert.match(src, /SinAreas\.chapter\(\{ stage: 'abzu'/);
  for (const id of ['A1_ArrivalGate', 'A2_SacredLake', 'A3_PalmBeach', 'A4_SacredIsland', 'A5_SunkenCity', 'A6_WaterfallValley', 'A7_TempleOfEnki'])
    assert.ok(src.includes("'" + id + "'"), id);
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
});
