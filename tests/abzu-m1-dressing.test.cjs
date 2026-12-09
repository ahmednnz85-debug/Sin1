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
    if (!it.relief) assert.ok(it.s >= p.size * .4 && it.s <= p.size * (it.rowLevel ? 2.86 : it.cliff ? 2.0 : /^M1_(Flower|VioletPot|PotWide)/.test(it.piece) ? 1.94 : 1.60), it.id + ' scale ' + it.s);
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
    if (it.ground || it.cliff || it.relief || it.vessel || bedOf(it)) continue;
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
    // the glazed panel keys into the dressed face by 5 cm; plinth and relief stay proud
    const back = (it.x - s.x) * Math.sin(s.yaw) + (it.z - s.z) * Math.cos(s.yaw);
    assert.ok(Math.abs(-back - (P.front * it.s + .05)) < .02, it.id + ' set into the face ' + back);
    // the plinth's front edge stands on the walk's paving (out to CIR.walk + 0.8: no slot between the walk and the block)
    const front = (1.17 - P.front) * it.s - .05 - .1;
    for (let l = -P.plinthHalf * it.s; l <= P.plinthHalf * it.s + 1e-6; l += P.plinthHalf * it.s / 6) {
      const x = s.x + Math.sin(s.yaw) * front + Math.cos(s.yaw) * l, z = s.z + Math.cos(s.yaw) * front - Math.sin(s.yaw) * l, [u, v] = R.UV(x, z), rho = Math.hypot(u, v - R.VC);
      assert.ok(rho > R.CIR.tiers + 2 && rho < R.CIR.walk + .8 - .03, it.id + ' paving under the plinth at ' + l.toFixed(1) + ': ρ ' + rho.toFixed(2));
    }
  }
  // the walk keeps a passage in front of the reliefs: the hero walks from one end to the other
  for (const it of rel) {
    const s = sockets.find(q => q.id === it.id), d = (P.front * it.s + .05) + M.PIECES.M1_Lamassu.box[1] * it.s;   // the collider's front
    const f = d - (P.front * it.s + .05) + .9, span = M.PIECES.M1_Lamassu.box[0] * it.s + 3;
    const pts = [-span, span].map(l => [s.x + Math.sin(s.yaw) * f + Math.cos(s.yaw) * l, s.z + Math.cos(s.yaw) * f - Math.sin(s.yaw) * l]);
    const mid = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    assert.equal(A.blocked(g, mid[0], mid[1], mid[0], mid[1], s.y), null, it.id + ' walk before it');
  }
});

test('the banners: every banner socket dressed, all facing the arrival (the gate), as in the reference', () => {
  const banners = items.filter(it => it.piece === 'M1_Banner' && !it.id.startsWith('A1-side-market-'));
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
    if (f === 'm1-flowers.glb') {
      assert.ok(json.extensionsRequired.includes('KHR_mesh_quantization'), 'quantized flower normals declared');
      assert.equal(json.nodes.filter(n => /^M1_Flower/.test(n.name)).length, 6);
      assert.ok(json.meshes.every(m => m.primitives.every(p => 'TANGENT' in p.attributes)), 'authored tangent space in every flower LOD');
      assert.ok(json.images.every(i => /image\/(jpeg|png)/.test(i.mimeType)), 'compatible image encoding');
    }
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
  const flowers = items.filter(i => i.id.startsWith("A1-crest-") && i.cliff);
  assert.ok(flowers.length > 0 && flowers.length <= 80);
  for (const it of flowers) {
    const back = .34;
    assert.ok(R.LINE.some(q => { const p = R.cliffCrestPoint(q, back); return Math.hypot(it.x - p[0], it.y - (p[1] - .08), it.z - p[2]) < .004; }), it.id);
  }
  for (const f of R.PLAN.falls.filter(f => f.id === 'A1 cliff fall')) {
    assert.ok(f.path.length > 3 && f.path[0][1] > f.path[2][1]);
    assert.ok(R.LINE.some(q => { const p = R.cliffCrestPoint(q); return f.path.slice(0, 5).some(w => Math.hypot(w[0] - p[0], w[1] - p[1] - .055, w[2] - p[2]) < .004); }));
  }
});


