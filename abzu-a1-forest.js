/* Abzu A1 — the arrival mooring's forest.
   ---------------------------------------------------------------------------------------------------------------
   A directed ecosystem, not a scatter. Everything below is decided from the land the stage already built:

     · Artist-Directed Placement — two ancient trees are hand-anchored (HEROES) where they frame the walk from the
       mooring and the view across C11; the rest of the wood grows around those two and around the path.
     · Ecological Zoning — every candidate point carries a zone from the terrain (core, path edge, glade, shore,
       slope, cliff skirt) and a species only grows in the zones it belongs to.
     · Masks — path distance, water distance, slope, height, shade (canopy), architecture reservation, walkability.
     · Poisson sampling with a per-species radius, a cluster field and a density, one deterministic seed.
     · Five layers — canopy (heroes, medium trees), understorey (ferns, broad leaves, shrubs), floor (grasses,
       moss), climbers (ivy, vines on the cliffs and trunks) and the water's edge (reeds, cattails).
     · Cliffs — the approved Irkalla U2 photogrammetry kit (CC0) covers A1's barrier rim, moss and ivy at their
       feet, no floating stone, no duplicated pose.

   Rendering: each species' LODs are InstancedMesh chunks (90 m), built when the chunk is near, dropped when it is
   far, one draw call each. Foliage moves in one shared vertex-shader wind (instance phase, height weight); trunks
   and stones are still. Nothing here creates a collider for a fern or a grass tuft: trunks, stumps and stones over
   1 m only.

   Classic script; reads window.THREE only inside build(). The placement (`layout`) is pure data and is what the
   tests check. */
