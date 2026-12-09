'use strict';
// ABZU · M1, the arrival dock's dressing (abzu-m1-dressing.js over abzu-arrival.js): the plan's items stand on free
// floor (the stage's own surfaceAt and blocked, without the dressing's colliders), inside their beds, the reliefs in
// the cliff's faces, the banners facing the arrival; the packs hold every piece; the uploads stay out of the bundle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const R = require('../abzu-arrival.js'), M = require('../abzu-m1-dressing.js');
const { items, colliders } = M.plan(R);
const sockets = R.PLAN.sockets;
// the stage without the dressing's colliders (abzu-world.js reads the dressing it finds on the global): what the
// items stand on and in. tests/abzu-world.test.cjs walks the stage with them.
globalThis.SinAbzuM1Dressing = { plan: () => ({ items: [], colliders: [] }) };
const A = require('../abzu-world.js');
let gridPromise = null;
const grid = () => gridPromise || (gridPromise = A.buildGrid(() => Promise.resolve()));
const local = (it, f, l) => [it.x + Math.sin(it.yaw) * f + Math.cos(it.yaw) * l, it.z + Math.cos(it.yaw) * f - Math.sin(it.yaw) * l];
const bedOf = it => sockets.find(s => (s.kind === 'planter' || s.kind === 'treebed') && it.id.startsWith(s.id + '-'));

test('the plan: unique ids, known pieces, a collider for every boxed piece, sizes applied', () => {
  assert.ok(items.length > 150, 'items ' + items.length);
  assert.equal(new Set(items.map(i => i.id)).size, items.length, 'unique ids');
  for (const it of items) {
    const p = M.PIECES[it.piece];
    assert.ok(p, it.id + ' piece');
    assert.ok([it.x, it.y, it.z, it.yaw, it.s].every(Number.isFinite), it.id + ' finite');
    if (!it.relief) assert.ok(it.s >= p.size * .4 && it.s <= p.size * 1.6, it.id + ' scale ' + it.s);
  }
  const boxed = items.filter(it => M.PIECES[it.piece].box && !it.ground);
  assert.equal(colliders.length, boxed.length);
  for (const c of colliders) assert.ok(c.hx > 0 && c.hz > 0 && c.y1 > c.y0 && /^M1 /.test(c.tag), JSON.stringify(c));
  // the dressing's colliders join the stage's
  assert.ok(/colliders\.push\(\.\.\.AP\.colliders, \.\.\.DRESS\.colliders\)/.test(read('abzu-world.js')));
});

test('every item on free floor: its footprint level, walkable, clear of the architecture', async () => {
  const g = await grid(), bad = [];
  for (const it of items) {
    if (it.ground || it.cliff || it.relief || bedOf(it) || /pergola-flower/.test(it.id)) continue;
    const sock = sockets.find(s => s.id === it.id);
    if (it.piece === 'M1_Brazier' && sock && !sock.plinth) continue;            // on a pylon's top
    const p = M.PIECES[it.piece], [hx, hz] = p.box ? [p.box[0] * it.s * .85, p.box[1] * it.s * .85] : [.25, .25];
    for (const [f, l] of [[0, 0], [hz, hx], [hz, -hx], [-hz, hx], [-hz, -hx], [hz, 0], [-hz, 0], [0, hx], [0, -hx]]) {
      const [x, z] = local(it, f, l), y = A.surfaceAt(g, x, z, it.y + .3).y, why = A.blocked(g, x, z, x, z, it.y, 0);
      if (Math.abs(y - it.y) > .06 || why) { bad.push(it.id + ' at ' + f.toFixed(1) + ',' + l.toFixed(1) + ': floor ' + y.toFixed(2) + ' ' + why); break; }
    }
  }
  assert.deepEqual(bad, []);
});

test('the beds: flowers and trees inside them, the trunks sunk into the mounds, the soil level with the curb', () => {
  for (const it of items) {
    const b = bedOf(it);
    if (!b) continue;
    const dx = it.x - b.x, dz = it.z - b.z, c = Math.cos(b.yaw), s = Math.sin(b.yaw), lx = c * dx - s * dz, lz = s * dx + c * dz;
    if (b.round) assert.ok(Math.hypot(lx, lz) <= b.inner - .3, it.id + ' in its bed');
    else assert.ok(Math.max(Math.abs(lx), Math.abs(lz)) <= b.inner - .1, it.id + ' in its bed');
    const ground = b.soil + M.moundAt(b, lx, lz);
    if (/-tree$/.test(it.id)) {
      assert.equal(it.piece, b.tree);
      assert.ok(it.y < ground - .25 && it.y > ground - 1, it.id + ' sunk ' + (ground - it.y).toFixed(2));
    } else assert.ok(Math.abs(it.y - ground) < .06, it.id + ' on the soil');
  }
  // the ancient trees' beds hold their roots (a spread of about 6 m)
  for (const b of sockets.filter(s => s.kind === 'treebed' && /Ancient/.test(s.tree))) assert.ok(b.round && b.inner >= 5.6, b.id);
  assert.equal(M.moundAt({ kind: 'planter', inner: 1 }, 0, 0), 0);
});

