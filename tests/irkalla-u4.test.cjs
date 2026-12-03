// U4 — Kurnugi, the Land of No Return: the walled city's plan, its colliders, its ground, wiring (no browser).
//   node --test tests/irkalla-u4.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const I = require('../irkalla-world.js');
const U4 = require('../irkalla-u4.js');

const a = I.ANCHOR.U4;
const grid = I.createGrid();
I.fillRows(grid, 0, grid.nz);
U4.terrain(a, grid, I);
const floor = (x, z) => I.sampleGrid(grid, x, z);
const city = U4.plan(I, floor);
const WALLS = /curtain|tower|bastion|gate|portal|breach/;

// does a standing hero (radius r, 0.1–1.8 m over the ground) touch an oriented box?
function hits(b, x, z, y, r = 0.3) {
  if (b.y1 < y + 0.1 || b.y0 > y + 1.8) return false;
  const dx = x - b.cx, dz = z - b.cz, u = dx * b.c - dz * b.s, v = dx * b.s + dz * b.c;
  return Math.abs(u) < b.hx + r && Math.abs(v) < b.hz + r;
}

test('the plan is pure: the same city every time', () => {
  const again = U4.plan(I, floor);
  assert.equal(again.pieces.length, city.pieces.length);
  assert.deepEqual(again.pieces.map(p => [p.name, +p.u.toFixed(3), +p.v.toFixed(3)]), city.pieces.map(p => [p.name, +p.u.toFixed(3), +p.v.toFixed(3)]));
  assert.equal(again.boxes.length, city.boxes.length);
});

test('the enclosure: four bastions, the royal gate on the axis, the lamassu portal, breaches, the temple gate', () => {
  const named = n => city.pieces.filter(p => p.name === n);
  assert.equal(named('Royal_Fortress_Gate').length, 1);
  assert.ok(Math.abs(named('Royal_Fortress_Gate')[0].u) < 0.01, 'the royal gate stands on the axis');
  assert.equal(named('Twin_Lamassu_Portal').length, 2, 'toward the Seven Gates, over the landing');
  assert.equal(named('Processional_Temple_Gate').length, 1);
  assert.ok(named('Battered_Corner_Tower').length >= 6, 'corner bastions and the temple gate\'s two');
  assert.equal(city.crossings.length, 4, 'the four old roads cross the walls');
  // the front wall hides the city from the causeway (culling): its crest stands high, the royal gate opens on the axis
  assert.ok(city.front.crest > U4.cityFloor(a, 0, -145) + 9, 'front crest ' + city.front.crest.toFixed(1));
  assert.ok(city.front.open[0] < -2.5 && city.front.open[1] > 2.5, 'the gate opening');
  // every edge is closed by kit pieces except where a road leaves through a breach
  const pieces = city.pieces.filter(p => WALLS.test(p.tag));
  for (let k = 0; k < U4.RING.length; k++) {
    const P = U4.RING[k], Q = U4.RING[(k + 1) % U4.RING.length], L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    const du = (Q[0] - P[0]) / L, dv = (Q[1] - P[1]) / L;
    let open = 0;
    for (let s = 0; s <= L; s += 1) {
      const u = P[0] + du * s, v = P[1] + dv * s;
      const covered = pieces.some(p => {
        const c = Math.cos(p.yaw - U4.heading - Math.PI), sn = Math.sin(p.yaw - U4.heading - Math.PI);
        const x = (u - p.u) * c + (v - p.v) * sn, z = -(u - p.u) * sn + (v - p.v) * c;
        return Math.abs(x) <= p.size[0] / 2 + 0.6 && Math.abs(z) <= p.size[2] / 2 + 1.5;
      }) || (k === 2 && Math.abs(u) < 31);
      if (!covered) open++;
    }
    const breaches = city.crossings.filter(c => c.edge === k && !/U4-road|U5-a/.test(c.id));
    const allowed = breaches.reduce((t, c) => t + 2 * (c.half + 2.5) + 2, 0) + 2;
    assert.ok(open <= allowed, `edge ${k}: ${open} m open (breaches allow ${allowed.toFixed(0)} m)`);
  }
});

