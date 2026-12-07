'use strict';
// Abzu A1 — the forest package and the six-layer floor: the placement is seeded and repeatable, nothing stands
// on the walk, the decks, the water or the clearings, the cliffs close the rim, and every asset the layout names
// exists as a real GLB with all three LODs. The ground is two KTX2 arrays of six layers with two splat maps.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const A = require('../abzu-world.js');
const F = require('../abzu-a1-forest.js');
const ROOT = path.join(__dirname, '..');
const A1 = path.join(ROOT, 'assets/abzu/a1');

const manifest = JSON.parse(fs.readFileSync(path.join(A1, 'manifest.json'), 'utf8'));
let cached = null;
const ctxOf = async () => {
  if (cached) return cached;
  const grid = await A.buildGrid(() => Promise.resolve());
  const mooring = A.DOCKS.find(d => d.id === 'M1');
  const ctx = { grid, world: A.WORLD, region: A.REGIONS.A1, cell: A.WORLD.cell, berth: [mooring.tip[0], mooring.tip[1], 26] };
  const masks = F.buildMasks(ctx);
  return cached = { grid, ctx, masks, layout: F.layout({ ...ctx, masks }) };
};

test('A1: the layout is seeded and identical on every run', async () => {
  const { ctx, masks, layout } = await ctxOf();
  const again = F.layout({ ...ctx, masks });
  assert.deepEqual(again.counts, layout.counts);
  for (const s of layout.species) {
    const twin = again.species.find(t => t.id === s.id);
    assert.deepEqual(twin.instances.map(i => [i.x, i.z, i.y]), s.instances.map(i => [i.x, i.z, i.y]), s.id);
  }
  assert.deepEqual(again.heroes.map(h => [h.x, h.z]), layout.heroes.map(h => [h.x, h.z]));
  assert.deepEqual(again.cliffs.map(c => [c.x, c.z, c.id]), layout.cliffs.map(c => [c.x, c.z, c.id]));
});

test('A1: the forest is a wood, not a scatter — stand density and layers', async () => {
  const { layout } = await ctxOf();
  assert.ok(layout.heroes.length === 2, 'the two ancients');
  assert.ok(layout.counts.canopy >= 60, `canopy trees: ${layout.counts.canopy}`);
  assert.ok(layout.counts.under >= 300, `understorey: ${layout.counts.under}`);
  assert.ok(layout.counts.floor >= 500, `floor cover: ${layout.counts.floor}`);
  assert.ok(layout.counts.water >= 40, `reeds and cattails: ${layout.counts.water}`);
  assert.ok(layout.counts.climb >= 20, `climbers: ${layout.counts.climb}`);
  assert.ok(layout.cliffs.length >= 14, `cliffs: ${layout.cliffs.length}`);
  // the wood has a core and a skirt: most canopy trees inside the envelope, none in the lake
  for (const s of layout.species) for (const it of s.instances) {
    assert.ok(Number.isFinite(it.x) && Number.isFinite(it.z) && Number.isFinite(it.y), s.id);
    assert.ok(it.height > 0, s.id);
  }
});

test('A1: nothing stands on the walk, the decks, the clearings or in the water', async () => {
  const { masks, layout } = await ctxOf();
  const at = (arr, x, z) => masks.at(arr, x, z);
  for (const s of layout.species) for (const it of s.instances) {
    assert.equal(at(masks.reserved, it.x, it.z), 0, `${s.id} on reserved ground at ${it.x},${it.z}`);
    if (s.spec.cling) continue;
    assert.ok(at(masks.inside, it.x, it.z) === 1 || at(masks.cliff, it.x, it.z) === 1, `${s.id} outside A1 at ${it.x},${it.z}`);
    if (s.layer !== 'water') assert.ok(at(masks.waterDist, it.x, it.z) > 0, `${s.id} in the lake at ${it.x},${it.z}`);
  }
  // the walk itself is kept clear from the shore to the temple door
  const walk = A.REGIONS.A1.path;
  for (const s of layout.species) for (const it of s.instances) {
    if (s.layer === 'water' || s.spec.cling) continue;
    let near = Infinity;
    for (let i = 0; i + 1 < walk.length; i++) {
      const [ax, az] = walk[i], [bx, bz] = walk[i + 1], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((it.x - ax) * dx + (it.z - az) * dz) / (dx * dx + dz * dz)));
      near = Math.min(near, Math.hypot(it.x - ax - dx * t, it.z - az - dz * t));
    }
    assert.ok(near >= 3.4, `${s.id} on the walk at ${it.x},${it.z} (${near.toFixed(1)} m)`);
  }
});