test('M1 terrace dressing keeps the promenade open and only uses approved pieces', async () => {
  const terraces = items.filter(it => /^A1-side-retreat-[LR][01]$/.test(it.id));
  assert.equal(terraces.length, 4);
  for (const piece of ['M1_Kiosk', 'M1_Pergola']) assert.equal(terraces.filter(it => it.piece === piece).length, 2);
  assert.ok(!items.some(it => /boat/i.test(it.piece)), 'no prop boat');
  const flowers = items.filter(it => /-trail$/.test(it.id));
  assert.ok(flowers.length > 4 && flowers.length <= 18);
  for (const flower of flowers) {
    assert.ok(flower.pitch > Math.PI / 2, flower.id);
    assert.ok(Math.abs(flower.y - bedOf(flower).soil) < .06, flower.id);
  }
  // Only dressing colliders here; the existing architecture's independent
  // regression suite verifies all dock, gate, ring and stair connections.
  const boxed = colliders.filter(c => c.y0 >= R.LV.circle - .05 && c.y0 < R.LV.circle + .05);
  for (const side of [-1, 1]) for (let angle = -51; angle <= 30; angle += .25) {
    const a = angle * Math.PI / 180, [x, z] = R.W(side * 46.3 * Math.cos(a), R.VC + 46.3 * Math.sin(a));
    assert.ok(!boxed.some(c => {
      const dx = x - c.cx, dz = z - c.cz, radius = .38;
      return Math.abs(dx * c.c - dz * c.s) < c.hx + radius && Math.abs(dx * c.s + dz * c.c) < c.hz + radius;
    }), 'unblocked continuous promenade at ' + side + ' / ' + angle);
  }
});

test('authored multi-level flower ribbons hug the actual cliff faces', () => {
  if (!R.cliffFacePoint) return;
  const flowers = items.filter(it => it.id.startsWith('A1-cascade-'));
  const groups = Object.groupBy(flowers, it => it.row);
  assert.equal(Object.keys(groups).length, 10);
  for (const row of Object.values(groups)) {
    assert.equal(row.filter(p => p.rowLevel === 'upper').length, 7);
    assert.equal(row.filter(p => p.rowLevel === 'trailing').length, 5);
    assert.ok(row.filter(p => p.rowLevel === 'trailing').every(p => p.stretch > 1.2 && p.s > 2.3 && p.pitch >= 2.22));
    const tops = row.filter(p => p.rowLevel === 'upper');
    assert.ok(Math.max(...tops.map(p => p.y)) - Math.min(...tops.map(p => p.y)) < 1.9);
    if (tops[0].row !== 'gate-right') assert.equal(row.filter(p => p.rowLevel === 'tail').length, 3);
    assert.ok(row.filter(p => p.rowLevel === 'tail').every(p => tops.some(top => top.id.split('-').at(-1) === p.id.split('-').at(-1) && p.y < top.y - 1.55)));
  }
  for (const it of flowers) {
    assert.ok(it.cliff && it.pitch >= 1);
    assert.ok(R.LINE.some(q => {
      const p = R.cliffFacePoint(q, it.y);
      return p && Math.hypot(it.x - p[0] - q.nx * .1, it.z - p[2] - q.nz * .1) < .005;
    }), it.id);
  }
});

test('one failed or missing flower pack does not remove the rest of M1 dressing', async () => {
  const loaded = [], dec = { ready: Promise.resolve() };
  const FakeLoader = class {
    setMeshoptDecoder(d) { assert.equal(d, dec); }
    async loadAsync(url) {
      loaded.push(url);
      if (url.endsWith('m1-flowers.glb')) throw new Error('test flower load failure');
      const node = (name, file) => ({ name, updateMatrixWorld() {}, traverse(fn) { fn({ isMesh: true, geometry: { name }, material: { file } }); } });
      const file = M.FILES.findIndex(f => url.endsWith(f));
      return { scene: { children: Object.entries(M.PIECES).filter(([, p]) => p.file === file).flatMap(([name]) => [node(name, file), node(name + '_LOD1', file)]) } };
    }
  };
  const lib = await M.load({ GLTFLoader: FakeLoader }, p => './' + p, async () => dec);
  assert.equal(loaded.length, M.FILES.length);
  assert.equal(lib.get('M1_Kiosk').length, 2);
  assert.equal(lib.has('M1_FlowerBed'), false);
  assert.ok(lib.warnings.some(w => w.includes('test flower load failure')));
});