(function (root) {
  'use strict';
  const SEED = 20261206;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hashi(i, j, s) {
    let h = (i * 374761393 + j * 668265263 + s * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, z, s) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    return lerp(lerp(hashi(i, j, s), hashi(i + 1, j, s), u), lerp(hashi(i, j + 1, s), hashi(i + 1, j + 1, s), u), v);
  }
  const fbm = (x, z, s) => noise(x, z, s) * .55 + noise(x * 2.07 + 9, z * 2.07 - 5, s + 3) * .28 + noise(x * 4.3 - 3, z * 4.3 + 7, s + 7) * .17;
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------------ the art direction
  // The two ancient trees, hand placed in Abzu metres. A1's walk runs (-160,341) → (-177,362) → (-210,374) →
  // (-235,404): H1 stands on the west shoulder of the first bend, its crown over the walk (seen from the mooring);
  // H2 stands west of C11, seen across the glade from the gate approach. Height is the desired trunk-to-crown height.
  const HEROES = [
    { asset: 'hero-1', x: -170, z: 368, y: 4.0, yaw: 1.15, height: 22, crown: 11.5 },
    { asset: 'hero-2', x: -236, z: 360, y: 5.86, yaw: -0.55, height: 19, crown: 10.0 }
  ];

  /* One entry per growing thing. `zones` is what it will accept; `radius` the Poisson spacing; `density` the
     share of eligible candidates kept; `cluster` shapes the woods into stands; `height` the metre height the
     asset is scaled to (measured against its own bounding box at load). */
  const SPECIES = [
    // canopy
    { id: 'tree-a', layer: 'canopy', zones: ['core', 'skirt'], radius: 7.4, density: .50, cluster: [40, .30], height: [10.5, 15.5], minPath: 7.5, minWater: 26, maxSlope: .34, sink: .16, collider: .55, cap: 46, crown: .40 },
    { id: 'tree-b', layer: 'canopy', zones: ['core', 'skirt'], radius: 8.2, density: .40, cluster: [52, .34], height: [12, 17], minPath: 8.5, minWater: 28, maxSlope: .34, sink: .16, collider: .60, cap: 32, crown: .40 },
    { id: 'tree-c', layer: 'canopy', zones: ['core'], radius: 9.6, density: .30, cluster: [60, .40], height: [13, 18], minPath: 11, minWater: 30, maxSlope: .30, sink: .18, collider: .66, cap: 20, crown: .42 },
    // understorey: broad leaves and ferns around roots, stones and shaded ground
    { id: 'fern', layer: 'under', zones: ['core', 'skirt', 'slope', 'cliff', 'glade'], radius: 2.2, density: .62, cluster: [16, .30], height: [.55, 1.15], minPath: 3.2, minWater: 3, maxSlope: .62, shade: [.05, 1], sink: .05, cap: 210, crown: 0 },
    { id: 'fern-b', layer: 'under', zones: ['core', 'slope', 'cliff'], radius: 3.0, density: .34, cluster: [21, .40], height: [.6, 1.1], minPath: 4.5, minWater: 5, maxSlope: .6, shade: [.1, 1], sink: .05, cap: 90, crown: 0 },
    { id: 'anthurium', layer: 'under', zones: ['core', 'skirt', 'glade'], radius: 3.4, density: .26, cluster: [24, .42], height: [.7, 1.25], minPath: 4.5, minWater: 10, maxSlope: .40, shade: [.3, 1], sink: .06, cap: 70, crown: 0 },
    { id: 'calathea', layer: 'under', zones: ['core', 'glade', 'skirt'], radius: 3.8, density: .22, cluster: [28, .45], height: [.6, 1.0], minPath: 5, minWater: 12, maxSlope: .36, shade: [.35, 1], sink: .05, cap: 55, crown: 0 },
    { id: 'pachira', layer: 'under', zones: ['core', 'glade'], radius: 4.6, density: .18, cluster: [30, .48], height: [1.2, 2.1], minPath: 6, minWater: 14, maxSlope: .32, shade: [.25, 1], sink: .08, cap: 34, crown: 0 },
    { id: 'hosta', layer: 'under', zones: ['core', 'skirt', 'glade'], radius: 2.8, density: .30, cluster: [18, .32], height: [.45, .8], minPath: 3.6, minWater: 6, maxSlope: .42, shade: [.15, 1], sink: .05, cap: 90, crown: 0 },
    { id: 'shrub-a', layer: 'under', zones: ['core', 'skirt', 'slope'], radius: 4.4, density: .26, cluster: [26, .40], height: [.9, 1.6], minPath: 5, minWater: 12, maxSlope: .44, shade: [.05, .95], sink: .10, collider: 0, cap: 48, crown: 0 },
    { id: 'shrub-b', layer: 'under', zones: ['core', 'slope', 'cliff'], radius: 5.0, density: .20, cluster: [32, .46], height: [1.0, 1.8], minPath: 6, minWater: 16, maxSlope: .46, shade: [.05, .9], sink: .10, cap: 34, crown: 0 },
    // floor: short grasses and moss, bare soil left between the tufts
    { id: 'grass-a', layer: 'floor', zones: ['core', 'skirt', 'glade', 'slope', 'shore'], radius: 1.35, density: .55, cluster: [9, .22], height: [.22, .5], minPath: 1.6, minWater: 0, maxSlope: .55, shade: [-1, 1], sink: .02, cap: 420, crown: 0 },
    { id: 'grass-b', layer: 'floor', zones: ['core', 'skirt', 'glade', 'slope'], radius: 1.15, density: .48, cluster: [11, .25], height: [.3, .7], minPath: 2.2, minWater: 2, maxSlope: .5, shade: [-1, 1], sink: .02, cap: 300, crown: 0 },
    { id: 'moss-a', layer: 'floor', zones: ['core', 'skirt', 'slope', 'cliff', 'shore'], radius: 1.6, density: .42, cluster: [13, .18], height: [.06, .16], minPath: 1.2, minWater: 0, maxSlope: .8, shade: [.05, 1], sink: .02, cap: 260, crown: 0 },
    // climbers that live under the trees (the ones on the cliffs are seated on the stone after the cliffs stand)
    { id: 'ivy-strand', layer: 'climb', zones: ['core'], radius: 6.0, density: .30, cluster: [26, .40], height: [1.5, 3.4], minPath: 5, minWater: 8, maxSlope: 3, shade: [.25, 1], sink: .1, cap: 26, crown: 0 },
    { id: 'ivy-small', layer: 'climb', zones: ['core', 'skirt'], radius: 4.0, density: .26, cluster: [20, .35], height: [.5, 1.1], minPath: 4, minWater: 6, maxSlope: .6, shade: [.1, 1], sink: .04, cap: 34, crown: 0 },
    // the water's edge: reeds and cattails in stands, the berth and the boat's line kept clear
    { id: 'reeds', layer: 'water', zones: ['shore'], radius: 1.9, density: .66, cluster: [13, .26], height: [1.0, 1.9], minPath: 4, maxWater: 15, minWater: .6, maxSlope: .5, shade: [-1, 1], sink: .06, cap: 150, crown: 0, noBerth: true },
    { id: 'cattail', layer: 'water', zones: ['shore'], radius: 2.3, density: .55, cluster: [15, .30], height: [1.2, 2.1], minPath: 4.5, maxWater: 13, minWater: .8, maxSlope: .45, shade: [-1, 1], sink: .08, cap: 80, crown: 0, noBerth: true },
    // dead wood and loose stone
    { id: 'stump-a', layer: 'detail', zones: ['core', 'skirt', 'glade'], radius: 8.5, density: .26, cluster: [34, .46], height: [.4, .9], minPath: 4, minWater: 8, maxSlope: .35, shade: [-1, 1], sink: .08, collider: .5, cap: 9, crown: 0 },
    { id: 'stump-b', layer: 'detail', zones: ['core', 'skirt'], radius: 9.5, density: .24, cluster: [40, .46], height: [.5, 1.1], minPath: 5, minWater: 10, maxSlope: .35, shade: [-1, 1], sink: .08, collider: .55, cap: 8, crown: 0 },
    { id: 'dead-trunk', layer: 'detail', zones: ['core', 'slope'], radius: 16, density: .16, cluster: [44, .42], height: [.6, 1.2], minPath: 6, minWater: 10, maxSlope: .42, shade: [-1, 1], sink: .10, collider: 0, cap: 9, crown: 0, lying: true },
    { id: 'rock-01', layer: 'detail', zones: ['core', 'skirt', 'slope', 'cliff', 'shore'], radius: 7.5, density: .20, cluster: [26, .30], height: [.4, 1.3], minPath: 2.5, minWater: .5, maxSlope: 3, shade: [-1, 1], sink: .25, collider: .9, cap: 26, crown: 0 },
    { id: 'rock-03', layer: 'detail', zones: ['core', 'slope', 'cliff', 'shore'], radius: 9, density: .18, cluster: [30, .34], height: [.5, 1.7], minPath: 3, minWater: .5, maxSlope: 3, shade: [-1, 1], sink: .3, collider: 1.1, cap: 18, crown: 0 },
    { id: 'rock-05', layer: 'detail', zones: ['cliff', 'slope', 'shore'], radius: 8, density: .16, cluster: [28, .3], height: [.6, 2.0], minPath: 3, minWater: .5, maxSlope: 3, shade: [-1, 1], sink: .35, collider: 1.2, cap: 20, crown: 0 },
    { id: 'rock-07', layer: 'detail', zones: ['core', 'skirt', 'glade'], radius: 11, density: .12, cluster: [34, .4], height: [.35, 1.0], minPath: 2.5, minWater: .5, maxSlope: 3, shade: [-1, 1], sink: .2, collider: .8, cap: 12, crown: 0 },
    { id: 'rock-09', layer: 'detail', zones: ['core', 'slope'], radius: 12, density: .14, cluster: [36, .38], height: [.4, 1.2], minPath: 3, minWater: .5, maxSlope: 3, shade: [-1, 1], sink: .22, collider: .9, cap: 10, crown: 0 }
  ];

  // ------------------------------------------------------------------ masks over A1
  /* A window of the stage's 2 m grid around A1, carrying what a placement decision needs. */
  function buildMasks(ctx) {
    const { grid, world, region, cell } = ctx;
    const env = region.envelope;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of env) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const PAD = 30;                                             // the cliff skirt and the shore outside the envelope
    const MX0 = Math.floor((x0 - PAD + PAD) / cell);            // aligned to the stage's own grid nodes
    const startX = Math.floor((x0 - PAD - world.minX) / cell), endX = Math.ceil((x1 + PAD - world.minX) / cell);
    const startZ = Math.floor((z0 - PAD - world.minZ) / cell), endZ = Math.ceil((z1 + PAD - world.minZ) / cell);
    const nx = endX - startX + 1, nz = endZ - startZ + 1, N = nx * nz;
    const mx0 = world.minX + startX * cell, mz0 = world.minZ + startZ * cell;
    const path = region.path, clear = region.clearings[0];
    const pathDist = new Float32Array(N), waterDist = new Float32Array(N), slope = new Float32Array(N);
    const inside = new Uint8Array(N), cliff = new Uint8Array(N), glade = new Uint8Array(N), zone = new Uint8Array(N);
    const reserved = new Uint8Array(N), walk = new Uint8Array(N), height = new Float32Array(N), bearing = new Float32Array(N);
    const berth = ctx.berth || null;
    function inEnv(x, z) {
      let c = false;
      for (let i = 0, j = env.length - 1; i < env.length; j = i++) {
        const [ax, az] = env[j], [bx, bz] = env[i];
        if ((az > z) !== (bz > z) && x < ax + (z - az) / (bz - az) * (bx - ax)) c = !c;
      }
      return c;
    }
    function edgeDist(x, z) {
      let d = Infinity;
      for (let i = 0, j = env.length - 1; i < env.length; j = i++) {
        const [ax, az] = env[j], [bx, bz] = env[i], ex = bx - ax, ez = bz - az;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t));
      }
      return d;
    }
    function pathDistAt(x, z) {
      let best = 1e9;
      for (let s = 0; s + 1 < path.length; s++) {
        const [ax, az] = path[s], [bx, bz] = path[s + 1], ex = bx - ax, ez = bz - az;
        const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
      }
      // the clearing's own clearing line: no tree lands in the glade's heart
      if (clear) {
        const dx = Math.max(Math.abs(x - clear.x) - clear.w / 2, 0), dz = Math.max(Math.abs(z - clear.z) - clear.d / 2, 0);
        best = Math.min(best, Math.hypot(dx, dz) + 0.01);
      }
      return best;
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = mx0 + i * cell, z = mz0 + j * cell;
      const gi = clamp(Math.round((x - world.minX) / cell), 0, grid.nx - 1), gj = clamp(Math.round((z - world.minZ) / cell), 0, grid.nz - 1);
      const gk = gj * grid.nx + gi;
      height[k] = grid.h[gk];
      waterDist[k] = grid.wet[gk];
      reserved[k] = grid.reserved[gk];
      walk[k] = grid.walk[gk];
      pathDist[k] = pathDistAt(x, z);
      const gx = (grid.h[gj * grid.nx + Math.min(grid.nx - 1, gi + 1)] - grid.h[gj * grid.nx + Math.max(0, gi - 1)]) / (2 * cell);
      const gz = (grid.h[Math.min(grid.nz - 1, gj + 1) * grid.nx + gi] - grid.h[Math.max(0, gj - 1) * grid.nx + gi]) / (2 * cell);
      slope[k] = Math.hypot(gx, gz);
      bearing[k] = Math.atan2(gx, gz);
      const ins = inEnv(x, z) && grid.zone[gk] === 1;
      inside[k] = ins ? 1 : 0;
      const edge = ins ? 0 : edgeDist(x, z);
      // the cliff skirt is the rim the walk sees, not the mountain above it: 16 m out, within 12 m of A1's floor
      cliff[k] = (!ins && edge < 16 && slope[k] > .22 && slope[k] < 1.0 && height[k] < 12) ? 1 : 0;
      if (clear) {
        const inX = Math.abs(x - clear.x) < clear.w / 2 + 5, inZ = Math.abs(z - clear.z) < clear.d / 2 + 5;
        glade[k] = ins && inX && inZ ? 1 : 0;
      }
      // zones, one per candidate point (the most specific first)
      if (!ins && !cliff[k]) zone[k] = 7;                                        // outside A1: not ours
      else if (waterDist[k] < 17 && height[k] < 7) zone[k] = 5;                   // shore
      else if (cliff[k]) zone[k] = 6;                                            // cliff skirt
      else if (slope[k] > .34) zone[k] = 4;                                      // steep ground
      else if (glade[k]) zone[k] = 3;                                            // the glade
      else if (pathDist[k] < 9) zone[k] = 2;                                     // path edge
      else zone[k] = 1;                                                          // the core wood
      if (berth && waterDist[k] < 22) {
        // keep the berth and the boat's turning water clear of reeds
        const d = Math.hypot(x - berth[0], z - berth[1]);
        if (d < berth[2]) zone[k] = 7;
      }
    }
    const ZONE_NAMES = ['', 'core', 'skirt', 'glade', 'slope', 'shore', 'cliff', 'out'];
    const at = (arr, x, z) => {
      const i = Math.round((x - mx0) / cell), j = Math.round((z - mz0) / cell);
      if (i < 0 || j < 0 || i >= nx || j >= nz) return arr === zone ? 7 : 0;
      return arr[j * nx + i];
    };
    // bilinear ground height in the mask window: the same surface the terrain mesh draws
    const groundAt = (x, z) => {
      const fx = clamp((x - mx0) / cell, 0, nx - 1.001), fz = clamp((z - mz0) / cell, 0, nz - 1.001);
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * nx + i;
      return lerp(lerp(height[k], height[k + 1], u), lerp(height[k + nx], height[k + nx + 1], u), v);
    };
    return { nx, nz, N, cell, x0: mx0, z0: mz0, pathDist, waterDist, slope, inside, cliff, glade, zone, reserved, walk, height, bearing, ZONE_NAMES,
      at, groundAt, inEnv, edgeDist, pathDistAt, x1: mx0 + (nx - 1) * cell, z1: mz0 + (nz - 1) * cell };
  }

  const zoneName = (m, k) => m.ZONE_NAMES[m.zone[k]] || 'out';

  /* The canopy shade is produced over the mask window; the ground splat map is the whole relief grid. Resample it
     once, texel for texel, so the shader never reads past the end of the mask (a NaN there zeroes the weights). */
  function canopyField(layout, grid, world) {
    const out = new Float32Array(grid.nx * grid.nz);
    const m = layout.masks;
    if (!m || !layout.canopy) return out;
    for (let j = 0; j < m.nz; j++) for (let i = 0; i < m.nx; i++) {
      const x = m.x0 + i * m.cell, z = m.z0 + j * m.cell;
      const gi = Math.round((x - world.minX) / world.cell), gj = Math.round((z - world.minZ) / world.cell);
      if (gi < 0 || gj < 0 || gi >= grid.nx || gj >= grid.nz) continue;
      out[gj * grid.nx + gi] = layout.canopy[j * m.nx + i] || 0;
    }
    return out;
  }

  // ------------------------------------------------------------------ placement
  function layout(ctx) {
    const m = ctx.masks || buildMasks(ctx);
    const r = rng(SEED);
    const out = { heroes: [], species: [], cliffs: [], stats: {}, masks: m };
    const accepted = new Map();          // species id → [{x,z,r}]
    const canopy = new Float32Array(m.N); // shade field (0..1), handed to the ground material
    const allTrees = [];                  // for spacing between canopy trees and for the shade

    for (const h of HEROES) {
      out.heroes.push(Object.assign({}, h, { sink: .25, collider: h.height * .045, crown: h.crown }));
      allTrees.push({ x: h.x, z: h.z, r: h.crown, h: h.height });
    }
    // shade: each tree's crown darkens the ground under it, heroes first
    const shadeAt = (x, z) => 1 - Math.exp(-1.15 * Math.min(1.35, (() => {
      let s = 0;
      for (const t of allTrees) {
        const d = Math.hypot(x - t.x, z - t.z);
        s += Math.max(0, 1 - d / (t.r * 1.25));
      }
      return s;
    })()));

    const spacingOk = (list, x, z, radius) => {
      for (const p of list) if (Math.hypot(p.x - x, p.z - z) < Math.max(radius, p.r)) return false;
      return true;
    };

    for (const sp of SPECIES) {
      const zoneIdx = sp.zones.map(z => m.ZONE_NAMES.indexOf(z)).filter(i => i > 0);
      const list = [];
      const step = Math.max(1.1, sp.radius * .74);
      const x0 = m.x0 + 4, z0 = m.z0 + 4, x1 = m.x1 - 4, z1 = m.z1 - 4;
      scan: for (let z = z0; z < z1; z += step) for (let x = x0; x < x1; x += step) {
        const px = x + (r() - .5) * step * .92, pz = z + (r() - .5) * step * .92;
        const ci = Math.round((px - m.x0) / m.cell), cj = Math.round((pz - m.z0) / m.cell);
        if (ci < 0 || cj < 0 || ci >= m.nx || cj >= m.nz) continue;
        const k = cj * m.nx + ci;
        const zt = m.zone[k];
        if (!zoneIdx.includes(zt)) continue;
        if (m.reserved[k]) continue;
        if (m.height[k] < -0.3) continue;
        const pd = m.pathDist[k], wd = m.waterDist[k], sl = m.slope[k];
        if (sp.minPath !== undefined && pd < sp.minPath) continue;
        if (sp.minWater !== undefined && wd < sp.minWater) continue;
        if (sp.maxWater !== undefined && wd > sp.maxWater) continue;
        if (sp.maxSlope !== undefined && sl > sp.maxSlope) continue;
        const shade = shadeAt(px, pz);
        if (sp.shade && (shade < sp.shade[0] || shade > sp.shade[1])) continue;
        // cluster field: stands, not an even carpet
        const [cscale, ccut] = sp.cluster;
        const cluster = fbm(px / cscale, pz / cscale, 11 + sp.id.length);
        if (cluster < ccut) continue;
        const dens = sp.density * sstep(ccut, Math.min(1, ccut + .3), cluster) * (sp.layer === 'floor' ? .65 + .55 * (1 - shade) : 1);
        if (r() > dens) continue;
        if (!spacingOk(list, px, pz, sp.radius)) continue;
        if (sp.layer === 'canopy' && !allTrees.every(t => Math.hypot(t.x - px, t.z - pz) > (t.r ? t.r * .55 : 0))) continue;
        const h = lerp(sp.height[0], sp.height[1], r());
        const inst = {
          id: sp.id, layer: sp.layer, x: +px.toFixed(2), z: +pz.toFixed(2), y: +m.groundAt(px, pz).toFixed(3), yaw: r() * Math.PI * 2,
          height: +h.toFixed(2), scale: 1, tilt: sp.cling ? 0 : (r() - .5) * .05, variant: Math.floor(r() * 1e6),
          sink: sp.sink || .05
        };
        list.push({ x: px, z: pz, r: sp.radius, inst });
        if (sp.cap && list.length >= sp.cap) break scan;
      }
      if (sp.cap && list.length > sp.cap) list.length = sp.cap;      // the cap is a ceiling, not a target
      const insts = list.map(p => p.inst);
      // shade: only canopy species darken the floor (the understorey is what grows in it)
      if (sp.layer === 'canopy') {
        for (const it of insts) allTrees.push({ x: it.x, z: it.z, r: h2crown(it), h: it.height });
        for (const it of insts) {
          const rad = h2crown(it);
          for (let j = 0; j < m.nz; j++) for (let i = 0; i < m.nx; i++) {
            const x = m.x0 + i * m.cell, z = m.z0 + j * m.cell, d = Math.hypot(x - it.x, z - it.z);
            if (d > rad * 1.3) continue;
            const k = j * m.nx + i;
            canopy[k] = Math.min(1, canopy[k] + (1 - d / (rad * 1.3)) * .42);
          }
        }
      }
      out.species.push({ id: sp.id, layer: sp.layer, spec: sp, instances: insts });
      accepted.set(sp.id, list);
      out.stats[sp.id] = insts.length;
    }

    // last word of the masks: an instance that a rounded neighbour cell would put on paving or in the lake is
    // dropped, so the check and the render read the same ground
    for (const s of out.species) {
      const minPath = (s.spec.minPath || 0) - .6;
      s.instances = s.instances.filter(it => {
        const ci = Math.round((it.x - m.x0) / m.cell), cj = Math.round((it.z - m.z0) / m.cell);
        if (ci < 0 || cj < 0 || ci >= m.nx || cj >= m.nz) return false;
        const k = cj * m.nx + ci;
        return !m.reserved[k] && m.waterDist[k] > -0.5 && m.pathDist[k] >= minPath;
      });
      out.stats[s.id] = s.instances.length;
    }

    // ------------------------------------------------------------------ the cliffs and their growth
    out.cliffs = placeCliffs(m, ctx, r);
    // climbers seated on the stone itself: every face gets its ivy at the foot and on the join, a vine at the
    // shaded side, nothing in mid air
    const growth = new Map();
    const mount = (id, c, side, back, h, lift) => {
      if (!growth.has(id)) growth.set(id, []);
      const ax = Math.sin(c.yaw + Math.PI / 2), az = Math.cos(c.yaw + Math.PI / 2);
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      growth.get(id).push({
        id, layer: 'climb', x: +(c.x + fx * .9 + ax * side).toFixed(2), z: +(c.z + fz * .9 + az * side).toFixed(2),
        y: +Math.max(c.y - c.sink + lift, m.groundAt(c.x + fx * .9 + ax * side, c.z + fz * .9 + az * side) - .05).toFixed(2), yaw: c.yaw + back, height: h, scale: 1, tilt: -.05,
        variant: Math.floor(r() * 1e6), sink: 0, mounted: true
      });
    };
    for (const c of out.cliffs) {
      mount('ivy-square', c, -c.height * .16, (r() - .5) * .4, 2.6 + r() * 2.2, .35);
      if (r() < .72) mount('ivy-square', c, c.height * .13, (r() - .5) * .5, 1.8 + r() * 1.6, .5);
      if (r() < .34) mount('vines', c, (r() - .5) * c.height * .3, (r() - .5) * .7, 3 + r() * 3, .2);
    }
    for (const [id, list] of growth) {
      out.species.push({ id, layer: 'climb', spec: { id, layer: 'climb', cling: true, mounted: true, height: [1, 6], collider: 0 }, instances: list });
      out.stats[id] = list.length;
    }
    // the ivy that grew on the ground near the rim is lifted onto the nearest stone, so none of it floats
    reseatClimbers(out);

    out.canopy = canopy;
    out.counts = out.species.reduce((a, s) => (a[s.layer] = (a[s.layer] || 0) + s.instances.length, a), {});
    out.climbOnStone = [...growth.values()].reduce((a, l) => a + l.length, 0);
    out.trees = allTrees;
    return out;

    function h2crown(it) { return it.height * .42; }
  }

  // Pin the cliff-loving ivy to real stone: each ivy instance inside the cliff zone takes the height and yaw of
  // the nearest cliff face, and drops out if there is none within reach.
  function reseatClimbers(out) {
    for (const s of out.species) {
      if (!s.spec.cling || s.spec.mounted) continue;
      const kept = [];
      for (const it of s.instances) {
        const bx0 = it.x, bz0 = it.z, by0 = it.y;
        let best = null, bd = 1e9;
        for (const c of out.cliffs) {
          const d = Math.hypot(c.x - it.x, c.z - it.z);
          if (d < bd) { bd = d; best = c; }
        }
        if (!best || bd > 9) continue;
        const t = 1 - bd / 9;
        it.x = lerp(it.x, best.x + Math.sin(best.yaw + Math.PI / 2) * 1.1, t * .8);
        it.z = lerp(it.z, best.z + Math.cos(best.yaw + Math.PI / 2) * 1.1, t * .8);
        it.y = best.y - best.height * .22 + it.height * .1;
        it.yaw = best.yaw + (it.yaw - best.yaw) * .25;
        it.tilt = -.06;
        // only stone within 2.5 m counts as a seat; otherwise the instance keeps its own ground spot
        if (Math.hypot(it.x - best.x, it.z - best.z) > 2.6) { it.x = bx0; it.z = bz0; it.y = by0; }
        kept.push(it);
      }
      s.instances = kept;
      out.stats[s.id] = kept.length;
    }
  }

  /* The Irkalla U2 cliff kit on A1's barrier rim: outward from the envelope walk, sunk into the slope, facing the
     walk. Sizes and poses vary; the same face never repeats adjacent. */
  function placeCliffs(m, ctx, r) {
    const env = ctx.region.envelope;
    const out = [];
    // walk the envelope's perimeter and step outward every ~11 m
    const perimeter = [];
    let total = 0;
    for (let i = 0; i < env.length; i++) {
      const [ax, az] = env[i], [bx, bz] = env[(i + 1) % env.length];
      const len = Math.hypot(bx - ax, bz - az);
      perimeter.push({ ax, az, bx, bz, len, start: total });
      total += len;
    }
    const KIT = ctx.kit || [
      { id: 'mountainside', height: 10.5, front: [0.0758, 0.9971] },
      { id: 'namaqualand_cliff_01', height: 5.0, front: [0.0983, 0.9952] },
      { id: 'namaqualand_cliff_02', height: 7.2, front: [-0.093, 0.9957] },
      { id: 'rock_face_01', height: 3.6, front: [-0.0438, 0.999] },
      { id: 'rock_face_02', height: 2.5, front: [-0.1322, 0.9912] }
    ];
    let seq = 0;
    for (let s = 6; s < total - 6; s += 10 + r() * 5) {
      const seg = perimeter.find(p => s >= p.start && s < p.start + p.len);
      if (!seg) continue;
      const t = (s - seg.start) / seg.len;
      const ex = lerp(seg.ax, seg.bx, t), ez = lerp(seg.az, seg.bz, t);
      // outward normal of this edge
      const dx = (seg.bx - seg.ax) / seg.len, dz = (seg.bz - seg.az) / seg.len;
      let nx = dz, nz = -dx;
      // orient outward: test a point 2 m along the normal
      if (m.inEnv(ex + nx * 2, ez + nz * 2)) { nx = -nx; nz = -nz; }
      const back = 4.5 + r() * 4.5;
      const x = ex + nx * back, z = ez + nz * back;
      const k = Math.round((z - m.z0) / m.cell) * m.nx + Math.round((x - m.x0) / m.cell);
      if (k < 0 || k >= m.N) continue;
      if (m.height[k] < -1.2) continue;
      if (m.pathDist[k] < 6) continue;
      const kit = KIT[seq % KIT.length];
      const inward = Math.atan2(-nx, -nz);
      const front = Math.atan2(kit.front[0], kit.front[1]);
      const scale = .85 + r() * .8;
      out.push({
        id: kit.id, x: +x.toFixed(2), z: +z.toFixed(2), y: m.height[k],
        yaw: inward - front + (r() - .5) * .3,
        height: kit.height * scale, sink: 1.6 + r() * 1.4, scale,
        // the face keeps the walk on its inside; the kit's height drives the vertical scale
        moss: .45 + r() * .4
      });
      seq++;
      if (out.length >= 22) break;
    }
    // the mountain wall behind the wood: the same kit, larger and sunk into the barrier slope, facing the lake
    let cx = 0, cz = 0;
    for (const p of env) { cx += p[0]; cz += p[1]; }
    cx /= env.length; cz /= env.length;
    for (let i = 0; i < 90 && out.length < 46; i++) {
      const ang = r() * Math.PI * 2, rad = 68 + r() * 58;
      const x = cx + Math.cos(ang) * rad, z = cz + Math.sin(ang) * rad;
      const k = Math.round((z - m.z0) / m.cell) * m.nx + Math.round((x - m.x0) / m.cell);
      if (k < 0 || k >= m.N) continue;
      if (m.inEnv(x, z) || m.height[k] < 2.5 || m.slope[k] < .10) continue;
      if (m.pathDist[k] < 8) continue;
      const kit = KIT[(seq + 1) % KIT.length];
      const inward = Math.atan2(cx - x, cz - z), front = Math.atan2(kit.front[0], kit.front[1]);
      const scale = 2.2 + r() * 2.2;
      out.push({
        id: kit.id, x: +x.toFixed(2), z: +z.toFixed(2), y: m.height[k],
        yaw: inward - front + (r() - .5) * .55, height: kit.height * scale,
        sink: 3.0 + r() * 4.0, scale, moss: .55 + r() * .35, barrier: true
      });
      seq++;
    }
    return out;
  }

  // ------------------------------------------------------------------ the forest at run time
  const WIND = {
    time: { value: 0 },
    dir: { value: null },
    strength: { value: 1 }
  };

  function windPatch(T, mat, cfg) {
    const u = { uWindT: WIND.time, uWindDir: WIND.dir, uWindAmp: WIND.strength, uWindH: { value: cfg.height || 1 }, uWindSway: { value: cfg.sway }, uWindFlutter: { value: cfg.flutter } };
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = shader => {
      if (prev) prev(shader);
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uWindT, uWindAmp, uWindH, uWindSway, uWindFlutter; uniform vec2 uWindDir;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            #ifdef USE_INSTANCING
              vec2 phase = instanceMatrix[3].xz;
            #else
              vec2 phase = vec2(0.0);
            #endif
            float hw = clamp(transformed.y / max(uWindH, 0.35), 0.0, 1.0);
            float w = hw * hw;
            float ph = phase.x * 0.23 + phase.y * 0.19;
            float gust = 0.62 + 0.38 * sin(uWindT * 0.55 + ph * 0.4);
            float sway = sin(uWindT * 1.15 + ph) * 0.6 + sin(uWindT * 2.31 + ph * 1.7) * 0.25;
            float flutter = sin(uWindT * 5.3 + ph * 3.1 + transformed.x * 2.7) * 0.5 + sin(uWindT * 7.7 + transformed.z * 3.3) * 0.5;
            vec2 off = uWindDir * (uWindSway * w * gust * sway + uWindSway * 0.4 * w)
                     + uWindDir * (uWindFlutter * w * 0.16 * flutter);
            transformed.xz += off * uWindAmp;
          }`);
    };
    mat.customProgramCacheKey = () => 'abzu-a1-wind-' + (cfg.key || '');
    return mat;
  }

  const FOLIAGE = /leaf|leaves|foliage|frond|fern|grass|reed|moss|ivy|vine|plant|flower|shrub|bush|hosta|branch|cattail|needle|blade/i;
  const BARK = /bark|trunk|wood|stem|stalk|struct|rock|stone|wall/i;

  function isFoliage(mat) {
    const n = (mat && mat.name) || '';
    if (BARK.test(n) && !/foliage|leaf|leaves/i.test(n)) return false;
    return FOLIAGE.test(n) || (mat && mat.transparent);
  }


  /* Render one tree into an RGBA card with its own silhouette, then stand it on a three-plane cross. This is
     the LOD3 impostor: the far wood costs 6 triangles a tree instead of the leaf geometry. */
  function makeImpostor(T, renderer, source, box, size, resolution, name) {
    const maxDim = Math.max(size.x, size.y, size.z, .1), center = box.getCenter(new T.Vector3());
    const scene = new T.Scene(), rootNode = source.clone(true), mats = [];
    rootNode.position.set(-center.x, -box.min.y - (maxDim - size.y) / 2, -center.z);
    rootNode.updateMatrixWorld(true);
    scene.add(rootNode);
    rootNode.traverse(o => {
      if (!o.isMesh) return;
      const one = m => {
        const mat = new T.MeshBasicMaterial({
          map: m.map || null, color: m.color ? m.color.clone() : 0xffffff,
          alphaTest: m.alphaTest || (m.transparent ? .35 : 0),
          side: T.DoubleSide, transparent: false, depthWrite: true, toneMapped: false
        });
        mats.push(mat); return mat;
      };
      o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
    });
    const cam = new T.OrthographicCamera(-maxDim / 2, maxDim / 2, maxDim / 2, -maxDim / 2, .01, maxDim * 4);
    cam.position.set(0, maxDim / 2, maxDim * 2);
    cam.lookAt(0, maxDim / 2, 0);
    const rt = new T.WebGLRenderTarget(resolution, resolution, {
      minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat,
      type: T.UnsignedByteType, depthBuffer: true, stencilBuffer: false
    });
    if ('colorSpace' in rt.texture && T.SRGBColorSpace) rt.texture.colorSpace = T.SRGBColorSpace;
    else if ('encoding' in rt.texture && T.sRGBEncoding) rt.texture.encoding = T.sRGBEncoding;
    const prevTarget = renderer.getRenderTarget(), prevColor = renderer.getClearColor(new T.Color()), prevAlpha = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.autoClear = true;
    renderer.clear(); renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget); renderer.setClearColor(prevColor, prevAlpha); renderer.autoClear = prevAuto;
    for (const m of mats) m.dispose();
    const pos = [], uv = [], idx = [];
    const y0 = -(maxDim - size.y) / 2, y1 = y0 + maxDim, hw = maxDim / 2;
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a), b = pos.length / 3;
      const p = (x, y) => pos.push(x * c, y, -x * s);
      p(-hw, y0); p(hw, y0); p(hw, y1); p(-hw, y1);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const mat = new T.MeshStandardMaterial({
      map: rt.texture, alphaTest: .35, side: T.DoubleSide, roughness: .95, metalness: 0,
      transparent: false, depthWrite: true
    });
    mat.name = 'impostor_' + name;
    return { part: { geometry: geo, material: mat, matrix: new T.Matrix4(), foliage: false }, height: size.y, rt };
  }

  /* Loads the A1 assets and builds the chunked instanced forest. `stage` is abzu-world's live stage object. */
  async function build(opts) {
    const T = root.THREE, stage = opts.stage, api = opts.api, group = opts.group, renderer = opts.renderer;
    const layoutData = opts.layout || layout(opts.ctx);
    const loader = opts.loader;
    const assetUrl = opts.assetUrl || (n => n);
    const stats = { assets: 0, bytes: 0, instances: 0, chunks: 0, meshes: 0, triangles: 0, cliffs: layoutData.cliffs.length };
    const species = new Map();          // id → { lods: [{ parts: [{geo, mat, foliage}], h }] , spec }
    const owned = { geometries: new Set(), materials: new Set(), textures: new Set(), renderTargets: new Set() };
    const meshes = [];                  // resident chunk meshes
    const need = new Set();
    for (const s of layoutData.species) if (s.instances.length) need.add(s.id);
    for (const h of layoutData.heroes) need.add(h.asset);

    const byId = new Map(layoutData.species.map(s => [s.id, s]));

    async function loadSpecies(id) {
      const rec = byId.get(id);
      const hero = layoutData.heroes.find(h => h.asset === id);
      const spec = rec ? rec.spec : { id, height: hero ? [hero.height, hero.height] : [1, 1], layer: 'canopy', sway: 1 };
      const lods = [];
      let lod0Scene = null, lod0Box = null, lod0Size = null;
      for (let n = 0; n < 4; n++) {
        const file = 'assets/abzu/a1/' + id + (n ? '.l' + n : '') + '.glb';
        let gltf;
        try { gltf = await loader.loadAsync(assetUrl(file)); }
        catch (error) { if (n === 0) { console.warn('[A1 forest] missing', id, error); return null; } break; }
        const parts = [];
        const box = new T.Box3().setFromObject(gltf.scene), size = new T.Vector3();
        box.getSize(size);
        if (n === 0) { lod0Scene = gltf.scene; lod0Box = box; lod0Size = size; }
        const lodHeight = Math.max(.05, size.y);
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(o => {
          if (!o.isMesh) return;
          o.geometry.computeBoundingSphere();
          const mat = Array.isArray(o.material) ? o.material[0] : o.material;
          owned.geometries.add(o.geometry); owned.materials.add(mat);
          for (const v of Object.values(mat)) if (v && v.isTexture) owned.textures.add(v);
          parts.push({ geometry: o.geometry, material: mat, matrix: o.matrixWorld.clone(), foliage: isFoliage(mat) });
        });
        lods.push({ parts, height: lodHeight });
        stats.bytes += 0;
        if (n === 0) stats.assets++;
      }
      if (!lods.length) return null;
      // the far canopy is an impostor: the real tree rendered once into a card, so the wood's leaf
      // geometry never reaches the phone at distance. The card keeps the tree's own silhouette and alpha.
      if (renderer && lod0Scene && lod0Box && spec.layer === 'canopy') {
        const imp = makeImpostor(T, renderer, lod0Scene, lod0Box, lod0Size, hero ? 512 : 256, id);
        if (imp) {
          while (lods.length < 4) lods.push(lods[lods.length - 1]);
          lods[3] = { parts: [imp.part], height: imp.height };
          owned.renderTargets.add(imp.rt);
          owned.geometries.add(imp.part.geometry);
          owned.materials.add(imp.part.material);
        }
      }
      // one material per species part, patched once: alpha coverage, no plastic sheen, shared wind
      for (const lod of lods) for (const part of lod.parts) {
        const m = part.material;
        if (m.userData.a1) continue;
        m.userData.a1 = true;
        if (m.alphaTest === 0) m.alphaTest = m.transparent ? .35 : 0;
        m.transparent = false;
        m.depthWrite = true;
        m.roughness = Math.max(.68, m.roughness === undefined ? 1 : m.roughness);
        m.metalness = 0;
        m.side = T.DoubleSide;
        if (m.map) m.map.anisotropy = 4;
        if (part.foliage) {
          windPatch(T, m, {
            key: id, height: lod.height,
            sway: (spec.layer === 'canopy' ? 1.5 : spec.layer === 'under' ? 1.1 : 1.35),
            flutter: spec.layer === 'canopy' ? 1.0 : 1.4
          });
        }
      }
      return { id, lods, spec, hero, height: lods[0].height };
    }

    const ids = [...need];
    for (let i = 0; i < ids.length; i++) {
      const rec = await loadSpecies(ids[i]);
      if (rec) species.set(ids[i], rec);
      if (i % 3 === 2) await new Promise(res => setTimeout(res, 0));
    }

    // ------------------------------------------------------------------ chunks
    const CH = 90;
    const chunks = new Map();
    const chunkOf = (x, z) => Math.floor((x - (opts.bounds.x0)) / CH) + ':' + Math.floor((z - (opts.bounds.z0)) / CH);
    const put = (list, it) => {
      const key = chunkOf(it.x, it.z);
      let c = list.get(key);
      if (!c) list.set(key, c = []);
      c.push(it);
    };
    const heroChunks = new Map(), speciesChunks = new Map();
    for (const h of layoutData.heroes) put(heroChunks, h);
    for (const s of layoutData.species) for (const it of s.instances) put(speciesChunks, { id: s.id, x: it.x, z: it.z, it });

    function buildChunk(key, level, focus) {
      const drop = [...meshes].filter(m => m.userData.chunk === key);
      for (const m of drop) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); meshes.splice(meshes.indexOf(m), 1); }
      const created = [];
      const add = (geo, mat, matrices, shadow) => {
        if (!matrices.length) return;
        const im = new T.InstancedMesh(geo, mat, matrices.length);
        const o = new T.Object3D();
        matrices.forEach((it, n) => {
          o.position.set(it.px, it.py, it.pz);
          o.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ');
          o.scale.set(it.sx, it.sy, it.sz);
          o.updateMatrix();
          im.setMatrixAt(n, o.matrix);
        });
        im.instanceMatrix.needsUpdate = true;
        im.name = 'ABZU_A1_' + key;
        im.castShadow = shadow;
        im.receiveShadow = true;
        im.frustumCulled = true;
        im.matrixAutoUpdate = false;
        im.computeBoundingSphere();
        im.userData.chunk = key;
        group.add(im);
        created.push(im);
        return im;
      };
      // heroes
      for (const [hkey, heroes] of heroChunks) {
        if (hkey !== key) continue;
        for (const h of heroes) {
          const rec = species.get(h.asset);
          if (!rec) continue;
          const lod = rec.lods[Math.min(level, rec.lods.length - 1)];
          const s = h.height / Math.max(.05, lod.height);
          for (const part of lod.parts) {
            add(part.geometry, part.material, [{ px: h.x, py: h.y - h.sink, pz: h.z, ry: h.yaw, sx: s, sy: s, sz: s }], level === 0);
          }
          stats.instances++;
        }
      }
      // the wood and its layers: one instanced draw per species in this chunk
      for (const [skey, bucket] of speciesChunks) {
        if (skey !== key) continue;
        const bySpecies = new Map();
        for (const w of bucket) { let l = bySpecies.get(w.id); if (!l) bySpecies.set(w.id, l = []); l.push(w.it); }
        for (const [id, all] of bySpecies) {
          const rec = species.get(id);
          if (!rec) continue;
          let list = all;
          // adaptive density at distance: the smallest growth is thinned in the far LODs
          if (level > 0 && rec.spec.layer === 'floor') list = list.filter((it, n) => (it.variant % 3) !== 0 || level === 1);
          if (!list.length) continue;
          const lod = rec.lods[Math.min(level, rec.lods.length - 1)];
          for (const part of lod.parts) {
            const mats = list.map(it => {
              const s = it.height / Math.max(.05, rec.height);
              return {
                px: it.x, py: it.y - (it.sink || .05) * s, pz: it.z, ry: it.yaw,
                rx: it.tilt || 0, rz: (it.variant % 7 - 3) * .008,
                sx: s, sy: s, sz: s
              };
            });
            add(part.geometry, part.material, mats, level === 0 && rec.spec.layer !== 'floor');
          }
          stats.instances += list.length;
        }
      }
      // cliffs
      for (const c of layoutData.cliffs) {
        if (chunkOf(c.x, c.z) !== key) continue;
        const kit = opts.kitMeshes && opts.kitMeshes.get(c.id);
        if (!kit) continue;
        const geom = kit[Math.min(level, kit.length - 1)];
        const mesh = new T.Mesh(geom.geometry, geom.material);
        const s = c.height / Math.max(.1, geom.height);
        if (!geom.geometry.boundingBox) geom.geometry.computeBoundingBox();
        const minY = geom.geometry.boundingBox ? geom.geometry.boundingBox.min.y : 0;
        mesh.position.set(c.x, c.y - c.sink - minY * s, c.z);
        mesh.rotation.y = c.yaw;
        mesh.scale.set(s, s, s);
        mesh.castShadow = level === 0; mesh.receiveShadow = true;
        mesh.name = 'ABZU_A1_Cliff_' + c.id;
        mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        mesh.userData.chunk = key;
        group.add(mesh); created.push(mesh);
        stats.meshes++;
      }
      meshes.push(...created);
      stats.meshes = meshes.length;
      return created.length;
    }

    const bounds = opts.bounds;
    for (const key of new Set([...heroChunks.keys(), ...speciesChunks.keys(), ...layoutData.cliffs.map(c => chunkOf(c.x, c.z))])) chunks.set(key, -1);

    function update(focus, dt) {
      WIND.time.value += Math.min(dt || 0, .05);
      const R = opts.radius || 120;
      for (const key of chunks.keys()) {
        const [ci, cj] = key.split(':').map(Number);
        const cx = bounds.x0 + (ci + .5) * CH, cz = bounds.z0 + (cj + .5) * CH;
        const d = Math.hypot(cx - focus[0], cz - focus[1]);
        const want = d > R + 60 ? -1 : d > R * .14 ? 3 : d > R * .08 ? 2 : d > R * .04 ? 1 : 0;
        if (want !== chunks.get(key)) {
          if (want === -1) {
            for (const m of [...meshes]) if (m.userData.chunk === key) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); meshes.splice(meshes.indexOf(m), 1); }
          } else buildChunk(key, want, focus);
          chunks.set(key, want);
        }
      }
      stats.meshes = meshes.length;
    }

    return {
      layout: layoutData, species, stats, chunks, update,
      get meshes() { return meshes; },
      colliders() {
        const out = [];
        for (const h of layoutData.heroes) out.push({ x: h.x, z: h.z, r: .62 * (h.height / 20), y0: h.y - 1.5, y1: h.y + h.height, tag: 'hero trunk' });
        for (const s of layoutData.species) {
          if (s.layer === 'canopy' || s.spec.collider) for (const it of s.instances) {
            const rr = s.layer === 'canopy' ? (s.spec.collider || .5) * (it.height / 13) : s.spec.collider * (it.height / 1.2);
            out.push({ x: it.x, z: it.z, r: Math.max(.28, rr), y0: it.y - 1, y1: it.y + (s.layer === 'canopy' ? it.height : it.height * .8), tag: s.id });
          }
        }
        for (const c of layoutData.cliffs) out.push({ x: c.x, z: c.z, r: 1.6 * c.scale, y0: c.y - c.sink, y1: c.y + c.height * .6, tag: 'cliff' });
        return out;
      },
      setWindDir(v) { WIND.dir.value = v; },
      dispose() {
        for (const m of meshes) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); }
        meshes.length = 0;
        for (const g of owned.geometries) g.dispose();
        for (const m of owned.materials) m.dispose();
        for (const t of owned.textures) t.dispose();
        for (const rt of owned.renderTargets) rt.dispose();
      }
    };
  }

  root.SinAbzuA1Forest = { SEED, HEROES, SPECIES, WIND, buildMasks, canopyField, layout, build, windPatch, isFoliage };
  if (typeof module === 'object' && module.exports) module.exports = root.SinAbzuA1Forest;
})(typeof window !== 'undefined' ? window : globalThis);