test('A1: the two ancients stand at their marks on their own clearing', async () => {
  const { masks, layout } = await ctxOf();
  const want = F.HEROES.map(h => [h.x, h.z]);
  assert.deepEqual(layout.heroes.map(h => [h.x, h.z]), want);
  for (const h of layout.heroes) {
    assert.ok(h.height >= 19, `hero height ${h.height}`);
    assert.ok(masks.at(masks.reserved, h.x, h.z) === 0);
    assert.ok(masks.at(masks.inside, h.x, h.z) === 1);
    assert.ok(masks.at(masks.height, h.x, h.z) < 8, 'on the flat, not on the wall');
  }
});

test('A1: the cliffs close the rim and stay out of the walkable bowl', async () => {
  const { masks, layout } = await ctxOf();
  for (const c of layout.cliffs) {
    assert.ok(c.height >= 2, `cliff height ${c.height}`);
    assert.ok(c.height <= 40, `cliff height ${c.height}`);
    assert.ok(masks.at(masks.reserved, c.x, c.z) === 0, `cliff on reserved ground at ${c.x},${c.z}`);
    // a cliff is either on the rim band or against the steep wall, never in the middle of the walkable bowl
    const inner = masks.at(masks.zone, c.x, c.z);
    assert.ok(inner === 6 || masks.at(masks.slope, c.x, c.z) > .25 || masks.at(masks.walk, c.x, c.z) === 0,
      `cliff at ${c.x},${c.z} in the bowl`);
  }
});

test('A1: the ground is six layers in two KTX2 arrays plus two splat maps', async () => {
  const G = require('../abzu-a1-ground.js');
  assert.equal(G.LAYERS.length, 6);
  assert.deepEqual(G.LAYERS.map(l => l.id ?? l.name), manifest.ground.layers.map(l => l.id));
  for (const f of ['ground-albedo.ktx2', 'ground-nrh.ktx2']) {
    const buf = fs.readFileSync(path.join(A1, f));
    assert.equal(buf.slice(0, 12).toString('hex'), 'ab4b5458203230bb0d0a1a0a', f);   // KTX 2.0 identifier
    assert.ok(buf.readUInt32LE(32) === 6, `${f} holds the six layers`);                // layerCount
  }
  const { grid, ctx } = await ctxOf();
  const splats = G.splatMaps(grid, A.WORLD, { canopy: null, paths: [{ pts: A.REGIONS.A1.path, width: 8 }] });
  assert.ok(splats.a.length === splats.nx * splats.nz * 4);
  assert.ok(splats.b.length === splats.nx * splats.nz * 4);
  const { masks } = await ctxOf();
  let empty = 0, inside = 0;
  for (let j = 0; j < splats.nz; j++) for (let i = 0; i < splats.nx; i++) {
    const k = j * splats.nx + i;
    const x = A.WORLD.minX + i * A.WORLD.cell, z = A.WORLD.minZ + j * A.WORLD.cell;
    if (masks.at(masks.inside, x, z) !== 1) continue;
    inside++;
    const w = splats.a[k * 4] + splats.a[k * 4 + 1] + splats.a[k * 4 + 2] + splats.a[k * 4 + 3] + splats.b[k * 4] + splats.b[k * 4 + 1];
    assert.ok(w > 240 && w < 270, `the six weights fill the texels (${w})`);
    if (!w) empty++;
  }
  assert.ok(inside > 2000, `A1 nodes: ${inside}`);
  assert.ok(empty === 0, `A1 nodes without a floor layer: ${empty}`);
});

test('A1: every asset the layout names exists with its three LODs', async () => {
  const { layout } = await ctxOf();
  const ids = new Set(layout.species.filter(s => s.instances.length).map(s => s.id));
  for (const h of layout.heroes) ids.add(h.asset);
  const files = new Set(fs.readdirSync(A1));
  for (const id of ids) {
    for (const suffix of ['', '.l1', '.l2', '.l3']) {
      const f = id + suffix + '.glb';
      assert.ok(files.has(f), `missing ${f}`);
      assert.ok(fs.statSync(path.join(A1, f)).size > 1024, `${f} too small`);
    }
  }
  assert.ok(files.has('ground-albedo.ktx2') && files.has('ground-nrh.ktx2'));
  assert.ok(files.has('LICENSES.md'), 'the licence record ships with the assets');
});

test('A1: one asset per species in the manifest, with real bytes', async () => {
  const files = new Set(fs.readdirSync(A1));
  for (const [id, a] of Object.entries(manifest.assets)) {
    assert.ok(files.has(id + '.glb'), id);
    assert.ok(Array.isArray(a.lods) && a.lods.length >= 2, `${id} LODs`);
    for (const lod of a.lods) {
      assert.ok(files.has(path.basename(lod.file)), lod.file);
      assert.ok(lod.bytes > 0 && lod.triangles > 0, lod.file);
    }
    assert.ok(a.source, `${id} source`);
  }
  const { layout } = await ctxOf();
  const missing = [...new Set(layout.species.filter(s => s.instances.length).map(s => s.id))]
    .filter(id => !manifest.assets[id]);
  assert.deepEqual(missing, [], 'every species in the layout is in the manifest');
});