test('brazier and pot scan cuts remove only the baked flame and photo floor', () => {
  const geom = pts => ({
    attributes: { position: { getX: i => pts[i][0], getY: i => pts[i][1], getZ: i => pts[i][2] } },
    index: { count: pts.length, getX: i => i },
    setIndex(kept) { this.kept = kept; }
  });
  const brazier = geom([[.02, 1.16, 0], [.1, 1.45, .01], [0, 1.71, .05],
    [.42, 1.18, 0], [.31, 1.18, .17], [.34, 1.2, .21]]);
  assert.equal(M.trimScan('M1_Brazier', brazier), 1);
  assert.deepEqual(brazier.kept, [3, 4, 5]);
  const pot = geom([[.67, .015, -.5], [.17, .015, .88], [.05, .015, .5],
    [.14, .016, 0], [.12, .022, .17], [0, .06, .21]]);
  assert.equal(M.trimScan('M1_VioletPot', pot), 1);
  assert.deepEqual(pot.kept, [3, 4, 5]);
  assert.equal(M.trimScan('M1_Kiosk', pot), 0);
});

test('the flank trees find terrain-rooted seats on the actual Abzu grid', async () => {
  const g = await grid();
  const surface = (x, z) => A.surfaceAt(g, x, z, 200).y;
  const terrainTrees = items.filter(it => it.ground);
  assert.ok(terrainTrees.length >= 8);
  for (const it of terrainTrees) {
    const seat = M.seatTerrainTree(it, surface);
    assert.ok(seat, it.id + ' has a valid mountain bench');
    assert.ok(Math.hypot(seat.x - it.x, seat.z - it.z) < 9, it.id + ' stays in its authored shoulder');
    assert.ok(seat.y < surface(seat.x, seat.z) - .2, it.id + ' trunk planted below soil');
  }
  assert.equal(M.seatTerrainTree(terrainTrees[0], () => NaN), null);
});


test('Pachira uses all four authored variants inside wet-edge and harbour beds', () => {
  const plants = items.filter(it => it.piece.startsWith('M1_Pachira_'));
  assert.equal(plants.length, 8);
  assert.equal(new Set(plants.map(it => it.piece)).size, 4);
  for (const it of plants) {
    const bed = bedOf(it);
    assert.ok(bed && /A1-(side-planter|ring-planter|harbour-ancient)/.test(bed.id), it.id);
    assert.ok(Math.hypot(it.x-bed.x,it.z-bed.z) < bed.inner, it.id+' roots in bed');
    assert.ok(it.y >= bed.soil-.08 && it.y < bed.soil+.52, it.id+' soil level');
    assert.equal(M.PIECES[it.piece].box, null, it.id+' does not narrow the route');
  }
  const file = fs.readFileSync(path.join(ROOT, M.DIR, 'm1-pachira.glb'));
  const gltf = JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12)));
  assert.equal(gltf.nodes.length,8);
  assert.ok(gltf.meshes.every(m=>m.primitives.every(p=>'TANGENT' in p.attributes)));
  assert.ok(file.length < 1200*1024);
});


test('both harbour tree models sink visible root tips inside the untouched curb without altering the canopy', () => {
  for (const bed of sockets.filter(b => b.id.startsWith('A1-harbour-ancient-'))) {
    const it = items.find(p => p.id === bed.id + '-tree');
    const originalTip = bed.tree.endsWith('1') ? [-.4, .90, -6.35] : [-.25, .26, -6.08];
    const tip = M.harbourRootVertex(bed.tree, ...originalTip);
    assert.ok(Math.hypot(tip[0], tip[2]) < bed.inner - .15);
    assert.ok(it.y + tip[1] < bed.soil + M.moundAt(bed, tip[0], tip[2]), 'tip actually intersects soil');
    assert.ok(it.y + tip[1] >= bed.y, 'buried root stays above the stone basin floor');
    assert.deepEqual(M.harbourRootVertex(bed.tree, 1.31, 2.81, 4.55), [1.31, 2.81, 4.55]);
    assert.equal(M.moundAt(bed, bed.inner, 0), 0, 'no mound rises over the curb');
  }
});