test('the Lamassu reliefs: in the cliff faces, scaled to them, their plinth on the walk, the pair mirrored', async () => {
  const g = await grid(), rel = items.filter(it => it.relief), P = M.PIECES.M1_Lamassu.relief;
  assert.equal(rel.length, 2);
  assert.ok(!items.some(it => it.piece === 'M1_Lamassu' && !it.relief), 'no Lamassu left at the gate');
  assert.deepEqual(rel.map(it => it.mirror).sort(), [false, true]);
  for (const it of rel) {
    const s = sockets.find(q => q.id === it.id), r = R.PLAN.reliefs.find(q => q.id === it.id);
    assert.ok(Math.abs(it.s * P.w - s.width) < 1e-3 && Math.abs(it.s * P.h - s.height) < .05, it.id + ' scaled to the face');
    assert.ok(Math.abs(it.s * P.plinth - r.plinth) < .05, it.id + ' plinth = the frame pilasters\' foot');
    assert.ok(Math.abs(it.yaw - s.yaw) < 1e-6 && it.y === s.y && s.y === R.LV.tier, it.id + ' faces the bowl, on the walk');
    // the frame proud of the dressed face by 0.1 m: the origin behind it by front × s − 0.1
    const back = (it.x - s.x) * Math.sin(s.yaw) + (it.z - s.z) * Math.cos(s.yaw);
    assert.ok(Math.abs(-back - (P.front * it.s - .1)) < .02, it.id + ' set into the face ' + back);
    // the plinth's front edge stands on the walk's paving (out to CIR.walk + 0.8: no slot between the walk and the block)
    const front = (1.17 - P.front) * it.s - .1 - .1;
    for (let l = -P.plinthHalf * it.s; l <= P.plinthHalf * it.s + 1e-6; l += P.plinthHalf * it.s / 6) {
      const x = s.x + Math.sin(s.yaw) * front + Math.cos(s.yaw) * l, z = s.z + Math.cos(s.yaw) * front - Math.sin(s.yaw) * l, [u, v] = R.UV(x, z), rho = Math.hypot(u, v - R.VC);
      assert.ok(rho > R.CIR.tiers + 2 && rho < R.CIR.walk + .8 - .03, it.id + ' paving under the plinth at ' + l.toFixed(1) + ': ρ ' + rho.toFixed(2));
    }
  }
  // the walk keeps a passage in front of the reliefs: the hero walks from one end to the other
  for (const it of rel) {
    const s = sockets.find(q => q.id === it.id), d = (P.front * it.s - .1) + M.PIECES.M1_Lamassu.box[1] * it.s;   // the collider's front
    const f = d - (P.front * it.s - .1) + .9, span = M.PIECES.M1_Lamassu.box[0] * it.s + 3;
    const pts = [-span, span].map(l => [s.x + Math.sin(s.yaw) * f + Math.cos(s.yaw) * l, s.z + Math.cos(s.yaw) * f - Math.sin(s.yaw) * l]);
    const mid = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    assert.equal(A.blocked(g, mid[0], mid[1], mid[0], mid[1], s.y), null, it.id + ' walk before it');
  }
});

test('the banners: every banner socket dressed, all facing the arrival (the gate), as in the reference', () => {
  const banners = items.filter(it => it.piece === 'M1_Banner');
  const socks = sockets.filter(s => s.kind === 'banner');
  assert.ok(socks.length >= 10);
  assert.deepEqual(banners.map(b => b.id).sort(), socks.map(s => s.id).sort());
  for (const b of banners) {
    const s = socks.find(q => q.id === b.id);
    assert.ok(Math.abs(Math.atan2(Math.sin(b.yaw - R.YAW(s.face)), Math.cos(b.yaw - R.YAW(s.face)))) < 1e-4, b.id);
    assert.equal(s.face, Math.PI, b.id + ' faces the gate');
  }
});

test('the packs hold every piece with its far level; the uploads stay out of the bundle; wiring', () => {
  const names = new Set();
  for (const f of M.FILES) {
    const b = fs.readFileSync(path.join(ROOT, M.DIR, f));
    assert.equal(b.readUInt32LE(0), 0x46546c67, f + ' glb');
    const json = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString('utf8'));
    assert.ok((json.extensionsUsed || []).includes('EXT_meshopt_compression'), f + ' meshopt');
    for (const n of json.nodes || []) if (n.name) names.add(n.name);
    assert.ok(b.length < 12 * 1024 * 1024, f + ' ' + b.length);
  }
  for (const piece of new Set(items.map(i => i.piece))) assert.ok(names.has(piece) && names.has(piece + '_LOD1'), piece + ' and its far level');
  const excl = read('.github/pages/exclude.txt');
  for (const f of ['اثاث مرسى الوصول z.glb', 'flowers_under4mb.glb', 'سندانه بنفسجية.glb']) assert.ok(excl.includes(f), 'upload excluded: ' + f);
  const tags = [...read('index.html').matchAll(/data-src="([^"?]+)/g)].map(m => m[1]), at = f => tags.indexOf(f);
  assert.ok(at('abzu-arrival.js') >= 0 && at('abzu-arrival.js') < at('abzu-m1-dressing.js') && at('abzu-m1-dressing.js') < at('abzu-world.js'));
  const src = read('abzu-m1-dressing.js');
  assert.ok(!/SinDevHub/.test(src) && !/['"`]\/(Sin1\/|assets)/.test(src));
});


test('cliff crest flowers are anchored to the same lip as the falling water', () => {
  const flowers = items.filter(i => i.cliff);
  assert.ok(flowers.length > 0 && flowers.length <= 80);
  for (const it of flowers) {
    const back = it.piece === 'M1_FlowerTall' ? .7 : 1.45;
    assert.ok(R.LINE.some(q => { const p = R.cliffCrestPoint(q, back); return Math.hypot(it.x - p[0], it.y - (p[1] - .08), it.z - p[2]) < .004; }), it.id);
  }
  for (const f of R.PLAN.falls.filter(f => f.id === 'A1 cliff fall')) {
    assert.ok(f.path.length > 3 && f.path[0][1] > f.path[2][1]);
    assert.ok(R.LINE.some(q => { const p = R.cliffCrestPoint(q); return Math.hypot(f.path[2][0] - p[0], f.path[2][1] - p[1] - .055, f.path[2][2] - p[2]) < .004; }));
  }
});
