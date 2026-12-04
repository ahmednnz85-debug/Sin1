/* Irkalla — U3 Hubur River: the river corridor between the moorings A and E (since the compaction of phase 02:
   ~0.9 km — mooring A's reach, the island lake of basin B, its north mouth, the reach at E — and the outlet gorge).
   ---------------------------------------------------------------------------------------------
   The plan stays as irkalla-world.js makes it (the A ↔ E route, the U2 / U4 connections, the collision grid):
   this district dresses the shown ground, it moves nothing.
     • ground: the kingdom's shared PBR layer set (irkalla-assets.js) through the terrain's second splat slot over
       the corridor — rock on the faces by geology (the terrain shader), wet sand and gravel on the shores, river
       silt and stones on the bed, compact soil on the landings; the wet band and the bed under the water are
       the terrain shader's (irkalla-terrain.js, fed by the water module);
     • rock: the U2 photogrammetry kit (assets/irkalla/u2/kit, the same scans, shared through the cache) laid
       along the terrain's own contour lines: on the waterline (broken rock partly under water), stacked rows
       of cliff walls up the steep banks (foreground / midground), masses on the crests (the skyline), the
       scanned face of every piece turned down the slope; nothing floats (each base under the lowest ground of
       its footprint), nothing enters the navigation lane (emergent rocks only where the plan bed is over -1 m,
       which the boat never reaches);
     • ruins from the U2 relic and ruin packs, composed after the reference plate from the A mooring: the arch
       and two columns on the far bank downstream, a ruined tower on the near ridge, the lamassu relief at the
       mooring, an inscribed cylinder half sunk in the shallows; a drowned colonnade at basin B's mouth, a drowned
       arch in the mouth's narrows; rubble at E;
     • low river mist over the water along the banks.
   Performance: every kit piece is one instance of one InstancedMesh per (asset, LOD) for the whole corridor,
   culled per instance on the CPU (expanded frustum, recomputed when the camera moved or turned), LOD by
   on-screen size with hysteresis; the mirror pass (irkalla-water.js) draws its own coarse buckets (LOD2/3,
   culled with the mirror camera) on the reflection layer only. Streaming: loaded within LOAD m of the route,
   released past UNLOAD (far-first: the shared kit stays while another district holds it).
   Owner of no registry area: U3_HuburRiver is registered by irkalla-world.js (the chapter's areas).
   Classic script; reads window.THREE inside create(). */