test('every road through the city stays walkable: no collider on its walked line', () => {
  const routes = I.PATHS.filter(p => p.id.startsWith('U4-') || p.id === 'U5-a');
  let checked = 0;
  for (const { id, pts } of routes) for (let k = 1; k < pts.length; k++) {
    const [x0, z0] = pts[k - 1], [x1, z1] = pts[k], n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5);
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      const [u, v] = U4.local(a, x, z);
      if (Math.abs(u) > 190 || v < -280 || v > 40) continue;
      const y = floor(x, z);
      for (const b of city.boxes) assert.ok(!hits(b, x, z, y), `${id} blocked at u ${u.toFixed(1)} v ${v.toFixed(1)} by ${b.tag}`);
      checked++;
    }
  }
  assert.ok(checked > 800, 'samples ' + checked);
});

test('the gates open: the royal gate\'s and the portal\'s passages are free under their lintels', () => {
  const gates = city.pieces.filter(q => q.name === 'Royal_Fortress_Gate' || q.name === 'Twin_Lamassu_Portal');
  assert.equal(gates.length, 3);
  for (const p of gates) for (const off of [-1.5, 0, 1.5]) {
    const turn = p.yaw - U4.heading - Math.PI, nu = Math.sin(turn), nv = -Math.cos(turn);
    const [x, z] = U4.point(a, p.u + nu * off * p.size[2] / 2, p.v + nv * off * p.size[2] / 2), y = floor(x, z);
    for (const b of city.boxes) assert.ok(!hits(b, x, z, y, 0.35), p.name + ' passage blocked by ' + b.tag);
  }
});

// is the point (u, v) inside a piece's footprint (grown by g)?
function under(p, u, v, g = 0) {
  const c = Math.cos(p.yaw - U4.heading - Math.PI), sn = Math.sin(p.yaw - U4.heading - Math.PI);
  const x = (u - p.u) * c + (v - p.v) * sn, z = -(u - p.u) * sn + (v - p.v) * c;
  return Math.abs(x) <= p.size[0] / 2 + g && Math.abs(z) <= p.size[2] / 2 + g;
}

test('the walled causeway: from the landing at mooring E to the royal gate, walled on both sides, open between', () => {
  const E = I.PLAN.landmarks.moorings.find(m => m.id === 'E'), [su, sv] = U4.local(a, ...E.shore);
  const walls = city.pieces.filter(p => p.tag === 'causeway' && !/Brazier/.test(p.name));
  assert.ok(!walls.some(p => /Rubble|Ruined|Pilaster/.test(p.name) || p.tilt), 'whole walls only: no heaps, ruins or leaning pieces');
  // both curtains run unbroken from the royal gate's face to the landing gate's bastions
  const gate = city.pieces.find(p => p.name === 'Royal_Fortress_Gate');
  const landing = city.pieces.find(p => p.name === 'Twin_Lamassu_Portal' && p.v < -200);
  const bastions = city.pieces.filter(p => p.name === 'Battered_Corner_Tower' && p.v < -200);
  assert.equal(bastions.length, 2);
  const L = Math.hypot(landing.u, landing.v + 150), tu = landing.u / L, tv = (landing.v + 150) / L;
  for (const sgn of [-1, 1]) {
    let open = 0, n = 0;
    for (let s = -3; s <= L; s += .5) {
      const u = tu * s + tv * sgn * 16, v = -150 + tv * s - tu * sgn * 16;
      if (![...walls, gate, ...bastions].some(p => under(p, u, v, .05))) open++;
      n++;
    }
    assert.equal(open, 0, `side ${sgn}: ${open * .5} m open`);
    assert.ok(walls.filter(p => Math.sign(p.u - 1.5) === sgn).length >= 6, 'walls on side ' + sgn);
  }
  // the floor is level across the walled way and climbs walkably from the shore to the gate
  let prev = null;
  for (let v = Math.ceil(sv) + 2; v <= -150; v += 1) {
    const [x, z] = U4.point(a, su + (0 - su) * (v - sv) / (-150 - sv), v), y = floor(x, z);
    if (prev !== null) assert.ok(Math.abs(y - prev) < 0.62, `causeway slope at v ${v}: ${(y - prev).toFixed(2)}`);
    prev = y;
  }
  for (const v of [-240, -200, -170]) {
    const [x0, z0] = U4.point(a, -6, v), [x1, z1] = U4.point(a, 8, v);
    assert.ok(Math.abs(floor(x0, z0) - floor(x1, z1)) < 0.5, 'level across at v ' + v);
  }
  // the scattering of the neighbouring districts keeps out of it
  for (const v of [-280, -240, -180]) assert.ok(U4.exclusion(a, ...U4.point(a, 2, v)), 'excluded at ' + v);
});