test('full planted vessels flank the stairs and market without taking the ceremonial route', () => {
  const blooms = items.filter(it => it.vessel);
  assert.ok(blooms.length >= 112);
  assert.equal(items.filter(it => /-island-.*(?:-pot|-1)$/.test(it.id) && !it.vessel).length, 24);
  for (const pot of items.filter(it => it.id.includes('-circle-island-') && !it.vessel)) {
    const [u,v] = R.UV(pot.x, pot.z);
    assert.ok(Math.hypot(u,v-R.VC) > 20.65, 'keep the central mosaic unobstructed');
  }
  for (const it of blooms) {
    const pot = items.find(v => v.id === it.vessel);
    assert.ok(pot && pot.piece === 'M1_PotWide');
    assert.ok(Math.hypot(pot.x-it.x, pot.z-it.z) < .20 * pot.s, it.id);
    assert.ok(it.y > pot.y + .40 * pot.s && it.y < pot.y + .49 * pot.s, it.id + ' roots inside vessel');
    if (/^A1-stair-garden-.*circle-/.test(it.id)) {
      const [u, v] = R.UV(pot.x, pot.z);
      assert.ok(Math.abs(u) > 8.1 && Math.abs(v - R.VC) > 15, pot.id + ' outside the centre route');
    }
  }
  const market = items.filter(it => /^A1-side-market-.*-banner$/.test(it.id));
  assert.equal(market.length, 4);
  assert.ok(market.every(it => it.piece === 'M1_Banner' && it.s > 1.7));
});

test('near and far pack contain closed original pot, crate and cargo shells (Meshopt decode)', async () => {
  const decoder = require('../vendor/meshopt_decoder.js');
  await decoder.ready;
  const bin = fs.readFileSync(path.join(ROOT, M.DIR, 'm1-props.glb'));
  const len = bin.readUInt32LE(12);
  const gltf = JSON.parse(bin.subarray(20, 20 + len));
  const data = bin.subarray(28 + len);
  const cache = new Map();
  function accessor(id) {
    const a = gltf.accessors[id], v = gltf.bufferViews[a.bufferView];
    const ext = v.extensions?.EXT_meshopt_compression;
    assert.ok(ext, 'vertex/index buffer remains Meshopt-compressed');
    let decoded = cache.get(a.bufferView);
    if (!decoded) {
      const bytes = new Uint8Array(v.byteLength);
      const offset = ext.byteOffset || 0;
      decoder.decodeGltfBuffer(bytes, ext.count, ext.byteStride, data.subarray(offset, offset + ext.byteLength), ext.mode, ext.filter);
      decoded = new DataView(bytes.buffer);
      cache.set(a.bufferView, decoded);
    }
    return [a, decoded, ext.byteStride];
  }
  const categories = ['PotTall', 'PotLow', 'PotSmall', 'PotWide', 'Crates', 'Cargo'];
  for (const label of categories) for (const suffix of ['', '_LOD1']) {
    const name = 'M1_' + label + suffix, node = gltf.nodes.find(n => n.name === name);
    assert.ok(node, name);
    const [prim] = gltf.meshes[node.mesh].primitives;
    const [p, pd, ps] = accessor(prim.attributes.POSITION);
    const [i, id, is] = accessor(prim.indices);
    assert.equal(p.componentType, 5126, name + ' positions');
    const welded = new Map();
    const vertex = Array.from({ length: p.count }, (_, k) => {
      const off = (p.byteOffset || 0) + k * ps;
      const key = [0, 4, 8].map(b => Math.round(pd.getFloat32(off + b, true) * 1e5)).join(',');
      if (!welded.has(key)) welded.set(key, welded.size);
      return welded.get(key);
    });
    const index = k => {
      const at = k * is + (i.byteOffset || 0);
      return vertex[i.componentType === 5125 ? id.getUint32(at,true) : id.getUint16(at,true)];
    };
    const edges = new Map();
    for (let t = 0; t < i.count; t += 3) {
      const tri = [index(t), index(t + 1), index(t + 2)];
      if (new Set(tri).size !== 3) continue;
      for (let k = 0; k < 3; k++) {
        const a = tri[k], b = tri[(k + 1) % 3], key = a < b ? a + ',' + b : b + ',' + a;
        const next = edges.get(key) || [0, 0];
        next[0]++;
        next[1] += a < b ? 1 : -1;
        edges.set(key, next);
      }
    }
    const holes = [...edges.values()].filter(e => e[0] === 1);
    assert.ok(edges.size > 100, name + ' contains the scan, not a dummy or planar cap');
    assert.equal(holes.length, 0, name + ' has an open asset boundary');
    assert.ok(i.count / 3 < (suffix ? 900 : 4500), name + ' remains within intended mobile LOD budget');
  }
  assert.ok(!gltf.nodes.some(n => /boat|ship/i.test(n.name)), 'the original game boat remains the only boat');
});