(function (root) {
  'use strict';
  const LOAD = 950, UNLOAD = 1250;
  // the corridor (local metres; z0 > z1): relief, rock rows, crests, emergent stones (the route A → E, its outlet
  // and the banks seen from it)
  const BOX = { x0: -1150, x1: 350, z0: -300, z1: -1500 };
  // the ground layers' splat: the whole kingdom grid (the far banks and the mountains seen from the river are
  // textured rock too, not the greybox); U2's own pair keeps its rectangle
  const SPLAT = { x0: -1200, x1: 600, z0: 0, z1: -2000, cell: 4, fade: 40 };
  // tiles (metres per repeat): the same as U2's (the layer set is one; its tile uniforms are shared)
  const GROUND_TILE = [3.0, 2.2, 2.4, 4.5, 3.4, 2.0], ROCK_TILE = [10, 18, 9, 10, 7, 4.5];
  // the scans (assets/irkalla/u2/kit/kit.json): size w, h, d (m) and the scanned face direction (model x, z)
  const KIT = {
    namaqualand_cliff_02: { size: [20.23, 7.18, 6.59], front: [-0.093, 0.9957] },
    mountainside: { size: [10.21, 10.52, 5.25], front: [0.0758, 0.9971] },
    namaqualand_cliff_01: { size: [8.28, 4.96, 4.39], front: [0.0983, 0.9952] },
    rock_face_01: { size: [4.95, 3.56, 3.83], front: [-0.0438, 0.999] },
    rock_face_02: { size: [2.71, 2.47, 2.13], front: [-0.1322, 0.9912] }
  };
  // contour rows of rock (local heights over the water), and how far from the route each is dressed
  const LEVELS = [0.3, 9, 19, 30, 42, 55, 70, 88];
  const REACH = [320, 300, 300, 320, 340, 380, 420, 460];
  const CREST = { lattice: 46, min: 28, reach: [80, 1000] };
  const PHOTO_PX = [380, 150, 52];          // LOD switch heights in pixels (finer above 1.15 ×, coarser below 0.87 ×)
  const TINT = [1.12, 1.03, 0.92];          // the scans toward the canyon's warm ochre (their albedo is a cool grey-brown)
  // the ground layers graded toward the plate's warm ochre-brown (a unit-luminance tint, linear; strength)
  const GRADE = [1.43, 0.875, 0.52, 0.75];

  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  const rnd = (x, z, k) => hash(Math.round(x * 7) + k * 131, Math.round(z * 7) - k * 71);
  function noise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  // Stripes running down a slope (gullies and buttresses): a jittered lattice of cosine waves across the downhill
  // direction (dx, dz), their phasors blended (after R. S. Johansen's "phacelle" noise). The stripes follow the
  // direction field and wander, with no shear at large coordinates. [-1, 1]: 1 on the ridges (broad), -1 in the
  // gullies (narrow V); faded where the blended phasors cancel.
  function stripes(x, z, dx, dz, L, seed) {
    const tx = -dz, tz = dx, ci = Math.floor(x / L), cj = Math.floor(z / L), K = 2 * Math.PI / L;
    let c = 0, s = 0, ws = 0;
    for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) {
      const i = ci + a, j = cj + b;
      const ox = x - (i + 0.15 + 0.7 * hash(i + seed, j)) * L, oz = z - (j + 0.15 + 0.7 * hash(i, j - seed)) * L;
      const d2 = (ox * ox + oz * oz) / (L * L);
      if (d2 > 2.4) continue;
      const w = Math.exp(-2.4 * d2), ph = (ox * tx + oz * tz) * K + hash(j + 3 * seed, i - seed) * 6.2832;
      c += w * Math.cos(ph); s += w * Math.sin(ph); ws += w;
    }
    const l = Math.hypot(c, s);
    if (l < 1e-6) return 0;
    const t = 1 - Math.abs(Math.atan2(s, c)) / Math.PI;
    return (2 * Math.pow(t, 0.7) - 1) * sstep(0.04, 0.35, l / ws);
  }

  // ---------------------------------------------------------------- the route frame
  function routeFrame(I) {
    const R = I.ROUTE, s0 = R[0].s;
    const at = s => {
      let k = 0; while (k < R.length - 2 && R[k + 1].s - s0 < s) k++;
      const a = R[k], b = R[k + 1], f = clamp((s - (a.s - s0)) / Math.max(1e-6, b.s - a.s), 0, 1);
      const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1;
      // n: the right bank looking downstream (A → E)
      return { x: a.x + tx * f, z: a.z + tz * f, tx: tx / l, tz: tz / l, nx: -tz / l, nz: tx / l, hw: a.hw + (b.hw - a.hw) * f };
    };
    // distance to the route polyline on a 16 m lattice (bilinear), for the dressing reach and streaming
    const C = 16, x0 = BOX.x0 - 400, z0 = BOX.z0 + 400, nx = Math.ceil((BOX.x1 + 400 - x0) / C) + 1, nz = Math.ceil((z0 - BOX.z1 + 400) / C) + 1;
    // nearest route sample per cell, propagated (dead reckoning: two sweeps carry each cell's nearest seed)
    const D = new Float32Array(nx * nz).fill(1e9), SX = new Float32Array(nx * nz), SZ = new Float32Array(nx * nz);
    for (const p of R) {
      const ci = Math.round((p.x - x0) / C), cj = Math.round((z0 - p.z) / C);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const k = j * nx + i, d = Math.hypot(x0 + i * C - p.x, z0 - j * C - p.z);
        if (d < D[k]) { D[k] = d; SX[k] = p.x; SZ[k] = p.z; }
      }
    }
    const try_ = (k, q, x, z) => { if (D[q] >= 1e9) return; const d = Math.hypot(x - SX[q], z - SZ[q]); if (d < D[k]) { D[k] = d; SX[k] = SX[q]; SZ[k] = SZ[q]; } };
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i, x = x0 + i * C, z = z0 - j * C;
        if (i > 0) try_(k, k - 1, x, z);
        if (j > 0) { try_(k, k - nx, x, z); if (i > 0) try_(k, k - nx - 1, x, z); if (i < nx - 1) try_(k, k - nx + 1, x, z); }
      }
      for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i, x = x0 + i * C, z = z0 - j * C;
        if (i < nx - 1) try_(k, k + 1, x, z);
        if (j < nz - 1) { try_(k, k + nx, x, z); if (i < nx - 1) try_(k, k + nx + 1, x, z); if (i > 0) try_(k, k + nx - 1, x, z); }
      }
    }
    const dist = (x, z) => {
      const gx = (x - x0) / C, gz = (z0 - z) / C;
      if (gx < 0 || gz < 0 || gx >= nx - 1 || gz >= nz - 1) return 9999;
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * nx + i;
      return (D[o] * (1 - fx) + D[o + 1] * fx) * (1 - fz) + (D[o + nx] * (1 - fx) + D[o + nx + 1] * fx) * fz;
    };
    return { at, dist, length: R[R.length - 1].s - s0 };
  }

  // ---------------------------------------------------------------- contour lines (marching squares, 4 m)
  // Segment midpoints of the iso-line H = level over the corridor, with the horizontal gradient there.
  function contour(I, grid, level, keep) {
    const W = I.WORLD, cell = W.cell, nx = grid.nx, h = grid.h, out = [];
    const i0 = Math.max(0, Math.floor((BOX.x0 - W.minX) / cell)), i1 = Math.min(nx - 2, Math.ceil((BOX.x1 - W.minX) / cell));
    const j0 = Math.max(0, Math.floor(-BOX.z0 / cell)), j1 = Math.min(grid.nz - 2, Math.ceil(-BOX.z1 / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const a = h[j * nx + i] - level, b = h[j * nx + i + 1] - level, c = h[(j + 1) * nx + i] - level, d = h[(j + 1) * nx + i + 1] - level;
      const mn = Math.min(a, b, c, d), mx = Math.max(a, b, c, d);
      if (mn > 0 || mx < 0) continue;
      // crossing points on the four cell edges, their mean = the segment's middle (one point per cell)
      let sx = 0, sz = 0, n = 0;
      const edge = (p, q, x0, z0, x1, z1) => { if ((p < 0) !== (q < 0)) { const t = p / (p - q); sx += x0 + (x1 - x0) * t; sz += z0 + (z1 - z0) * t; n++; } };
      edge(a, b, 0, 0, 1, 0); edge(c, d, 0, 1, 1, 1); edge(a, c, 0, 0, 0, 1); edge(b, d, 1, 0, 1, 1);
      if (!n) continue;
      const x = W.minX + (i + sx / n) * cell, z = -(j + sz / n) * cell;
      const gx = ((b - a) + (d - c)) / (2 * cell), gz = -((c - a) + (d - b)) / (2 * cell), g = Math.hypot(gx, gz);
      if (g < 1e-3 || !keep(x, z)) continue;
      out.push({ x, z, g, dx: -gx / g, dz: -gz / g });      // d: downhill (toward the water)
    }
    return out;
  }

  // ---------------------------------------------------------------- relief: the corridor's ground, reshaped
  // The plan's highland is smooth (ridged noise at 190 m) and its gorge walls drop 30–60 m between two 4 m cells
  // (saw-toothed crests, mirrored as stair steps in the water). The ground is reshaped in place — the grid is
  // what is drawn, walked, collided with and what the water's depth reads — never where anyone walks (the
  // open shapes and their margins), never in the navigation lane, never at the moorings:
  //   • rock beds: the slopes terraced in tilted beds 6–9 m high (benches and risers), as the plate's ledges;
  //   • crests: ridged relief over the high ground (sharp ridges and gullies), stronger away from the water;
  //   • the shore: the waterline wanders (coves, points), and a rocky shelf runs under the water at the foot of
  //     the banks (shallows near the banks, deep water mid-river);
  //   • the walls: no face steeper than ~2.1 : 1 (exact lower envelope, two chamfer sweeps): the crests recede
  //     into steep slopes instead of 4 m steps; the scans then cover the faces from base to summit.
  // Returns the per-cell change (for the tests and the stats) and the walkable mask it respected.
  function relief(I, grid, F, opts = {}) {
    const W = I.WORLD, cell = W.cell, nx = grid.nx, h = grid.h;
    const i0 = Math.max(1, Math.floor((BOX.x0 - 120 - W.minX) / cell)), i1 = Math.min(nx - 2, Math.ceil((BOX.x1 + 120 - W.minX) / cell));
    const j0 = Math.max(1, Math.floor(-(BOX.z0 + 60) / cell)), j1 = Math.min(grid.nz - 2, Math.ceil(-(BOX.z1 - 120) / cell));
    const RW = i1 - i0 + 1, RH = j1 - j0 + 1, N = RW * RH;
    const X = i => W.minX + (i0 + i) * cell, Z = j => -(j0 + j) * cell, G = (i, j) => (j0 + j) * nx + i0 + i;
    const h0 = new Float32Array(N), keep = new Float32Array(N), lane = new Uint8Array(N);
    const moorings = I.PLAN.landmarks.moorings;
    // the walkable design (openness) on an 8 m lattice, its maximum over each cell's corners (conservative)
    const OW = Math.ceil(RW / 2) + 1, OH = Math.ceil(RH / 2) + 1, OP = new Float32Array(OW * OH);
    for (let b = 0; b < OH; b++) for (let a = 0; a < OW; a++) OP[b * OW + a] = F.dist(X(a * 2), Z(b * 2)) > 950 ? 0 : I.opennessAt(X(a * 2), Z(b * 2));
    const openAt = (i, j) => { const a = i >> 1, b = j >> 1, a1 = Math.min(OW - 1, a + 1), b1 = Math.min(OH - 1, b + 1);
      return Math.max(OP[b * OW + a], OP[b * OW + a1], OP[b1 * OW + a], OP[b1 * OW + a1]); };
    // the U2 scans' ground: bucketed (64 m) circles
    const AB = new Map();
    for (const c of opts.avoid || []) for (let a = Math.floor((c[0] - c[2] - 30) / 64); a <= Math.floor((c[0] + c[2] + 30) / 64); a++)
      for (let b = Math.floor((c[1] - c[2] - 30) / 64); b <= Math.floor((c[1] + c[2] + 30) / 64); b++) { const key = a * 4096 + b; if (!AB.has(key)) AB.set(key, []); AB.get(key).push(c); }
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = j * RW + i, x = X(i), z = Z(j);
      h0[k] = h[G(i, j)];
      const dR = F.dist(x, z);
      if (dR > 900) continue;
      // walkable design (open shapes and their margins), the U2 scans' ground, the moorings: untouched
      const op = openAt(i, j);
      if (op > 0.004) continue;
      let w = 1 - sstep(700, 900, dR);
      for (const m of moorings) w *= sstep(40, 70, Math.hypot(x - m.b.cx, z - m.b.cz));
      const near = AB.get(Math.floor(x / 64) * 4096 + Math.floor(z / 64));
      if (near) for (const [ax, az, ar] of near) { const d = Math.hypot(x - ax, z - az); if (d < ar + 30) w *= sstep(ar, ar + 30, d); }
      keep[k] = w;
      // the lane: the route's channel (the boat's water, kept as the plan made it)
      if (h0[k] < 0) { const r = I.riverAt(x, z); lane[k] = (dR < Math.max(14, (r.seg >= 0 ? r.hw : 40) * 0.72)) ? 1 : 0; }
    }
    // distances: land cells to the water, water cells to the land (chamfer, metres)
    const dW = new Float32Array(N), dL = new Float32Array(N), a1 = cell, a2 = cell * Math.SQRT2;
    for (let k = 0; k < N; k++) { dW[k] = h0[k] < 0 ? 0 : 1e6; dL[k] = h0[k] >= 0 ? 0 : 1e6; }
    for (const D of [dW, dL]) {
      for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
        const k = j * RW + i; let d = D[k];
        if (i > 0) d = Math.min(d, D[k - 1] + a1);
        if (j > 0) { d = Math.min(d, D[k - RW] + a1); if (i > 0) d = Math.min(d, D[k - RW - 1] + a2); if (i < RW - 1) d = Math.min(d, D[k - RW + 1] + a2); }
        D[k] = d;
      }
      for (let j = RH - 1; j >= 0; j--) for (let i = RW - 1; i >= 0; i--) {
        const k = j * RW + i; let d = D[k];
        if (i < RW - 1) d = Math.min(d, D[k + 1] + a1);
        if (j < RH - 1) { d = Math.min(d, D[k + RW] + a1); if (i < RW - 1) d = Math.min(d, D[k + RW + 1] + a2); if (i > 0) d = Math.min(d, D[k + RW - 1] + a2); }
        D[k] = d;
      }
    }
    const ridgedN = (x, z) => { const r = 1 - Math.abs(2 * noise(x, z) - 1); return r * r; };
    // lower envelope h'(p) = min over q (h(q) + s(p) · |pq|): exact with two chamfer sweeps (no face steeper than s)
    const envelope = (src, s) => {
      const env = Float32Array.from(src);
      const relax = (k, q, d) => { const v = env[q] + s[k] * d; if (v < env[k]) env[k] = v; };
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
          const k = j * RW + i;
          if (i > 0) relax(k, k - 1, a1);
          if (j > 0) { relax(k, k - RW, a1); if (i > 0) relax(k, k - RW - 1, a2); if (i < RW - 1) relax(k, k - RW + 1, a2); }
        }
        for (let j = RH - 1; j >= 0; j--) for (let i = RW - 1; i >= 0; i--) {
          const k = j * RW + i;
          if (i < RW - 1) relax(k, k + 1, a1);
          if (j < RH - 1) { relax(k, k + RW, a1); if (i < RW - 1) relax(k, k + RW + 1, a2); if (i > 0) relax(k, k + RW - 1, a2); }
        }
      }
      return env;
    };
    // 1 — the base: the waterline wanders (coves and points over 20–60 m); the rocky shelf under the water at the
    // foot of the banks (shallows 4–14 m wide, then the plan's own deep bed)
    const base = Float32Array.from(h0);
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = j * RW + i, w = keep[k], x = X(i), z = Z(j);
      if (w <= 0) continue;
      let y = h0[k];
      if (y >= 0) {
        const wig = (noise(x / 23 + 4.1, z / 23 - 2.7) - 0.5) * 2.6 + (noise(x / 61, z / 61) - 0.5) * 2.4;
        y += wig * (1 - sstep(2, 9, y)) * w;
      } else if (!lane[k]) {
        const dl = dL[k], width = 5 + 9 * noise(x / 37, z / 37);
        const shelf = -0.35 - 0.9 * noise(x / 9 + 1.3, z / 9) - Math.max(0, dl - width) * 0.9 - dl * 0.08;
        if (shelf > y) y += (shelf - y) * w;
      }
      base[k] = y;
    }
    // 2 — the walls: the plan's gorge faces drop 30–60 m between two cells; the crests recede into steep faces
    const S1 = new Float32Array(N);
    // steep spurs and gentler bays along the walls (100–150 m): the wall line wanders by tens of metres
    for (let k = 0; k < N; k++) { const x = X(k % RW), z = Z(Math.floor(k / RW));
      S1[k] = 1.2 + 1.9 * sstep(0.28, 0.72, noise(x / 125 + 0.7, z / 125 - 3.1)) + 0.35 * noise(x / 33, z / 33); }
    const env1 = envelope(base, S1);
    const shape = new Float32Array(N);
    for (let k = 0; k < N; k++) shape[k] = base[k] + (env1[k] - base[k]) * (h0[k] >= 0 ? keep[k] : 0);
    // 3 — the faces' downhill direction, smoothed over ~40 m (summed-area box), and their steepness
    const GX = new Float64Array((RW + 1) * (RH + 1)), GZ = new Float64Array((RW + 1) * (RH + 1)), R1 = RW + 1;
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = j * RW + i, il = Math.max(0, i - 1), ir = Math.min(RW - 1, i + 1), jt = Math.max(0, j - 1), jb = Math.min(RH - 1, j + 1);
      const gx = (shape[j * RW + ir] - shape[j * RW + il]) / ((ir - il) * cell), gz = -(shape[jb * RW + i] - shape[jt * RW + i]) / ((jb - jt) * cell);
      const o = (j + 1) * R1 + i + 1;
      GX[o] = gx + GX[o - 1] + GX[o - R1] - GX[o - R1 - 1]; GZ[o] = gz + GZ[o - 1] + GZ[o - R1] - GZ[o - R1 - 1];
    }
    const box = (A, i, j, r) => { const a = Math.max(0, i - r), b = Math.max(0, j - r), c = Math.min(RW, i + r + 1), d = Math.min(RH, j + r + 1);
      return (A[d * R1 + c] - A[b * R1 + c] - A[d * R1 + a] + A[b * R1 + a]) / ((c - a) * (d - b)); };
    // 4 — the rock: buttresses and gullies down the faces (two octaves of stripes that follow the slope), tilted
    // beds (ledges), and ridged crests over the high ground; cut into the faces (erosion takes, never adds)
    const out = Float32Array.from(shape);
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = j * RW + i, w = keep[k], x = X(i), z = Z(j);
      let y = shape[k];
      if (w <= 0 || h0[k] < 0) continue;
      const gx = box(GX, i, j, 5), gz = box(GZ, i, j, 5), g = Math.hypot(gx, gz);
      const face = sstep(0.32, 0.95, g) * sstep(0.5, 6, y);
      if (face > 0.001 && g > 1e-3) {
        const dx = -gx / g, dz = -gz / g;                              // downhill
        const L1 = 30 + 18 * noise(x / 190 + 2.3, z / 190), A1 = clamp(y * 0.26, 2.5, 17) * (0.7 + 0.6 * noise(x / 70, z / 70 + 5));
        const s1 = stripes(x, z, dx, dz, L1, 11), s2 = stripes(x, z, dx, dz, L1 / 2.5, 23);
        y += ((s1 - 1) * 0.5 * A1 + (s2 - 1) * 0.5 * A1 * 0.4) * face * w;
      }
      // the beds: tilted ledges on the faces (a gentle dip across the canyon)
      const T = 7.5 + 2.5 * noise(x / 310, z / 310);
      const tilt = (x * 0.021 - z * 0.013) + 9 * (noise(x / 420 + 7, z / 420) - 0.5);
      const q = (y + tilt) / T, kq = Math.floor(q), f = q - kq;
      const stp = f < 0.45 ? 0.18 * f / 0.45 : 0.18 + 0.82 * sstep(0.45, 1, f);
      y += ((kq + stp) * T - tilt - y) * sstep(0.3, 0.8, g) * sstep(5, 14, y) * 0.55 * w;
      // crests: ridged relief over the high ground, growing away from the water
      const hi = sstep(18, 55, h0[k]) * sstep(30, 110, dW[k]);
      y += (ridgedN(x / 105, z / 105) * 22 + ridgedN(x / 41 + 3, z / 41 - 8) * 7 - 11) * hi * w;
      out[k] = Math.max(y, Math.min(shape[k], -0.6));                  // a gully at the waterline: a cove, not a hole
    }
    // 5 — the cuts bounded (no 4 m steps along a gully's walls)
    const S2 = new Float32Array(N).fill(2.6);
    const env = envelope(out, S2);
    let moved = 0, maxCut = 0;
    for (let j = 0; j < RH; j++) for (let i = 0; i < RW; i++) {
      const k = j * RW + i, w = keep[k];
      if (w <= 0) continue;
      const y = out[k] + (env[k] - out[k]) * (h0[k] >= 0 ? w : 0);
      const g = G(i, j);
      if (Math.abs(y - h[g]) > 0.01) { moved++; maxCut = Math.max(maxCut, h0[k] - y); }
      h[g] = y;
    }
    return { cells: N, moved, maxCut: Math.round(maxCut), box: { i0, j0, RW, RH }, keep, lane };
  }

  // ---------------------------------------------------------------- carve: the scans become the bank's surface
  // Under each rock piece the ground is lowered toward the lower part of the piece (its front a quarter up, its
  // back a little over half), faded at the footprint's edges: the scanned faces stand clear of the slope. The
  // overlapping rows merge into one carved face. Only the sculpted (unwalkable) cells, never below 0.35 m (no
  // new water: the river's depth field, the boat's lane and the shore stay as they were).
  function carve(I, grid, pieces, rel) {
    const W = I.WORLD, cell = W.cell, nx = grid.nx, h = grid.h, b = rel.box, N = b.RW * b.RH;
    // per cell (corridor box): the carve's depth, and a floor (a piece's base stays in its ground)
    const D = new Float32Array(N), floor = new Float32Array(N).fill(-Infinity);
    for (const p of pieces) {
      if (p.kind === 'boulder' || p.kind === 'outcrop') continue;
      const hw = p.w * 0.5, hd = p.d * 0.5, rx = p.fz, rz = -p.fx, R = Math.hypot(hw, hd);
      const i0 = Math.floor((p.cx - R - W.minX) / cell), i1 = Math.ceil((p.cx + R - W.minX) / cell);
      const j0 = Math.floor(-(p.cz + R) / cell), j1 = Math.ceil(-(p.cz - R) / cell);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const bi = i - b.i0, bj = j - b.j0;
        if (bi < 0 || bj < 0 || bi >= b.RW || bj >= b.RH) continue;
        const k = bj * b.RW + bi, kw = rel.keep[k];
        const x = W.minX + i * cell, z = -j * cell, ox = x - p.cx, oz = z - p.cz;
        const u = (ox * rx + oz * rz) / hw, v = (ox * p.fx + oz * p.fz) / hd;     // v: +1 at the front
        if (Math.abs(u) < 0.6 && Math.abs(v) < 0.6) floor[k] = Math.max(floor[k], p.y + p.h * 0.06);
        if (kw <= 0) continue;
        // the crests: their front only (the skyline behind them stays the summit's own ground)
        const back = p.kind === 'crest' ? sstep(-0.1, 0.3, v) : 1;
        const wgt = (1 - sstep(0.72, 1.0, Math.abs(u))) * (1 - sstep(0.75, 1.0, Math.abs(v))) * back * kw;
        if (wgt <= 0) continue;
        const g = j * nx + i, tgt = p.y + p.h * (0.25 + 0.32 * (1 - v) * 0.5);
        D[k] = Math.max(D[k], Math.min(Math.max(0, h[g] - tgt), p.h * 0.6) * wgt);
      }
    }
    // the depth softened (two 5 × 5 box passes): no wall where a carve ends outside a scan
    const T2 = new Float32Array(N);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < b.RH; j++) for (let i = 0; i < b.RW; i++) {
        let sum = 0, n = 0;
        for (let a = -2; a <= 2; a++) { const ii = i + a; if (ii >= 0 && ii < b.RW) { sum += D[j * b.RW + ii]; n++; } }
        T2[j * b.RW + i] = sum / n;
      }
      for (let j = 0; j < b.RH; j++) for (let i = 0; i < b.RW; i++) {
        let sum = 0, n = 0;
        for (let a = -2; a <= 2; a++) { const jj = j + a; if (jj >= 0 && jj < b.RH) { sum += T2[jj * b.RW + i]; n++; } }
        D[j * b.RW + i] = Math.max(D[j * b.RW + i] * 0.6, sum / n);
      }
    }
    let cells = 0, depth = 0;
    const mask = new Uint8Array(N);                       // carved cells: under the scans (the tests' visible ground excludes them)
    for (let bj = 0; bj < b.RH; bj++) for (let bi = 0; bi < b.RW; bi++) {
      const k = bj * b.RW + bi;
      if (D[k] <= 0.01 || rel.keep[k] <= 0) continue;
      const g = (b.j0 + bj) * nx + b.i0 + bi, was = h[g];
      if (was <= 0.35) continue;
      const ny = Math.max(was - D[k] * rel.keep[k], 0.35, Math.min(was, floor[k]));
      if (ny < was - 0.01) { h[g] = ny; cells++; depth = Math.max(depth, was - ny); mask[k] = 1; }
    }
    return { cells, depth: Math.round(depth), mask };
  }

  // ---------------------------------------------------------------- the plan (data only; node-testable)
  function plan(I, grid, opts = {}) {
    const H = (x, z) => I.sampleGrid(grid, x, z);
    const F = routeFrame(I);
    const avoid = (opts.avoid || []).map(p => [p.cx ?? p.x, p.cz ?? p.z, Math.max(10, (p.h || 10) * 0.45)]);
    // the ground first (once per grid): everything below is laid on the reshaped surface
    if (!grid.u3Relief && opts.relief !== false) grid.u3Relief = relief(I, grid, F, { avoid });
    const moorings = I.PLAN.landmarks.moorings.filter(m => m.kind === 'main');
    const nearDock = (x, z, r) => moorings.some(m => Math.hypot(x - m.b.cx, z - m.b.cz) < r);
    const open = (x, z) => I.opennessAt(x, z);
    const pieces = [], colliders = [], keepOff = [];
    const excludes = opts.excludes || (() => false);
    // spatial spacing per row (greedy, deterministic)
    const taken = new Map();
    const key = (x, z) => Math.floor(x / 24) * 8192 + Math.floor(z / 24);
    const free = (x, z, r, group) => {
      const gi = Math.floor(x / 24), gj = Math.floor(z / 24), span = Math.ceil(r / 24) + 1;
      for (let a = gi - span; a <= gi + span; a++) for (let b = gj - span; b <= gj + span; b++) {
        const list = taken.get(a * 8192 + b); if (!list) continue;
        for (const q of list) if (q.group === group && Math.hypot(q.x - x, q.z - z) < Math.max(r, q.r)) return false;
      }
      return true;
    };
    const take = (x, z, r, group) => { const k = key(x, z); if (!taken.has(k)) taken.set(k, []); taken.get(k).push({ x, z, r, group }); };
    // a piece: its scanned face toward (fx, fz), its front at (px, pz), base under the lowest ground of its footprint
    function place(asset, px, pz, fx, fz, s, opt = {}) {
      const K = KIT[asset], [w, hh, d] = K.size, sx = s * (opt.wide || 1), sy = s * (opt.tall || 1), sz = s;
      const back = d * sz * (opt.back ?? 0.38);
      const cx = px - fx * back, cz = pz - fz * back, rx = fz, rz = -fx;            // r: along the face
      if (excludes(cx, cz, .5 * Math.hypot(w * sx, d * sz))) return;
      let low = Infinity;
      for (const [u, v] of [[0, 0], [-0.45, 0.45], [0.45, 0.45], [-0.45, -0.4], [0.45, -0.4], [0, 0.5]]) {
        low = Math.min(low, H(cx + rx * u * w * sx + fx * v * d * sz, cz + rz * u * w * sx + fz * v * d * sz));
      }
      // the skyline masses stay off walkable ground (roads, courts, gates): not their body, not their face's ends
      if (opt.dry && [[0, 0], [-0.45, 0], [0.45, 0], [0, 0.5]].some(([u, v]) =>
        open(cx + rx * u * w * sx + fx * v * d * sz, cz + rz * u * w * sx + fz * v * d * sz) > 0.2) || (opt.dry && open(px, pz) > 0.2)) return;
      const y = Math.min(low, opt.maxBase ?? Infinity) - hh * sy * (opt.sink ?? 0.2);
      const yaw = Math.atan2(fx, fz) - Math.atan2(K.front[0], K.front[1]) + (opt.turn || 0);
      const p = { asset, x: cx, y, z: cz, sx, sy, sz, yaw, fx, fz, d: d * sz, lean: opt.lean ?? -0.06, roll: opt.roll || 0,
        h: hh * sy, w: w * sx, cx, cz, cy: y + hh * sy * 0.5, r: 0.5 * Math.hypot(w * sx, hh * sy, d * sz), kind: opt.kind || 'wall',
        tint: 0.95 + rnd(cx, cz, 9) * 0.08, lod: -1, rlod: -1 };
      pieces.push(p);
      // walkable ground under it (landings, the B shore): simple colliders along the face
      if (open(cx, cz) > 0.2 || open(px, pz) > 0.2) {
        const n = Math.max(1, Math.round(w * sx / (d * sz * 1.4)));
        for (let k = 0; k < n; k++) {
          const u = n === 1 ? 0 : (k / (n - 1) - 0.5) * w * sx * 0.75;
          colliders.push({ x: cx + rx * u, z: cz + rz * u, r: Math.max(0.5, Math.min(w * sx / n, d * sz) * 0.42), y0: y - 1, y1: y + hh * sy, tag: 'u3-rock' });
        }
      }
      return p;
    }
    const nearAvoid = (x, z) => avoid.some(([ax, az, r]) => Math.hypot(x - ax, z - az) < r);
    const reachable = (x, z) => x > I.WORLD.minX + 6 && x < I.WORLD.maxX - 6 && z < -6 && z > I.WORLD.minZ + 6;

    // ---- the ruins and relics (composition from the A mooring, then down the route)
    const A = moorings.find(m => m.id === 'A'), E = moorings.find(m => m.id === 'E');
    const ruins = [], relics = [], blocks = [];
    const yawTo = (vx, vz) => Math.atan2(-vz, vx);                       // local +X toward v (relics, columns)
    const seat = (x, z, r) => Math.min(H(x, z), H(x + r, z), H(x - r, z), H(x, z + r), H(x, z - r));
    const edgeAt = (s, side, level = 0.3) => {
      const f = F.at(s); let d = 0;
      while (d < 260 && H(f.x + f.nx * side * d, f.z + f.nz * side * d) < level) d += 0.5;
      return { x: f.x + f.nx * side * d, z: f.z + f.nz * side * d, ix: f.nx * side, iz: f.nz * side, tx: f.tx, tz: f.tz };
    };
    const ruin = (name, x, z, scale, o = {}) => {
      if (excludes(x,z,(o.rad ?? scale) * 2)) return;
      const y = o.y ?? seat(x, z, o.rad ?? scale) - (o.sink ?? 0.2);
      const r = { name, x, z, y, yaw: o.yaw || 0, tilt: o.tilt || 0, roll: o.roll || 0, scale, sx: o.sx, sy: o.sy, sz: o.sz, pack: o.pack || 'ruins' };
      (o.pack === 'relics' ? relics : ruins).push(r);
      keepOff.push([x, z, (o.rad ?? scale) * 2 + 2]);
      if (o.foundation) r.foundation = o.foundation;
      if (o.collide) {
        r.collider = { x, z, r: o.collide, y0: y - 1, y1: y + (o.height ?? 4 * scale), tag: 'u3-ruin' };
        r.colliderHeight = o.height ?? 4 * scale;
        colliders.push(r.collider);
      }
      return r;
    };
    const block = (kind, x, z, s, yaw, sink = 0.3) => {
      if (excludes(x,z,s)) return;
      const y = seat(x, z, s * 0.6) - s * sink;
      const block = { kind, x, z, y, s, yaw, tint: 0.9 + rnd(x, z, 3) * 0.16 };
      if (open(x, z) > 0.2 && s > 1.1) {
        block.collider = { x, z, r: s * 0.45, y0: y - 1, y1: y + s, tag: 'u3-rubble' };
        colliders.push(block.collider);
      }
      blocks.push(block);
    };
    {
      // the far bank downstream of A: the arch, its face to the river, a shelf of fallen masonry before it
      const e = edgeAt(150, -1), ax = e.x + e.ix * 4.5, az = e.z + e.iz * 4.5;
      const pier = Math.min(H(ax + e.tx * 4.8, az + e.tz * 4.8), H(ax - e.tx * 4.8, az - e.tz * 4.8), H(ax, az));
      ruin('Arch', ax, az, 3.4, { yaw: Math.atan2(-e.ix, -e.iz), rad: 4, y: pier - 0.6 });
      for (const [u, v, s, k] of [[-9, -2.5, 1.6, 'MasonryRubble'], [8, -3, 1.3, 'DrumRubble'], [3, -5, 1.1, 'MasonryRubble'], [-4, -6, 0.9, 'StoneFragment'], [13, -1, 2.2, 'StoneFragment']]) {
        block(k, ax + e.tx * u - e.ix * v, az + e.tz * u - e.iz * v, s, u * 0.37 + v);
      }
      // two columns further down the same bank, one leaning
      for (const [s, inl, name, sc, tilt] of [[196, 3.5, 'ColumnTall', 2.7, 0.03], [207, 2.5, 'ColumnTall', 2.3, -0.12]]) {
        const c = edgeAt(s, -1), x = c.x + c.ix * inl, z = c.z + c.iz * inl;
        ruin(name, x, z, sc, { yaw: yawTo(c.tx, c.tz), tilt, rad: 1.2, y: seat(x, z, 1.2) - 0.7 });
      }
      // the ruined tower on the near ridge (two crossed arches, stretched: a hollow square tower with openings)
      const t = F.at(300); let best = null;
      for (let d = 8; d < 40; d += 2) { const x = t.x + t.nx * (t.hw + d), z = t.z + t.nz * (t.hw + d), y = H(x, z); if (!best || y > best.y) best = { x, z, y }; }
      const ty = seat(best.x, best.z, 4) - 1.2, tyaw = Math.atan2(t.tx, t.tz);
      ruin('Arch', best.x, best.z, 1, { y: ty, yaw: tyaw, foundation: 'near-ridge-tower', sx: 2.2, sy: 4.9, sz: 5.2, rad: 4 });
      ruin('Arch', best.x, best.z, 1, { y: ty, yaw: tyaw + Math.PI / 2, foundation: 'near-ridge-tower', sx: 2.2, sy: 4.9, sz: 5.2, rad: 4 });
      for (const [u, v, s] of [[5, 3, 1.4], [-4, 5, 1.1], [2, -6, 1.6]]) block('MasonryRubble', best.x + u, best.z + v, s, u + v);
      // at the A mooring: the lamassu relief on the shore beside the deck root, upstream (the boat's side, off the
      // descent from U2, which reaches the deck from the east), facing out over the river: the plate's foreground
      const fx = Math.sin(A.yaw), fz = Math.cos(A.yaw), rx = -fz, rz = fx;
      let lx = A.shore[0] - rx * 13 - fx * 5, lz = A.shore[1] - rz * 13 - fz * 5;
      for (let k = 0; k < 30 && H(lx, lz) < 0.35; k++) { lx -= fx * 0.5; lz -= fz * 0.5; }
      ruin('LamassuReliefA', lx, lz, 1.15, { pack: 'relics', yaw: yawTo(fx * 0.55 - rx * 0.8, fz * 0.55 - rz * 0.8), tilt: -0.08, rad: 1.6, sink: 0.55, collide: 1.9, height: 5.5 });
      for (const [u, v, s] of [[2.6, -1.2, 1.3], [-2.2, 1.4, 0.8], [3.4, 2.2, 0.6]]) block('Rubble', lx + rx * u + fx * v, lz + rz * u + fz * v, s, u * 2 + v, 0.35);
      // the inscribed cylinder, lying half sunk in the shallows on the boat's side, and a tablet beside it
      let jx = A.shore[0] - rx * 21 + fx * 9, jz = A.shore[1] - rz * 21 + fz * 9;
      for (let k = 0; k < 40 && H(jx, jz) > -0.45; k++) { jx += fx * 0.5; jz += fz * 0.5; }
      for (let k = 0; k < 40 && H(jx, jz) < -0.95; k++) { jx -= fx * 0.5; jz -= fz * 0.5; }
      ruin('InscribedJar', jx, jz, 1.7, { pack: 'relics', y: H(jx, jz) - 0.15 + 0.0, yaw: yawTo(rx * 0.8 + fx * 0.6, rz * 0.8 + fz * 0.6), roll: Math.PI / 2 - 0.12, rad: 1.6 });
      const tx = jx - fx * 3.5 - rx * 2.5, tz = jz - fz * 3.5 - rz * 2.5;
      ruin('CuneiformTablet', tx, tz, 0.9, { pack: 'relics', yaw: yawTo(fx, fz), tilt: 0.42, roll: 0.2, rad: 1, y: Math.min(H(tx, tz), -0.2) - 0.45 });
      // sunken masonry along the crossing: a drowned colonnade on the shelf where the route leaves basin B (its left,
      // north-west shore), a drowned arch on the right bank of the mouth's narrows
      const sunk = (s, side, name, scale, o = {}) => {
        const c = edgeAt(s, side, -0.6), x = c.x - c.ix * (o.out || 3), z = c.z - c.iz * (o.out || 3);
        return ruin(name, x, z, scale, { yaw: o.face ? Math.atan2(-c.ix, -c.iz) : yawTo(c.tx, c.tz), tilt: o.tilt || 0, roll: o.roll || 0, rad: 1.5,
          y: o.y ?? (H(x, z) + (o.lift || 0)) });
      };
      sunk(486, -1, 'ColumnTall', 2.4, { lift: -0.6, tilt: 0.16 });
      sunk(498, -1, 'ColumnTall', 2.2, { lift: -0.5, tilt: -0.05 });
      sunk(512, -1, 'DrumRubble', 1.6, { lift: -0.4, out: 1.5 });
      sunk(610, 1, 'Arch', 3.0, { face: true, lift: -0.9, out: 4 });
      // E: a fallen column on the landing and rubble on the shore
      const gx = Math.sin(E.yaw), gz = Math.cos(E.yaw), qx = -gz, qz = gx;
      const cx = E.shore[0] - qx * 11 - gx * 6, cz = E.shore[1] - qz * 11 - gz * 6;
      ruin('ColumnTall', cx, cz, 1.6, { yaw: yawTo(qx * 0.4 + gx, qz * 0.4 + gz), roll: Math.PI / 2 - 0.05, y: seat(cx, cz, 1.5) + 0.75, rad: 2.8,
        collide: 1.2, height: 1.6 });
      for (const [u, v, s] of [[13, -4, 1.4], [15, 1, 0.9], [-14, 2, 1.2], [9, -8, 0.7]]) block(v > 0 ? 'Rubble' : 'MasonryRubble', E.shore[0] + qx * u + gx * v, E.shore[1] + qz * u + gz * v, s, u + v);
    }
    const nearRuin = (x, z, r) => keepOff.some(([kx, kz, kr]) => Math.hypot(x - kx, z - kz) < kr + r);

    // ---- the rock rows along the contour lines: the bank faces are 20–90 m of rock, so the scans are laid big
    // (cliff walls 45–130 m wide) and overlapping: a continuous skin on the steep faces near the water
    LEVELS.forEach((level, li) => {
      const reach = REACH[li];
      const pts = contour(I, grid, level, (x, z) => F.dist(x, z) < reach && reachable(x, z));
      // deterministic order (hashed), so the spacing does not follow the scan direction
      pts.sort((p, q) => rnd(p.x, p.z, 41 + li) - rnd(q.x, q.z, 41 + li));
      const next = LEVELS[li + 1] ?? level + 30;
      for (const p of pts) {
        const steep = p.g;
        if (nearAvoid(p.x, p.z)) continue;
        const o = open(p.x, p.z);
        const r = (k) => rnd(p.x, p.z, k + li * 10);
        if (li === 0) {
          // the waterline: broken rock walls partly under water; beaches: scattered boulders, the landings kept walkable
          if (nearDock(p.x, p.z, 26) || nearRuin(p.x, p.z, 3)) continue;
          if (steep > 0.5 && o < 0.3) {
            const asset = r(1) < 0.7 ? 'namaqualand_cliff_02' : 'mountainside';
            const s = (asset === 'mountainside' ? 2.0 : 2.4) * (0.85 + r(2) * 0.45), w = KIT[asset].size[0] * s;
            if (!free(p.x, p.z, w * 0.46, 'w0')) continue;
            take(p.x, p.z, w * 0.46, 'w0');
            place(asset, p.x + p.dx * 2.5, p.z + p.dz * 2.5, p.dx, p.dz, s, { sink: 0.34, maxBase: -2.5, back: 0.32, lean: -0.06 - r(3) * 0.08,
              turn: (r(4) - 0.5) * 0.8, wide: 0.95 + r(5) * 0.45, tall: 0.85 + r(7) * 0.4, kind: 'shore' });
          } else if (steep > 0.2) {
            const asset = r(1) < 0.6 ? 'namaqualand_cliff_01' : 'rock_face_01';
            const s = (asset === 'namaqualand_cliff_01' ? 1.5 : 2.0) * (0.8 + r(2) * 0.6), w = KIT[asset].size[0] * s;
            if (o > 0.3 && r(6) < 0.6) continue;                            // the walkable shores stay mostly open
            if (!free(p.x, p.z, w * 0.75 + 3, 'w0')) continue;
            take(p.x, p.z, w * 0.75 + 3, 'w0');
            place(asset, p.x + p.dx * 1.2, p.z + p.dz * 1.2, p.dx, p.dz, s, { sink: 0.38, back: 0.28, lean: (r(3) - 0.5) * 0.2, roll: (r(5) - 0.5) * 0.25, turn: (r(4) - 0.5) * 0.9, kind: 'shore' });
          } else if (o < 0.3 || r(6) < 0.25) {
            const s = 0.7 + r(2) * 0.9, w = 2.7 * s;
            if (!free(p.x, p.z, w + 12, 'w0')) continue;
            take(p.x, p.z, w + 12, 'w0');
            place(r(1) < 0.6 ? 'rock_face_02' : 'rock_face_01', p.x, p.z, p.dx, p.dz, s, { sink: 0.35, back: 0.1, lean: (r(3) - 0.5) * 0.3, roll: (r(5) - 0.5) * 0.4, turn: r(4) * 6.28, kind: 'boulder' });
          }
          continue;
        }
        // up the banks: walls on the faces, outcrops on the steep slopes; the walkable ground and gentle tops stay ground
        if (o > 0.25 || nearRuin(p.x, p.z, 8)) continue;
        if (steep > 0.45) {
          // three scans in turn, each scaled, stretched, turned and leaned its own way; each piece a little up or
          // down its face (the rows do not read as courses of one block)
          const gap = Math.max(14, (next - level) * 1.5), pick = r(1);
          const asset = pick < 0.5 ? 'namaqualand_cliff_02' : pick < 0.8 ? 'mountainside' : 'namaqualand_cliff_01';
          const top = asset === 'mountainside' ? 4.6 : asset === 'namaqualand_cliff_01' ? 7.5 : 6.5;
          const s = clamp(gap / KIT[asset].size[1], 2.2, top) * (0.8 + r(2) * 0.45), w = KIT[asset].size[0] * s;
          const sp = w * 0.5;
          if (!free(p.x, p.z, sp, 'w' + li)) continue;
          take(p.x, p.z, sp, 'w' + li);
          const off = (r(6) - 0.5) * gap * 0.22;                              // along the slope: ± a fifth of the gap in height
          place(asset, p.x - p.dx * off, p.z - p.dz * off, p.dx, p.dz, s, { sink: 0.24, back: 0.45, lean: -0.02 - r(3) * 0.14,
            turn: (r(4) - 0.5) * 0.95, wide: 0.9 + r(5) * 0.5, tall: 0.82 + r(7) * 0.5, roll: (r(8) - 0.5) * 0.16 });
        } else if (steep > 0.24 && li <= 2 && F.dist(p.x, p.z) < 170) {
          // outcrops on the steep slopes near the water only: further up and away, single rocks on a slope read
          // as dots; the reshaped ground carries the rock there (gullies, beds, the rock layers)
          const asset = r(1) < 0.5 ? 'rock_face_01' : 'namaqualand_cliff_01';
          const s = (asset === 'rock_face_01' ? 3.6 : 2.6) * (0.8 + r(2) * 0.5), w = KIT[asset].size[0] * s;
          const sp = w * 1.15 + 6;
          if (!free(p.x, p.z, sp, 'w' + li)) continue;
          take(p.x, p.z, sp, 'w' + li);
          place(asset, p.x, p.z, p.dx, p.dz, s, { sink: 0.32, back: 0.42, lean: (r(3) - 0.6) * 0.2, roll: (r(5) - 0.5) * 0.2, turn: (r(4) - 0.5) * 0.8, kind: 'outcrop' });
        }
      }
    });

    // ---- the skyline: rock masses along the high ground seen from the river (crests and shoulders)
    {
      const L = CREST.lattice;
      for (let x = BOX.x0 - 200; x <= BOX.x1 + 200; x += L) for (let z = BOX.z0 + 100; z >= BOX.z1 - 200; z -= L) {
        const jx = x + (rnd(x, z, 51) - 0.5) * L * 0.8, jz = z + (rnd(x, z, 52) - 0.5) * L * 0.8;
        const dR = F.dist(jx, jz);
        if (dR < CREST.reach[0] || dR > CREST.reach[1] || !reachable(jx, jz) || nearAvoid(jx, jz)) continue;
        const h = H(jx, jz);
        if (h < CREST.min) continue;
        // high ground: no neighbour higher by more than a few metres within 30 m (crests, shoulders, summits)
        let top = true;
        for (let k = 0; k < 8 && top; k++) { const a = k * Math.PI / 4 + 0.3; if (H(jx + Math.sin(a) * 30, jz + Math.cos(a) * 30) > h + 4) top = false; }
        if (!top || open(jx, jz) > 0.1 || rnd(jx, jz, 56) < 0.25) continue;
        // facing the nearest route point (the river)
        let fx = 0, fz = 0, bd = Infinity;
        for (let k = 0; k < I.ROUTE.length; k += 6) { const q = I.ROUTE[k], d = Math.hypot(q.x - jx, q.z - jz); if (d < bd) { bd = d; fx = q.x - jx; fz = q.z - jz; } }
        const l = Math.hypot(fx, fz) || 1; fx /= l; fz /= l;
        const asset = rnd(jx, jz, 53) < 0.55 ? 'mountainside' : 'namaqualand_cliff_02';
        const s = (asset === 'mountainside' ? 3.6 : 3.0) * (1 + sstep(150, 800, dR) * 1.0) * (0.85 + rnd(jx, jz, 54) * 0.4);
        place(asset, jx, jz, fx, fz, s, { sink: 0.28, back: 0.5, lean: -0.04, turn: (rnd(jx, jz, 55) - 0.5) * 1.1, tall: 1 + rnd(jx, jz, 57) * 0.35, kind: 'crest', dry: true });
      }
    }

    // ---- the rock as the surface: the ground is carved under the scans (never where anyone walks, never into
    // the water), so the rows show whole from base to summit instead of their tips through the slope
    if (grid.u3Relief && !grid.u3Carved) grid.u3Carved = carve(I, grid, pieces, grid.u3Relief);

    // ---- emergent rocks in the shallows (plan bed over -1 m: the boat never goes there)
    const emergent = [];
    for (let x = BOX.x0; x <= BOX.x1; x += 7) for (let z = BOX.z0; z >= BOX.z1; z -= 7) {
      const jx = x + (rnd(x, z, 61) - 0.5) * 6, jz = z + (rnd(x, z, 62) - 0.5) * 6;
      const b = H(jx, jz);
      if (b > -0.25 || b < -0.95 || F.dist(jx, jz) > 320 || rnd(jx, jz, 63) > 0.16) continue;
      const s = 0.35 + rnd(jx, jz, 64) * 0.75, rr = s * 1.4;
      if ([[rr, 0], [-rr, 0], [0, rr], [0, -rr]].some(([u, v]) => H(jx + u, jz + v) < -1.0)) continue;
      if (nearDock(jx, jz, 12) || nearRuin(jx, jz, 1) || excludes(jx,jz,rr)) continue;
      emergent.push({ kind: rnd(jx, jz, 65) < 0.5 ? 'JaggedOutcrop' : 'Rubble', x: jx, z: jz, y: b - s * 0.15, s: s * 1.5, yaw: rnd(jx, jz, 66) * 6.283, tint: 0.85 + rnd(jx, jz, 67) * 0.2 });
    }

    // ---- river mist: soft sheets low over the water along the banks
    const mist = [];
    for (let s = 20; s < F.length; s += 46) for (const side of [1, -1]) {
      if (rnd(s, side, 71) < 0.3) continue;
      const e = edgeAt(s, side), back = 6 + rnd(s, side, 72) * 22;
      mist.push([e.x - e.ix * back, e.z - e.iz * back, 60 + rnd(s, side, 73) * 70, 7 + rnd(s, side, 74) * 8]);
    }

    const counts = {};
    for (const p of pieces) counts[p.kind] = (counts[p.kind] || 0) + 1;
    return { pieces, ruins, relics, blocks, emergent, colliders, mist, counts, route: F, H, excludes, relief: grid.u3Relief };
  }

  // Read the actual feet from each rendered level after the cliff carve. An arch's
  // two piers must stand independently; one end touching a cliff cannot support the
  // other in mid-air. Each component of a crossed set shares the same foundation.
  function foundationDrop(T, o, levels, pivot, heightAt) {
    const matrix = new T.Matrix4().compose(new T.Vector3(o.x, o.y, o.z),
      new T.Quaternion().setFromEuler(new T.Euler(o.tilt || 0, o.yaw, o.roll || 0, 'YXZ')),
      new T.Vector3(o.sx || o.scale, o.sy || o.scale, o.sz || o.scale));
    const point = new T.Vector3(), transform = new T.Matrix4();
    const arch = o.name === 'Arch';
    let drop = 0;
    for (const level of levels) {
      const gap = [Infinity, Infinity];
      for (const part of level) {
        const pos = part.geometry.attributes.position;
        transform.copy(pivot).multiply(part.matrix);
        for (let i = 0; i < pos.count; i++) {
          point.fromBufferAttribute(pos, i).applyMatrix4(transform);
          const side = arch && point.x > 0 ? 1 : 0;
          // Retain independent supports below the arch span and avoid using the lintel.
          if (arch && (Math.abs(point.x) < 1.0 || point.y > .48)) continue;
          point.applyMatrix4(matrix);
          gap[side] = Math.min(gap[side], point.y - heightAt(point.x, point.z));
        }
      }
      for (const g of gap) if (Number.isFinite(g)) drop = Math.max(drop, g + .22);
    }
    return drop;
  }

  // ---------------------------------------------------------------- splat (CPU, sliced over frames)
  async function splat(T, I, grid, comp, yieldFn, bank) {
    const nx = Math.round((SPLAT.x1 - SPLAT.x0) / SPLAT.cell) + 1, nz = Math.round((SPLAT.z0 - SPLAT.z1) / SPLAT.cell) + 1;
    const area = nx * nz * 4, layers = new Uint8Array(area * 3);
    const A = layers.subarray(0,area), B = layers.subarray(area,area*2), cover = layers.subarray(area*2);
    const AO = new Float32Array(nx * nz).fill(1);
    const plants = root.SinHuburPlants;
    const H = (x, z) => I.sampleGrid(grid, x, z), S = (x, z) => I.slopeGrid(grid, x, z);
    // contact shading under the rock and the ruins, stamped (not searched per texel)
    const stamp = (x, z, r, k) => {
      const i0 = Math.max(0, Math.floor((x - r * 2 - SPLAT.x0) / SPLAT.cell)), i1 = Math.min(nx - 1, Math.ceil((x + r * 2 - SPLAT.x0) / SPLAT.cell));
      const j0 = Math.max(0, Math.floor((SPLAT.z0 - z - r * 2) / SPLAT.cell)), j1 = Math.min(nz - 1, Math.ceil((SPLAT.z0 - z + r * 2) / SPLAT.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const q = Math.hypot(SPLAT.x0 + i * SPLAT.cell - x, SPLAT.z0 - j * SPLAT.cell - z) / r;
        if (q < 2) AO[j * nx + i] -= k * Math.exp(-q * q * 2.2);
      }
    };
    for (const p of comp.pieces) if (p.kind !== 'crest') stamp(p.cx, p.cz, Math.min(p.w, 30) * 0.45, 0.32);
    for (const r of [...comp.ruins, ...comp.relics]) stamp(r.x, r.z, 2.5 * (r.sx || r.scale), 0.4);
    for (const b of comp.blocks) stamp(b.x, b.z, b.s, 0.3);
    // the walkable design (openness: a smooth field) on an 8 m lattice, bilinear (the costliest query here)
    const OW = Math.ceil((nx - 1) / 2) + 1, OH = Math.ceil((nz - 1) / 2) + 1, OP = new Float32Array(OW * OH);
    for (let b = 0; b < OH; b++) for (let a = 0; a < OW; a++) OP[b * OW + a] = I.opennessAt(SPLAT.x0 + a * 2 * SPLAT.cell, SPLAT.z0 - b * 2 * SPLAT.cell);
    const openAt = (i, j) => { const a = Math.min(OW - 2, i >> 1), b = Math.min(OH - 2, j >> 1), fa = i / 2 - a, fb = j / 2 - b, o = b * OW + a;
      return (OP[o] * (1 - fa) + OP[o + 1] * fa) * (1 - fb) + (OP[o + OW] * (1 - fa) + OP[o + OW + 1] * fa) * fb; };
    let slice = now();
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const x = SPLAT.x0 + i * SPLAT.cell, z = SPLAT.z0 - j * SPLAT.cell, h = H(x, z), sl = S(x, z);
        const n1 = noise(x / 23, z / 23), n2 = noise(x / 7 + 11, z / 7 - 5), n3 = noise(x / 31 - 3, z / 31 + 9), n4 = noise(x / 13 - 7, z / 13 + 3);
        const ring = (H(x + 12, z) + H(x - 12, z) + H(x, z + 12) + H(x, z - 12)) / 4, hollow = ring - h;
        const op = openAt(i, j);
        // rock on the highland's slopes (not only the cliffs); the walkable ground and the flat tops stay ground
        const rock = Math.max(sstep(0.34, 0.66, sl + (n1 - 0.5) * 0.2), sstep(0.16, 0.34, sl + (n1 - 0.5) * 0.12) * (1 - sstep(0.1, 0.35, op)) * sstep(1.5, 5, h)), ground = 1 - rock;
        // the shore band (over and under the waterline): sand, wet gravel and river stones
        const shore = sstep(3.2, 0.6, h) * sstep(-5.5, -1.5, h);
        const bed = sstep(-1.0, -3.0, h);                                  // the river bed (silt, stones)
        let sand = ground * Math.max(shore * (0.55 + 0.45 * sstep(0.35, 0.7, n2)), bed * (0.55 + 0.35 * n3), sstep(0.8, 2.2, hollow) * 0.6);
        let gravel = ground * (shore * (0.45 - 0.35 * sstep(0.35, 0.7, n2)) + bed * 0.3 * n2);
        let rubble = ground * (bed * 0.25 * sstep(0.5, 0.8, n4) + shore * 0.25 * sstep(0.55, 0.85, n4));
        // the landings and open shores: compact soil and cracked earth with gravel; the highland: rocky soil
        const land = Math.max(0, ground - sand - gravel - rubble);
        const footSl = Math.max(S(x + 8, z), S(x - 8, z), S(x, z + 8), S(x, z - 8));
        const scree = land * sstep(0.4, 0.7, footSl) * (0.5 + 0.5 * n2);
        const bedrock = land * (1 - scree) * sstep(0.12, 0.28, sl) * sstep(0.42, 0.7, n3);
        const rest = Math.max(0, land - scree - bedrock);
        const cr = sstep(0.38, 0.66, n3 * 0.7 + n4 * 0.3);
        const cracked = rest * (0.12 + 0.6 * cr) * (0.6 + 0.4 * op);
        const soil = rest * (1 - cr) * (0.35 + 0.35 * op);
        gravel += rest * (1 - cr) * (0.3 + 0.25 * n4) + rest * 0.15 * (1 - op);
        rubble += scree + rest * 0.12 * (1 - op);
        const o = 4 * (j * nx + i), q = v => clamp(Math.round(v * 255), 0, 255);
        // A: cracked earth, compact soil, rubble, bedrock; B: sand & dust, fine gravel (rock = 1 − their sum)
        A[o] = q(cracked); A[o + 1] = q(soil); A[o + 2] = q(rubble); A[o + 3] = q(bedrock);
        B[o] = q(sand); B[o + 1] = q(gravel);
        const fade = Math.min(x - SPLAT.x0, SPLAT.x1 - x, SPLAT.z0 - z, z - SPLAT.z1);
        B[o + 2] = Math.round(sstep(0, SPLAT.fade, fade) * 255);
        // cavities: the gullies and the feet of the walls in shade (the curvature over 8 m), the ridges lit
        const hollow8 = (H(x + 8, z) + H(x - 8, z) + H(x, z + 8) + H(x, z - 8)) / 4 - h;
        const ao = AO[j * nx + i] - clamp(hollow8 * 0.045, 0, 0.34) - clamp(hollow * 0.012, 0, 0.1);
        B[o + 3] = Math.round(clamp(ao, 0.38, 1) * 255);
        if (bank && h > -2.1 && h < 23 && bank.D[j*nx+i] < 38 && !comp.excludes?.(x,z,0)) {
          const island = plants.islandAt(I,x,z);
          const [grass,moss,mud] = plants.groundWeights(bank.D[j*nx+i],h,sl,island,n2*.40+n3*.60);
          // U3 joins the original landings and Kurnugi road. The paving surfaces retain their own material.
          cover[o] = q(grass); cover[o+1] = q(moss); cover[o+2] = q(mud);
          cover[o+3] = q(island ? 1 : 0);
        }
      }
      if (yieldFn && now() - slice > 7) { await yieldFn(); slice = now(); }   // ≤ ~7 ms of work per frame
    }
    if (!T) return { A, B, cover, nx, nz };
    const splat = new T.DataArrayTexture(layers,nx,nz,3);
    splat.format=T.RGBAFormat; splat.type=T.UnsignedByteType;
    splat.magFilter=splat.minFilter=T.LinearFilter; splat.generateMipmaps=false;
    splat.name='U3_GroundWeights'; splat.needsUpdate=true;
    return { splat, rect:[SPLAT.x0,SPLAT.z0,SPLAT.x1-SPLAT.x0,SPLAT.z0-SPLAT.z1], texels:nx*nz };
  }

  // ---------------------------------------------------------------- river mist (GPU sheets)
  function mistSheets(T, comp) {
    const spots = comp.mist, N = spots.length;
    const pos = new Float32Array(N * 12), corner = new Float32Array(N * 8), size = new Float32Array(N * 8), seed = new Float32Array(N * 4), index = [];
    spots.forEach(([x, z, w, h], i) => {
      const y = Math.max(comp.H(x, z), 0) - 1.2;
      [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].forEach((c, k) => {
        pos.set([x, y, z], i * 12 + k * 3); corner.set(c, i * 8 + k * 2); size.set([w, h], i * 8 + k * 2); seed[i * 4 + k] = hash(i, 77);
      });
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('corner', new T.BufferAttribute(corner, 2));
    g.setAttribute('size', new T.BufferAttribute(size, 2));
    g.setAttribute('seed', new T.BufferAttribute(seed, 1));
    g.setIndex(index);
    g.computeBoundingSphere(); g.boundingSphere.radius += 80;
    const uniforms = { uTime: { value: 0 }, uColor: { value: new T.Color(0.74, 0.64, 0.52) }, uWind: { value: new T.Vector2(0.7, 0.25) } };
    const m = new T.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute vec2 corner; attribute vec2 size; attribute float seed; varying vec2 vC; varying float vS; varying float vFade;
        void main() {
          vec4 c = modelMatrix * vec4(position, 1.0);
          vec3 toCam = cameraPosition - c.xyz; toCam.y = 0.0;
          vec3 side = normalize(vec3(-toCam.z, 0.0, toCam.x) + 1e-5);
          vec4 w = vec4(c.xyz + side * corner.x * size.x + vec3(0.0, corner.y * size.y, 0.0), 1.0);
          float d = length(cameraPosition - w.xyz);
          vFade = smoothstep(14.0, 60.0, d) * (1.0 - smoothstep(700.0, 1100.0, d));
          vC = corner; vS = seed;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform vec2 uWind; varying vec2 vC; varying float vS; varying float vFade;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 p = vec2(vC.x * 4.0, vC.y * 1.3) + vS * 23.0;
          vec2 flow = uWind * uTime * vec2(0.22, 0.05);
          float f = n(p * 1.6 - flow * 3.0) * 0.55 + n(p * 3.7 - flow * 5.0) * 0.3 + n(p * 8.0 - flow * 8.0) * 0.15;
          float edge = smoothstep(0.5, 0.12, abs(vC.x)) * smoothstep(1.0, 0.2, vC.y) * smoothstep(0.0, 0.18, vC.y);
          float a = smoothstep(0.32, 0.8, f) * edge * vFade * 0.3;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor * (0.9 + 0.2 * vC.y), a);
          #include <colorspace_fragment>
        }`
    });
    const mesh = new T.Mesh(g, m);
    mesh.name = 'U3_RiverMist'; mesh.renderOrder = 4; mesh.userData.noReflect = true;
    return { mesh, uniforms, count: N };
  }

  // The scan's own joints control the extent of moss at the waterline. The shared
  // photo-kit material stays pristine for the other districts.
  function mossyScan(source, ground) {
    const material=source.clone();
    material.onBeforeCompile=shader=>{
      source.onBeforeCompile(shader);
      shader.uniforms.huburStone={value:ground};
      shader.fragmentShader='uniform highp sampler2DArray huburStone;\n'+shader.fragmentShader.replace('diffuseColor.rgb = rock;',`
        float moss=step(-.13,wy)*(1.-smoothstep(.40+wn*.60,1.94+wn*.51,wy));
        moss*=smoothstep(.34,.68,wn+.20*(1.-smoothstep(.08,.26,lightness)));
        if (moss>.015) {
          vec3 algae=texture(huburStone,vec3(scanUv*.46,1.)).rgb;
          algae=pow(max(algae,vec3(0.)),vec3(2.05));
          rock=mix(rock, algae*(.72+lightness*.9),moss*.72);
        }
        diffuseColor.rgb=rock;
      `);
    };
    material.customProgramCacheKey=()=>source.customProgramCacheKey()+'-hubur-moss';
    return material;
  }

  // ---------------------------------------------------------------- runtime
  function create(T, ctx) {
    const I = root.SinIrkalla, grid = ctx.grid;
    const comp = plan(I, grid, { avoid: ctx.avoid, excludes:ctx.excludes });
    I.addSolids(comp.colliders);                                  // collision first, independent of loading
    const group = new T.Group(); group.name = 'U3_HuburRiver_Dressing';
    const state = { phase: 'idle', loads: 0, unloads: 0, ms: {}, error: null, counts: { plan: comp.counts, pieces: comp.pieces.length } };
    const Assets = root.SinIrkallaAssets, held = [];
    const hold = (key, promise) => { held.push(key); return promise; };
    const releaseHeld = () => { while (held.length) Assets.release(held.pop()); };
    const frame = () => new Promise(r => (root.requestAnimationFrame || setTimeout)(() => r()));
    let res = null, pending = null, mist = null, generation = 0;
    const Plants = root.SinHuburPlants;
    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), sc = new T.Vector3(), col = new T.Color();

    async function load(ticket) {
      const t0 = performance.now(), renderer = ctx.renderer();
      state.phase = 'loading';
      const current = () => ticket === generation && state.phase === 'loading';
      const slice = async () => { await frame(); if (!current()) throw new Error('U3 left the streaming radius'); };
      const vegetation = Plants ? hold('hubur-plants', Assets.huburPlants(T,renderer)).catch(error => {
        state.vegetationError = String(error);
        console.warn('[U3 vegetation]', error);
        return null;
      }) : Promise.resolve(null);
      const layers = await hold('terrain-layers', Assets.terrainLayers(T, renderer));
      if (!current()) return;
      const flora = await vegetation;
      const banks = flora && await Plants.shoreline(I,grid,slice);
      if (!current()) return;
      const sp = await splat(T, I, grid, comp, slice, banks);
      state.ms.splat = Math.round(performance.now() - t0);
      if (!current()) { sp.splat.dispose(); return; }
      ctx.material().userData.setLayers2?.({ groundAlbedo: layers.groundAlbedo, groundNrh: layers.groundNrh, rockAlbedo: layers.rockAlbedo, rockNrh: layers.rockNrh,
        splat: sp.splat, riparian: flora?.ground, rect: sp.rect, groundTile: GROUND_TILE, rockTile: ROCK_TILE, groundMean: layers.groundMean, rockMean: layers.rockMean,
        // graded: the river corridor and everything beyond it (east, west, south) to the horizon; U2's road north of
        // the corridor keeps its own look
        grade: GRADE, gradeRect: [-5000, BOX.z0 + 120, 5000, -6000], farRock: true });
      res = { splat: sp.splat, meshes: [], upload: [layers.groundAlbedo, layers.groundNrh, layers.rockAlbedo, layers.rockNrh] };
      // the scans: one bucket per (asset, LOD) for the main pass, coarse buckets for the mirror
      const names = [...new Set(comp.pieces.map(p => p.asset))];
      const kits = await Promise.all(names.map(n => hold('kit:' + n, Assets.kit(T, renderer, n))));
      if (!current()) return;
      const water = ctx.water?.();
      const reflLayer = water?.layer ?? 29;
      res.assets = {};
      res.mossMaterials = new Map();
      names.forEach((n, ni) => {
        const levels = kits[ni].levels, list = comp.pieces.filter(p => p.asset === n);
        res.upload.push(...kits[ni].textures);
        const bucket = (L, k, mirror) => {
          let material=L.material;
          if (flora) {
            if(!res.mossMaterials.has(material)) res.mossMaterials.set(material,mossyScan(material,flora.ground));
            material=res.mossMaterials.get(material);
          }
          const m = new T.InstancedMesh(L.geometry, material, list.length);
          m.name = 'U3_' + n + (mirror ? '_M' : '_L') + k; m.count = 0; m.frustumCulled = false;
          m.userData.local = L.matrix; m.userData.noReflect = true;          // the water's tagging leaves these alone
          m.setColorAt(0, col.setRGB(1, 1, 1));
          if (mirror) m.layers.set(reflLayer);
          else { m.castShadow = k <= 1; m.receiveShadow = true; }
          group.add(m); res.meshes.push(m); return m;
        };
        const main = levels.map((L, k) => bucket(L, k, false));
        const mirror = levels.map((L, k) => k >= Math.max(0, levels.length - 2) ? bucket(L, k, true) : null);
        res.assets[n] = { list, main, mirror, n: levels.length };
      });
      state.counts.assets = names;
      // ruins, relics, rubble and emergent rocks from the packs
      const P = await hold('props', Assets.props(T, renderer));
      if (!current()) return;
      res.upload.push(...P.textures);
      const parts = P.parts, box = new T.Box3(), tb = new T.Box3();
      const lodOf = (name, k) => { const g = parts[name + '_' + k]; if (!g) throw new Error('U3 packs: missing ' + name + ' LOD' + k); return g; };
      const pivot = name => {
        box.makeEmpty();
        for (const p of lodOf(name, 0)) { p.geometry.computeBoundingBox(); tb.copy(p.geometry.boundingBox).applyMatrix4(p.matrix); box.union(tb); }
        return new T.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      };
      const fixes = {};
      const lodObject = (o, levels, material, centred, offset = 0) => {
        const fix = centred ? (fixes[o.name] = fixes[o.name] || pivot(o.name)) : null;
        const lod = new T.LOD(); lod.name = 'U3_' + o.name;
        levels.forEach(([k, dist], level) => {
          const g = new T.Group();
          for (const p of lodOf(o.name, k)) {
            const m = new T.Mesh(p.geometry, material || p.material);
            m.matrixAutoUpdate = false; m.matrix.copy(fix ? fix.clone().multiply(p.matrix) : p.matrix);
            m.castShadow = level === 0; m.receiveShadow = true; g.add(m);
          }
          lod.addLevel(g, dist);
        });
        lod.position.set(o.x, o.y - offset, o.z);
        lod.rotation.set(o.tilt || 0, o.yaw, o.roll || 0, 'YXZ');
        if (o.sx) lod.scale.set(o.sx, o.sy, o.sz); else lod.scale.setScalar(o.scale || 1);
        group.add(lod);
      };
      for (const r of comp.relics) lodObject(r, [[0, 0], [1, 20], [2, 70]], P.relicMaterial, false);
      const drops = new Map(), shared = new Map();
      for (const r of comp.ruins) {
        const fix = fixes[r.name] ||= pivot(r.name);
        const drop = foundationDrop(T, r, [lodOf(r.name, 0), lodOf(r.name, 1)], fix, comp.H);
        drops.set(r, drop);
        if (r.foundation) shared.set(r.foundation, Math.max(shared.get(r.foundation) || 0, drop));
      }
      for (const r of comp.ruins) {
        const drop = r.foundation ? shared.get(r.foundation) : drops.get(r);
        if (r.collider) {
          r.collider.y0 = r.y - drop - 1;
          r.collider.y1 = r.y - drop + r.colliderHeight;
        }
        lodObject(r, [[0, 0], [1, 14]], null, true, drop);
      }
      state.counts.anchoredRuins = comp.ruins.filter(r => (shared.get(r.foundation) || drops.get(r)) > .01).length;
      // fallen blocks and emergent rocks: instanced per kind, two distance buckets
      res.sets = [];
      const inst = (name, list, material, fix, levels) => levels.map(k => lodOf(name, k).map(p => {
        const m = new T.InstancedMesh(p.geometry, material || p.material, Math.max(1, list.length));
        m.name = 'U3_' + name + '_I' + k; m.count = 0;
        m.userData.local = fix ? fix.clone().multiply(p.matrix) : p.matrix;
        m.castShadow = k === 0; m.receiveShadow = true; m.setColorAt(0, col.setRGB(1, 1, 1));
        group.add(m); return m;
      }));
      for (const kind of ['MasonryRubble', 'DrumRubble', 'StoneFragment', 'Rubble']) {
        const blocks = comp.blocks.filter(b => b.kind === kind);
        if (!blocks.length) continue;
        const ruin = kind !== 'Rubble';
        const fix = ruin ? pivot(kind) : new T.Matrix4();
        const levels = ruin ? [0, 1] : [0, 2], sources = levels.map(k => lodOf(kind, k));
        const list = blocks.map(b => {
          const drop = foundationDrop(T, { ...b, name: kind, scale: b.s }, sources, fix, comp.H);
          const y = b.y - drop;
          if (b.collider) { b.collider.y0 = y - 1; b.collider.y1 = y + b.s; }
          return { ...b, y };
        });
        res.sets.push({ list, edges: [26, 260], levels: inst(kind, list, ruin ? null : P.relicMaterial, fix, levels) });
      }
      for (const kind of ['JaggedOutcrop', 'Rubble']) {
        const list = comp.emergent.filter(b => b.kind === kind);
        if (list.length) res.sets.push({ list, edges: [30, 240], levels: inst(kind, list, P.relicMaterial, null, [1, 2]) });
      }
      if (flora) {
        const chunks = await Plants.plan(I,grid,comp,banks,{surface:ctx.surface, avoid:ctx.avoid, excludes:ctx.excludes, yieldFrame:slice});
        if (!current()) return;
        res.vegetation = Plants.create(T,group,flora.scene,chunks,{reflectionLayer:reflLayer,surface:ctx.surface});
        state.counts.vegetation = res.vegetation.counts;
        res.upload.push(...flora.textures);
      }
      mist = mistSheets(T, comp); group.add(mist.mesh);
      ctx.root.add(group);
      for (const t of new Set(res.upload)) { renderer.initTexture?.(t); await frame(); if (!current()) return; }
      state.ms.total = Math.round(performance.now() - t0);
      state.counts = { ...state.counts, ruins: comp.ruins.length, relics: comp.relics.length, blocks: comp.blocks.length, emergent: comp.emergent.length,
        colliders: comp.colliders.length, mist: mist.count, splatTexels: sp.texels };
      state.phase = 'ready'; state.loads++;
      last = null;
    }
    function release() {
      generation++;
      ctx.material().userData.setLayers2?.(null);
      if (res) {
        group.removeFromParent();
        res.vegetation?.dispose();
        group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
        res.splat.dispose();
        for(const material of res.mossMaterials?.values()||[]) material.dispose();
        delete state.counts.vegetation;
        if (mist) { mist.mesh.geometry.dispose(); mist.mesh.material.dispose(); }
        group.clear();
      }
      res = null; mist = null;
      releaseHeld();                                       // the shared resources go when no district holds them
    }
    function fail(err) { state.error = String(err && err.message || err); state.phase = 'failed'; console.error('[U3]', err); release(); }

    // ---- per-instance culling and LOD (main and mirror cameras), rebuilt when a camera moved or turned
    const frM = new T.Frustum(), frR = new T.Frustum(), pm = new T.Matrix4(), sph = new T.Sphere();
    const camL = new T.Vector3(), lastDir = new T.Vector3(), dir = new T.Vector3();
    let last = null, sinceUpdate = 0;
    function frustumLocal(f, cam) {
      cam.updateMatrixWorld();
      pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(ctx.root.matrixWorld);
      f.setFromProjectionMatrix(pm);
    }
    const counts = [0, 0, 0, 0];
    function cull(camera) {
      const water = ctx.water?.(), mcam = !!(water && water.reflection()?.on);
      frustumLocal(frM, camera);
      // the mirror camera is the main camera reflected in the water plane (local y = 0): its frustum is the
      // main frustum reflected (exact, and current, unlike the mirror camera of the last pass)
      if (mcam) for (let i = 0; i < 6; i++) { const a = frM.planes[i], b = frR.planes[i]; b.normal.set(a.normal.x, -a.normal.y, a.normal.z); b.constant = a.constant; }
      const K = (root.innerHeight || 720) / (2 * Math.tan((camera.fov || 50) * Math.PI / 360));
      const scanRange = ctx.scanRange?.(camL.x, camL.z) ?? 2400;
      counts.fill(0);
      let mirrorN = 0;
      for (const name in res.assets) {
        const A = res.assets[name], cntM = A.main.map(() => 0), cntR = A.mirror.map(() => 0);
        for (const it of A.list) {
          const d = Math.max(1, Math.hypot(it.cx - camL.x, it.cy - camL.y, it.cz - camL.z));
          if (d > scanRange) continue;
          const px = it.h / d * K;
          sph.center.set(it.cx, it.cy, it.cz); sph.radius = it.r + 6 + d * 0.06;
          // main
          let k = it.lod;
          if (k < 0) { k = 0; while (k < A.n - 1 && px < PHOTO_PX[k]) k++; }
          else { while (k > 0 && px > PHOTO_PX[k - 1] * 1.15) k--; while (k < A.n - 1 && px < PHOTO_PX[k] * 0.87) k++; }
          it.lod = k;
          if (px > 1.2 && frM.intersectsSphere(sph)) { write(A.main[k], cntM[k]++, it); counts[k]++; }
          // mirror: the two coarse levels only, the small far pieces left out
          if (mcam && px > 5 && frR.intersectsSphere(sph)) {
            const r = Math.max(A.n - 2, Math.min(A.n - 1, k + 1));
            write(A.mirror[r], cntR[r]++, it); mirrorN++;
          }
        }
        A.main.forEach((m, k) => flush(m, cntM[k]));
        A.mirror.forEach((m, k) => m && flush(m, cntR[k]));
      }
      res.vegetation?.cull(camL, frM, mcam ? frR : null);
      state.counts.photoLod = counts.slice();
      state.counts.mirror = mirrorN;
    }
    function write(m, i, it) {
      q.setFromEuler(e.set(it.lean, it.yaw, it.roll || 0, 'YXZ'));
      m4.compose(v.set(it.x, it.y, it.z), q, sc.set(it.sx, it.sy, it.sz)).multiply(m.userData.local);
      m.setMatrixAt(i, m4);
      m.setColorAt(i, col.setRGB(it.tint * TINT[0], it.tint * TINT[1], it.tint * TINT[2]));
    }
    function flush(m, n) {
      m.count = n;
      if (!n) return;
      m.instanceMatrix.clearUpdateRanges?.(); m.instanceMatrix.addUpdateRange?.(0, n * 16); m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) { m.instanceColor.clearUpdateRanges?.(); m.instanceColor.addUpdateRange?.(0, n * 3); m.instanceColor.needsUpdate = true; }
    }
    function bucket(set) {
      const n = set.levels.length, c = new Array(n).fill(0);
      for (const it of set.list) {
        const d = Math.hypot(it.x - camL.x, it.z - camL.z);
        let k = 0; while (k < n && d >= set.edges[k]) k++;
        if (k >= n) continue;
        q.setFromEuler(e.set(0, it.yaw, 0, 'YXZ'));
        for (const m of set.levels[k]) {
          m4.compose(v.set(it.x, it.y, it.z), q, sc.setScalar(it.s)).multiply(m.userData.local);
          m.setMatrixAt(c[k], m4); m.setColorAt(c[k], col.setRGB(it.tint, it.tint, it.tint));
        }
        c[k]++;
      }
      set.levels.forEach((ms, k) => ms.forEach(m => { m.count = c[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; if (c[k]) m.computeBoundingSphere(); }));
    }

    function view(camera) {
      ctx.root.worldToLocal(camL.copy(camera.position));
      camera.getWorldDirection(dir);
      sinceUpdate++;
      const moved = !last || Math.hypot(camL.x-last.x,camL.y-last.y,camL.z-last.z)>1.5 || dir.dot(lastDir)<0.9986 || sinceUpdate>30;
      if (!moved) return;
      sinceUpdate=0;
      last=camL.clone();lastDir.copy(dir);
      cull(camera);
      for (const s of res.sets) bucket(s);
    }
    // distance from the route (streaming)
    const routeDist = (x, z) => comp.route.dist(x, z);
    // what stands in the water (rock, ruins, emergent stones): its contact ring on the surface (irkalla-water.js)
    const contacts = [];
    for (const p of comp.pieces) if (p.y < -0.05 && p.y + p.h > 0.05) contacts.push({ x: p.cx, z: p.cz, r: Math.max(1.5, Math.min(p.w, KIT[p.asset].size[2] * p.sz) * 0.45) });
    for (const r of [...comp.ruins, ...comp.relics]) if (r.y < 0.2) contacts.push({ x: r.x, z: r.z, r: 1.6 * (r.sx || r.scale) });
    for (const e of comp.emergent) contacts.push({ x: e.x, z: e.z, r: e.s * 0.6 });
    return {
      id: 'U3', state, comp, group, waterContacts: () => contacts,
      update(x, z) {
        const d = routeDist(x, z);
        if (d < LOAD && state.phase === 'idle') {
          const ticket=++generation;
          pending=load(ticket).catch(error=>{if(ticket===generation) fail(error);});
        }
        else if (d > UNLOAD && (state.phase === 'ready' || state.phase === 'loading')) { state.phase = 'idle'; release(); state.unloads++; }
      },
      frame(dt, camera) {
        if (state.phase !== 'ready' || !camera) return;
        mist.uniforms.uTime.value += dt;
        res.vegetation?.tick(dt);
        view(camera);
      },
      preview(camera) { if(state.phase==='ready' && camera) view(camera); },
      ready: () => pending || Promise.resolve(),
      dispose() { state.phase = 'disposed'; release(); }
    };
  }

  root.SinIrkallaU3 = { create, plan, relief, foundationDrop, splat, contour, routeFrame, SPLAT, BOX, LEVELS, KIT, LOAD, UNLOAD, GROUND_TILE, ROCK_TILE };
})(typeof window !== 'undefined' ? window : globalThis);