test('the fire bowls stand cold: their flames are not drawn', () => {
  const src = fs.readFileSync(path.join(ROOT, 'irkalla-u4.js'), 'utf8');
  assert.match(src, /every\(m => m\.name\.startsWith\('Fire_Emissive'\)\)\) return/);
  assert.ok(!/emissiveIntensity/.test(src));
});

test('the city floor: a walkable incline from the gate court to the temple stair', () => {
  let prev = null;
  for (let v = -140; v <= 5; v += 1) {
    const [x, z] = U4.point(a, 0, v), y = floor(x, z);
    if (prev !== null) assert.ok(Math.abs(y - prev) < 0.62 * 1 + 0.01, `axis slope at v ${v}: ${(y - prev).toFixed(2)}`);
    prev = y;
  }
  // inside the walls the terrain is the city's floor
  for (const [u, v] of [[0, -100], [-80, -60], [90, -100], [60, 0], [-100, -20]]) {
    const [x, z] = U4.point(a, u, v);
    assert.ok(Math.abs(floor(x, z) - U4.cityFloor(a, u, v)) < 0.35, `floor at ${u},${v}`);
  }
});

test('the ground plan: the paved way on the axis, the city ground inside the walls, nothing far outside', () => {
  const m = U4.groundMask(a, I, city), [U0, V0, W, D] = m.rect;
  const at = (u, v, ch) => m.data[(Math.floor((v - V0) / D * m.size) * m.size + Math.floor((u - U0) / W * m.size)) * 4 + ch];
  assert.equal(at(0, -70, 0), 255, 'the processional way');
  assert.equal(at(0, -60, 3), 255, 'the city ground');
  assert.ok(at(0, -128, 1) > 200, 'the gate court');
  assert.ok(at(0, -200, 1) > 100 && at(0, -200, 3) > 200, 'the causeway');
  assert.equal(at(170, 50, 3), 0, 'outside');
  assert.equal(city.ground.medallions.length, 3);
  assert.equal(city.ground.courts.length, 2);
});

test('budget: the city stays an instanced set of authored pieces', () => {
  assert.ok(city.pieces.length > 250 && city.pieces.length < 520, 'pieces ' + city.pieces.length);
  assert.ok(city.houses >= 15, 'foundations ' + city.houses);
  // the small props are culled by distance
  for (const p of city.pieces) if (/^(Dry_|Fallen_Masonry_Rubble|Boulder_|Column_Broken_Stump)/.test(p.name) && !WALLS.test(p.tag)) assert.ok(p.range < 400, p.name + ' has no range');
});

test('wiring: the game loads the city, its assets exist, the dev hub is never called', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /irkalla-u4\.js\?v=\d+/);
  // the city turns with the Kurnugi block: the world (its region transform) loads first
  assert.ok(html.indexOf('irkalla-world.js?') > 0 && html.indexOf('irkalla-world.js?') < html.indexOf('irkalla-u4.js?'), 'the world before the city');
  const src = fs.readFileSync(path.join(ROOT, 'irkalla-u4.js'), 'utf8');
  assert.ok(!/SinDevHub/.test(src));
  for (const m of src.matchAll(/'(assets\/[^']+\.(?:glb|JPG))'/g)) assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
  const terrain = fs.readFileSync(path.join(ROOT, 'irkalla-terrain.js'), 'utf8');
  assert.match(terrain, /irkU4Plan/);
  assert.match(terrain, /irkU4Atlas/);
});

test('the terrain\'s program fits a phone: at most 16 texture units with the standard material\'s three', () => {
  // an iPhone's GPU gives a fragment shader 16 texture units; past that the program does not link and the ground
  // is not drawn at all. The standard material adds envMap, dfgLUT and the sun's shadow map.
  const terrain = fs.readFileSync(path.join(ROOT, 'irkalla-terrain.js'), 'utf8');
  const samplers = [...terrain.matchAll(/uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w*sampler\w*\s+(\w+)/g)].map(m => m[1]);
  assert.ok(samplers.length + 3 <= 16, `${samplers.length} samplers + 3: ${samplers.join(', ')}`);
  // the city's two photographs are read from one stacked texture
  const src = fs.readFileSync(path.join(ROOT, 'irkalla-u4.js'), 'utf8');
  assert.match(src, /stackImages\(T, ground\.value, paving\.value\)/);
});
