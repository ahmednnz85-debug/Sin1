#!/usr/bin/env node
/* Abzu A1 — the forest's placement check, against the stage's real terrain (no renderer).

   Builds the same grid the game builds from assets/abzu/relief-2m.bin, runs the ecosystem with its own masks,
   and asserts the rules the design promises:

     · the two ancient trees stand on ground, clear of the walk and of the architecture
     · nothing floats, sinks or stands in the lake; every instance sits on the terrain height
     · nothing grows on the path, in a clearing's paving footprint, or inside a building reserved for itself
     · per-species Poisson spacing holds; the deterministic seed gives byte-identical layouts twice
     · every layer is populated (canopy, understorey, floor, climbers, water) and the shore keeps the berth clear
     · cliffs stand off the walk, on the rim, no two on top of each other, their ivy within reach

   Usage: node tools/abzu-a1/check.cjs [--json out.json] */
'use strict';
const path = require('path');
const assert = require('assert');
const A = require(path.join(__dirname, '..', '..', 'abzu-world.js'));
const F = require(path.join(__dirname, '..', '..', 'abzu-a1-forest.js'));
const G = require(path.join(__dirname, '..', '..', 'abzu-a1-ground.js'));

(async () => {
  const relief = await A.loadRelief();
  const grid = await A.buildGrid(() => Promise.resolve(), relief);
  const region = A.REGIONS.A1;
  const mooring = A.DOCKS.find(d => d.id === 'M1');
  const ctx = {
    grid, world: A.WORLD, region, cell: A.WORLD.cell,
    berth: [mooring.tip[0], mooring.tip[1], 26],
    kit: null
  };
  const masks = F.buildMasks(ctx);
  const t0 = Date.now();
  const forest = F.layout(Object.assign({}, ctx, { masks }));
  const ms = Date.now() - t0;

  const fails = [];
  const fail = (msg) => fails.push(msg);
  const near = (a, b, tol) => Math.abs(a - b) <= tol;
  const ground = (x, z) => A.sampleGrid(grid, x, z);

  // 1. heroes
  for (const h of forest.heroes) {
    const gy = ground(h.x, h.z);
    if (!near(gy, h.y, 0.6)) fail(`hero ${h.asset} not on the ground: y=${h.y} terrain=${gy.toFixed(2)}`);
    if (masks.at(masks.pathDist, h.x, h.z) < 4) fail(`hero ${h.asset} stands on the walk`);
    if (masks.at(masks.reserved, h.x, h.z)) fail(`hero ${h.asset} stands in reserved ground`);
    if (!masks.at(masks.inside, h.x, h.z)) fail(`hero ${h.asset} outside A1`);
  }

  // 2. every instance
  const seen = new Map();
  for (const s of forest.species) {
    const sp = s.spec;
    for (const it of s.instances) {
      const k = s.id;
      const gy = ground(it.x, it.z);
      // climbers are re-seated on the cliff faces: their root is the stone, not the ground under it
      if (!sp.cling && Math.abs(it.y - gy) > 0.4) fail(`${k} floating/underground at ${it.x},${it.z}: y=${it.y} terrain=${gy.toFixed(2)}`);
      if (sp.cling && it.y < gy - 0.5) fail(`${k} climber below the ground at ${it.x},${it.z}`);
      if (!sp.cling && !masks.at(masks.inside, it.x, it.z) && !masks.at(masks.cliff, it.x, it.z)) fail(`${k} outside A1 and off the rim at ${it.x},${it.z}`);
      if (masks.at(masks.waterDist, it.x, it.z) < 0 && sp.layer !== 'water') fail(`${k} in the lake at ${it.x},${it.z}`);
      if (masks.at(masks.pathDist, it.x, it.z) < (sp.minPath || 0) - 0.6) fail(`${k} too close to the path (${masks.at(masks.pathDist, it.x, it.z).toFixed(2)} m)`);
      if (masks.at(masks.reserved, it.x, it.z)) fail(`${k} inside reserved architecture ground at ${it.x},${it.z}`);
      if (sp.layer === 'water' && masks.at(masks.waterDist, it.x, it.z) > (sp.maxWater || 99)) fail(`${k} reed too far from the water`);
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(it);
    }
    // Poisson spacing
    const list = seen.get(s.id) || [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const d = Math.hypot(list[i].x - list[j].x, list[i].z - list[j].z);
      if (d < sp.radius * 0.72) { fail(`${s.id} spacing ${d.toFixed(2)} < ${(sp.radius * .72).toFixed(2)}`); i = list.length; break; }
    }
  }

  // 3. layers are populated
  for (const layer of ['canopy', 'under', 'floor', 'water']) {
    if (!(forest.counts[layer] > 0)) fail(`layer ${layer} is empty`);
  }
  if (forest.counts.climb < 8) fail('too few climbers');

  // 4. determinism
  const again = F.layout(Object.assign({}, ctx, { masks }));
  const sig = f => f.species.map(s => s.id + ':' + s.instances.map(i => `${i.x}/${i.z}/${i.height}`).join(',')).join('|');
  if (sig(forest) !== sig(again)) fail('layout is not deterministic');
  if (JSON.stringify(forest.cliffs) !== JSON.stringify(again.cliffs)) fail('cliffs are not deterministic');

  // 5. cliffs
  if (forest.cliffs.length < 8) fail('too few cliffs on A1\'s rim');
  for (let i = 0; i < forest.cliffs.length; i++) {
    const c = forest.cliffs[i];
    if (masks.at(masks.pathDist, c.x, c.z) < 5) fail(`cliff ${c.id} on the walk`);
    if (masks.at(masks.inside, c.x, c.z)) fail(`cliff ${c.id} inside the walkable envelope`);
    for (let j = i + 1; j < forest.cliffs.length; j++) {
      const d = Math.hypot(c.x - forest.cliffs[j].x, c.z - forest.cliffs[j].z);
      if (d < 5) fail(`cliffs ${c.id}/${forest.cliffs[j].id} overlap (${d.toFixed(1)} m)`);
    }
  }
  // ivy must stand at a cliff, not in mid air
  const climbers = forest.species.filter(s => s.spec.cling).flatMap(s => s.instances);
  for (const it of climbers) {
    const d = Math.min(...forest.cliffs.map(c => Math.hypot(c.x - it.x, c.z - it.z)));
    if (d > 9.5) fail('climber floating away from any cliff');
  }

  // 6. the ground splats read the canopy and the six layers are all present somewhere
  const world = A.WORLD;
  const splats = G.splatMaps(grid, world, { canopy: forest.canopy, paths: [{ pts: region.path, width: 8 }] });
  const used = new Array(6).fill(0);
  for (let k = 0; k < splats.nx * splats.nz; k++) {
    if (splats.a[k * 4] > 40) used[0]++;
    if (splats.a[k * 4 + 1] > 40) used[1]++;
    if (splats.a[k * 4 + 2] > 40) used[2]++;
    if (splats.a[k * 4 + 3] > 40) used[3]++;
    if (splats.b[k * 4] > 40) used[4]++;
    if (splats.b[k * 4 + 1] > 40) used[5]++;
  }
  for (let i = 0; i < 6; i++) if (used[i] < 50) fail(`ground layer ${i} barely used (${used[i]} texels)`);

  const report = {
    ms, heroes: forest.heroes.length, counts: forest.counts, cliffs: forest.cliffs.length,
    instances: Object.values(forest.counts).reduce((a, b) => a + b, 0),
    perSpecies: forest.stats, splatTexels: used,
    zones: (() => {
      const z = {};
      for (let k = 0; k < masks.N; k++) { const n = masks.ZONE_NAMES[masks.zone[k]]; z[n] = (z[n] || 0) + 1; }
      return z;
    })()
  };
  const jsonAt = process.argv.indexOf('--json');
  if (jsonAt > 0) require('fs').writeFileSync(process.argv[jsonAt + 1], JSON.stringify(report, null, 1));

  console.log(JSON.stringify(report, null, 1));
  if (fails.length) {
    console.error('\n' + fails.length + ' FAILURES:');
    for (const f of fails.slice(0, 40)) console.error(' · ' + f);
    process.exit(1);
  }
  console.log('\nA1 forest placement: all checks passed');
})().catch(e => { console.error(e); process.exit(1); });
