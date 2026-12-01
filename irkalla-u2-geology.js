/* Irkalla — U2 Returnless Road: geology of the mountains and cliffs (the shown surface).
   ---------------------------------------------------------------------------------------------
   The plan's height grid stays the truth for walking, collision and the routes. This module rebuilds what
   the mountains LOOK like, as terrain sculpting of the shown surface itself (no rock objects laid on top):
     • reachable ground: the cells Sîn can reach from the U2 roads, by flood fill on the real slope and step
       limits; everything else in the district is mountain mass. Within 6 m of reachable ground nothing moves.
     • mass shaping (4 m, the district's coarse visual grid): domain-warped ridged multifractal massifs whose
       height grows with the distance into the mass: interlocking ridges of different heights, saddles and
       gullies, faded out at the district border (the rest of the kingdom is untouched).
     • rock detail (analytic, sampled at 2 m by the sectors): sedimentary beds as stepped ledges and risers,
       fractures (sharp V gullies running down the faces), serrated crests where the ridges are highest. The
       cliffs are thus one body from the foot to the crest, their jagged tops part of the same surface.
   visualHeight(x, z) is what the sectors, the U2 normal texture and the camera surface read.
   Data only (no THREE). Classic script. */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function noise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, z) => noise(x, z) * 0.55 + noise(x * 2.03 + 17, z * 2.03 - 9) * 0.28 + noise(x * 4.1 - 5, z * 4.1 + 3) * 0.17;
  // ridged multifractal: sharp crests, each octave weighted by the one above (ridges branch off ridges)
  function ridgedMF(x, z, oct) {
    let sum = 0, amp = 0.55, w = 1, f = 1, norm = 0;
    for (let o = 0; o < oct; o++) {
      let r = 1 - Math.abs(2 * noise(x * f + o * 17.3, z * f - o * 9.1) - 1);
      r *= r; r *= w; w = clamp(r * 1.6, 0, 1);
      sum += r * amp; norm += amp; amp *= 0.5; f *= 2.07;
    }
    return sum / norm;
  }

  // reach / dist over the district rectangle (4 m cells)
  function reachField(I, grid, rect, seeds) {
    const cell = grid.cell, minX = I.WORLD.minX;
    const i0 = Math.max(1, Math.floor((rect.x0 - minX) / cell)), i1 = Math.min(grid.nx - 2, Math.ceil((rect.x1 - minX) / cell));
    const j0 = Math.max(1, Math.floor(-rect.z0 / cell)), j1 = Math.min(grid.nz - 2, Math.ceil(-rect.z1 / cell));
    const W = i1 - i0 + 1, Hn = j1 - j0 + 1, N = W * Hn;
    const h = (i, j) => grid.h[j * grid.nx + i];
    const ok = new Uint8Array(N);
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const gi = i0 + i, gj = j0 + j;
      ok[j * W + i] = I.slopeGrid(grid, minX + gi * cell, -gj * cell) <= I.MAX_SLOPE * 0.98 && h(gi, gj) > -1.2 ? 1 : 0;
    }
    const reach = new Uint8Array(N), stack = [];
    for (const [x, z] of seeds) {
      const i = Math.round((x - minX) / cell) - i0, j = Math.round(-z / cell) - j0;
      if (i >= 0 && i < W && j >= 0 && j < Hn && ok[j * W + i] && !reach[j * W + i]) { reach[j * W + i] = 1; stack.push(j * W + i); }
    }
    const stepMax = Math.max(I.MAX_SLOPE * cell * 1.05, 1);
    while (stack.length) {
      const k = stack.pop(), i = k % W, j = (k - i) / W, hk = h(i0 + i, j0 + j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || a >= W || b < 0 || b >= Hn) continue;
        const q = b * W + a;
        if (reach[q] || !ok[q] || Math.abs(h(i0 + a, j0 + b) - hk) > stepMax) continue;
        reach[q] = 1; stack.push(q);
      }
    }
    const dist = new Float32Array(N), a1 = cell, a2 = cell * Math.SQRT2;
    for (let k = 0; k < N; k++) dist[k] = reach[k] ? 0 : 1e6;
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; let d = dist[k];
      if (i > 0) d = Math.min(d, dist[k - 1] + a1);
      if (j > 0) { d = Math.min(d, dist[k - W] + a1); if (i > 0) d = Math.min(d, dist[k - W - 1] + a2); if (i < W - 1) d = Math.min(d, dist[k - W + 1] + a2); }
      dist[k] = d;
    }
    for (let j = Hn - 1; j >= 0; j--) for (let i = W - 1; i >= 0; i--) {
      const k = j * W + i; let d = dist[k];
      if (i < W - 1) d = Math.min(d, dist[k + 1] + a1);
      if (j < Hn - 1) { d = Math.min(d, dist[k + W] + a1); if (i < W - 1) d = Math.min(d, dist[k + W + 1] + a2); if (i > 0) d = Math.min(d, dist[k + W - 1] + a2); }
      dist[k] = d;
    }
    return { reach, dist, box: { i0, j0, W, H: Hn } };
  }

  // Hydraulic erosion on the coarse massif (droplets carry sediment down the slopes, cut gullies, build fans):
  // natural ridges and valleys instead of noise patterns. Deterministic; only cells with weight > 0 change.
  function erode(h, wgt, grid, i0, j0, W, Hn) {
    const nx = grid.nx, cell = grid.cell;
    let seed = 1234567;
    const rand = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
    const at = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * nx + i;
      const a = h[k], b = h[k + 1], c = h[k + nx], d = h[k + nx + 1];
      return { h: a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v,
        gx: ((b - a) * (1 - v) + (d - c) * v) / cell, gy: ((c - a) * (1 - u) + (d - b) * u) / cell }; };
    const DROPS = 26000, LIFE = 48, INERTIA = 0.06, CAP = 5, MINCAP = 0.02, ERODE = 0.35, DEPOSIT = 0.25, EVAP = 0.02, GRAV = 9;
    for (let n = 0; n < DROPS; n++) {
      let x = i0 + 1 + rand() * (W - 3), y = j0 + 1 + rand() * (Hn - 3);
      if (wgt[Math.floor(y) * nx + Math.floor(x)] <= 0) continue;
      let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;
      for (let life = 0; life < LIFE; life++) {
        const ci = Math.floor(x), cj = Math.floor(y), u = x - ci, v = y - cj, k = cj * nx + ci;
        const p = at(x, y);
        dx = dx * INERTIA - p.gx * (1 - INERTIA); dy = dy * INERTIA - p.gy * (1 - INERTIA);
        const l = Math.hypot(dx, dy); if (l < 1e-6) break;
        dx /= l; dy /= l;
        const nxp = x + dx, nyp = y + dy;
        if (nxp < i0 + 1 || nxp >= i0 + W - 2 || nyp < j0 + 1 || nyp >= j0 + Hn - 2) break;
        const nh = at(nxp, nyp).h, dh = nh - p.h;
        const cap = Math.max(-dh * speed * water * CAP, MINCAP);
        const wk = Math.min(wgt[k], wgt[k + 1], wgt[k + nx], wgt[k + nx + 1]);
        if (sed > cap || dh > 0) {
          const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * DEPOSIT;
          sed -= amt;
          if (wk > 0) { h[k] += amt * (1 - u) * (1 - v); h[k + 1] += amt * u * (1 - v); h[k + nx] += amt * (1 - u) * v; h[k + nx + 1] += amt * u * v; }
        } else if (wk > 0) {
          const amt = Math.min((cap - sed) * ERODE * wk, -dh);
          h[k] -= amt * (1 - u) * (1 - v); h[k + 1] -= amt * u * (1 - v); h[k + nx] -= amt * (1 - u) * v; h[k + nx + 1] -= amt * u * v;
          sed += amt;
        }
        speed = Math.sqrt(Math.max(0, speed * speed - dh * GRAV)); water *= 1 - EVAP;
        x = nxp; y = nyp;
      }
    }
  }

  // ---------------------------------------------------------------- walkable ground relief (the plan's truth)
  // The U2 open ground is reshaped in the plan grid itself (walking, collision and the shown surface agree):
  // broad swells and saddles (≈ 70 m), mounds and hollows (≈ 28 m), small rises (≈ 11 m). No flat plaza, no
  // flat road; the roads keep a gentler share (their cross-section stays easy), the shores, the landing and
  // the gate threshold keep their plan heights. The slope everywhere that was walkable stays under 75 % of the
  // walking limit: the relief is relaxed locally until it does. Only cells inside rect change (faded edges).
  function groundRelief(I, grid, rect, road) {
    const cell = grid.cell, minX = I.WORLD.minX, nx = grid.nx;
    const i0 = Math.max(1, Math.floor((rect.x0 - minX) / cell)), i1 = Math.min(nx - 2, Math.ceil((rect.x1 - minX) / cell));
    const j0 = Math.max(1, Math.floor(-rect.z0 / cell)), j1 = Math.min(grid.nz - 2, Math.ceil(-rect.z1 / cell));
    const W = i1 - i0 + 1, Hn = j1 - j0 + 1, h0 = new Float32Array(W * Hn), d = new Float32Array(W * Hn), walk = new Uint8Array(W * Hn);
    const G = (i, j) => grid.h[(j0 + j) * nx + i0 + i];
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, x = minX + (i0 + i) * cell, z = -(j0 + j) * cell, h = G(i, j);
      h0[k] = h;
      const sl = I.slopeGrid(grid, x, z);
      if (sl > I.MAX_SLOPE || h < 6) continue;                      // mountains and shores: not this pass
      walk[k] = 1;
      const edge = Math.min(x - rect.x0, rect.x1 - x, rect.z0 - z, z - rect.z1), gate = Math.hypot(x, z);
      const fade = sstep(0, rect.fade, edge) * sstep(8, 22, gate) * sstep(6, 12, h);
      const [dr, hw] = road(x, z), onRoad = 1 - sstep(0.7, 1.6, dr / hw);
      const wx = x + 30 * (fbm(x / 160, z / 160) - 0.5), wz = z + 30 * (fbm(x / 160 + 4, z / 160 - 2) - 0.5);
      const swell = 2.6 * (fbm(wx / 70 + 1.7, wz / 70 - 3.1) - 0.5) * 2;
      const mound = 1.3 * (fbm(wx / 28 - 6, wz / 28 + 2) - 0.5) * 2;
      const rise = 0.5 * (fbm(wx / 11 + 9, wz / 11 + 4) - 0.5) * 2;
      // erosion gullies: narrow winding channels off the road (run-off from the walls toward the low ground)
      const line = Math.abs(fbm(wx / 26 + 3.3, wz / 26 - 7.1) - 0.5), gully = 0.8 * (1 - sstep(0.0, 0.07, line)) * (1 - onRoad);
      d[k] = fade * (swell * (1 - 0.55 * onRoad) + (mound + rise) * (1 - 0.75 * onRoad) - gully);
    }
    // relax: wherever a walkable cell would get steeper than 75 % of the limit, shrink the relief around it
    const limit = I.MAX_SLOPE * 0.75;
    for (let it = 0; it < 12; it++) {
      let bad = 0;
      for (let j = 1; j < Hn - 1; j++) for (let i = 1; i < W - 1; i++) {
        const k = j * W + i; if (!walk[k]) continue;
        const hx = (h0[k + 1] + d[k + 1] - h0[k - 1] - d[k - 1]) / (2 * cell), hz = (h0[k + W] + d[k + W] - h0[k - W] - d[k - W]) / (2 * cell);
        const sx = (h0[k + 1] - h0[k - 1]) / (2 * cell), sz = (h0[k + W] - h0[k - W]) / (2 * cell);
        if (Math.hypot(hx, hz) > Math.max(limit, Math.hypot(sx, sz))) { bad++; for (const q of [k, k + 1, k - 1, k + W, k - W]) d[q] *= 0.75; }
      }
      if (!bad) break;
    }
    let changed = 0, maxAbs = 0;
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i; if (!d[k]) continue;
      grid.h[(j0 + j) * nx + i0 + i] = h0[k] + d[k]; changed++; maxAbs = Math.max(maxAbs, Math.abs(d[k]));
    }
    return { changed, maxAbs: +maxAbs.toFixed(2) };
  }

  // rect: { x0, x1, z0, z1, fade } (local metres); seeds: points on the U2 roads and plazas
  function sculpt(I, grid, rect, seeds) {
    const cell = grid.cell, minX = I.WORLD.minX, nx = grid.nx;
    const field = reachField(I, grid, rect, seeds), { i0, j0, W, H: Hn } = field.box;
    // mass weight per grid vertex: 0 on and near reachable ground, 1 deep in the mountain; 0 outside the rect
    const wgt = new Float32Array(grid.nx * grid.nz), vis = Float32Array.from(grid.h);
    let raised = 0, maxD = 0;
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, d = field.dist[k], gi = i0 + i, gj = j0 + j, x = minX + gi * cell, z = -gj * cell, h0 = grid.h[gj * nx + gi];
      const edge = Math.min(x - rect.x0, rect.x1 - x, rect.z0 - z, z - rect.z1);
      // from just past the reachable cells (their own heights stay exact) to full strength 30 m in
      // how fast the mass rises off the ground varies along the rim: cliffs in places, long rocky slopes in others
      const ramp = 12 + 48 * sstep(0.35, 0.7, fbm(x / 170 + 11, z / 170 - 4));
      const w = sstep(3.5, 3.5 + ramp, d) * sstep(0, rect.fade, edge) * sstep(1.5, 6, h0);
      if (w <= 0) continue;
      wgt[gj * nx + gi] = w;
      // massifs: warped ridged multifractal, interlocking ridges of different heights
      const qx = x + 70 * (fbm(x / 300, z / 300) - 0.5), qz = z + 70 * (fbm(x / 300 + 7, z / 300 - 3) - 0.5);
      const R = ridgedMF(qx / 170, qz / 170, 4), m = fbm(x / 420 - 2, z / 420 + 5);
      // the valley walls: steep, tall (the plate's cliffs rise far above the valley floor)
      const rise = w * (16 + 88 * Math.pow(R, 1.25) * (0.6 + 0.7 * m)) * (0.75 + 0.25 * sstep(20, 120, d));
      vis[gj * nx + gi] = h0 + rise; raised++;
    }
    erode(vis, wgt, grid, i0, j0, W, Hn);
    for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
      const g = (j0 + j) * nx + i0 + i;
      if (wgt[g] <= 0) vis[g] = grid.h[g]; else { vis[g] = Math.max(vis[g], grid.h[g]); maxD = Math.max(maxD, vis[g] - grid.h[g]); }
    }
    const bil = (arr, x, z) => {
      const fx = (x - minX) / cell, fz = -z / cell, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
      const at = (a, b) => arr[clamp(b, 0, grid.nz - 1) * nx + clamp(a, 0, nx - 1)];
      return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
    };
    // rock detail on the mass (2 m): fractures (joints) cutting the faces, irregular beds as broken ledges
    // (thickness, strength and level vary across the massif: never contour lines), blocky surface
    function detail(x, z, base, w) {
      const g0 = bil(grid.h, x, z);
      const wx = x + 26 * (fbm(x / 80 + 3, z / 80) - 0.5), wz = z + 26 * (fbm(x / 80, z / 80 - 5) - 0.5);
      let v = base;
      // gullies: soft furrows down the slopes (the sharp joints are the rock curtains' work)
      v -= w * 3.0 * Math.pow(clamp((ridgedMF(wx / 40 + 7.7, wz / 28 + 1.9, 2) - 0.5) / 0.5, 0, 1), 1.5);
      // beds: broken ledges, present only in patches, their level tilted and warped
      const bedOn = sstep(0.42, 0.7, fbm(x / 150 - 6, z / 150 + 2));
      const tiltY = v + 9 * (fbm(x / 230, z / 230) - 0.5);
      const step = 5 + 5 * fbm(x / 120 + 4, z / 120 - 1), f = tiltY / step, fl = Math.floor(f), t = f - fl;
      const band = (fl + sstep(0.0, 0.55, t) * 0.75 + t * 0.25) * step - (tiltY - v);
      v += (band - v) * 0.45 * w * bedOn;
      // steep faces: buttresses and recesses, ribs and chutes (a face is never a plane)
      const e = 4, gx = (bil(vis, x + e, z) - bil(vis, x - e, z)) / (2 * e), gz = (bil(vis, x, z + e) - bil(vis, x, z - e)) / (2 * e);
      const steep = sstep(0.6, 1.6, Math.hypot(gx, gz));
      v += w * steep * (6 * (fbm(wx / 17 + 2.2, wz / 17 - 1.1) - 0.5) * 2 + 3.5 * (ridgedMF(wx / 9 + 5, wz / 9 - 3, 2) - 0.45));
      // broken blocks
      v += w * (1.6 * (fbm(wx / 7, wz / 7) - 0.5) + 0.6 * (fbm(wx / 2.6, wz / 2.6) - 0.5));
      return Math.max(v, g0);
    }
    const visualHeight = (x, z) => {
      const w = bil(wgt, x, z);
      return w > 0.001 ? detail(x, z, bil(vis, x, z), w) : bil(grid.h, x, z);
    };
    return { vis, wgt, dist: field.dist, reach: field.reach, box: field.box, visualHeight,
      rect: { x0: rect.x0, x1: rect.x1, z0: rect.z0, z1: rect.z1 },
      stats: { cells: W * Hn, reachable: field.reach.reduce((a, b) => a + b, 0), raised, maxRaise: +maxD.toFixed(1) } };
  }
  function distAt(sc, I, x, z) {
    const i = Math.round((x - I.WORLD.minX) / 4) - sc.box.i0, j = Math.round(-z / 4) - sc.box.j0;
    if (i < 0 || j < 0 || i >= sc.box.W || j >= sc.box.H) return 0;
    return sc.dist[j * sc.box.W + i];
  }

  // ---------------------------------------------------------------- cliff faces (rock curtains)
  // A height field cannot draw a vertical cliff. Along every cliff foot (the edge of the reachable ground
  // where the shown surface rises steeply behind it) a curtain of rock is generated from the foot to the
  // crest: each row follows the sculpted face at its height, then is displaced along the face's outward
  // normal by the geology: overhanging bed ledges (thickness varying along the cliff), vertical joints,
  // blocky fractures. Its foot stays on the edge (no displacement within 2.5 m of the ground), so walkable
  // ground never changes. Pure data: positions + indices per chunk, two levels of detail.
  function cliffChains(I, sc, opts = {}) {
    const { reach, box } = sc, { i0, j0, W, H: Hn } = box, cell = 4, minX = I.WORLD.minX, VH = sc.visualHeight;
    const P = (i, j) => [minX + (i0 + i) * cell, -(j0 + j) * cell];
    // marching squares on the reachable field (inside = reachable): contour segments between edge midpoints
    const segs = [], key = (x, z) => Math.round(x * 4) + ',' + Math.round(z * 4);
    const R = (i, j) => reach[j * W + i];
    for (let j = 0; j < Hn - 1; j++) for (let i = 0; i < W - 1; i++) {
      const a = R(i, j), b = R(i + 1, j), c = R(i + 1, j + 1), d = R(i, j + 1), code = a | b << 1 | c << 2 | d << 3;
      if (code === 0 || code === 15) continue;
      const [x0, z0] = P(i, j), mT = [x0 + cell / 2, z0], mR = [x0 + cell, z0 - cell / 2], mB = [x0 + cell / 2, z0 - cell], mL = [x0, z0 - cell / 2];
      const add = (p, q) => segs.push([p, q]);
      switch (code) {
        case 1: case 14: add(mL, mT); break; case 2: case 13: add(mT, mR); break; case 4: case 11: add(mR, mB); break; case 8: case 7: add(mB, mL); break;
        case 3: case 12: add(mL, mR); break; case 6: case 9: add(mT, mB); break;
        case 5: add(mL, mT); add(mR, mB); break; case 10: add(mT, mR); add(mB, mL); break;
      }
    }
    // link the segments into polylines
    const ends = new Map();
    segs.forEach((s, k) => { for (const e of [0, 1]) { const kk = key(...s[e]); (ends.get(kk) || ends.set(kk, []).get(kk)).push(k); } });
    const used = new Uint8Array(segs.length), lines = [];
    for (let k = 0; k < segs.length; k++) {
      if (used[k]) continue;
      used[k] = 1;
      const line = [segs[k][0], segs[k][1]];
      for (const dir of [1, 0]) {
        for (;;) {
          const tip = dir ? line[line.length - 1] : line[0], nb = (ends.get(key(...tip)) || []).find(q => !used[q]);
          if (nb === undefined) break;
          used[nb] = 1;
          const s2 = segs[nb], nxt = key(...s2[0]) === key(...tip) ? s2[1] : s2[0];
          if (dir) line.push(nxt); else line.unshift(nxt);
        }
      }
      if (line.length >= 4) lines.push(line);
    }
    // smooth (Chaikin ×2), resample every `step` m, outward normals (toward the reachable side), cliff test
    const step = opts.step || 1.5, chains = [];
    const reachAt = (x, z) => { const i = Math.round((x - minX) / cell) - i0, j = Math.round(-z / cell) - j0; return i >= 0 && j >= 0 && i < W && j < Hn && reach[j * W + i]; };
    for (let line of lines) {
      for (let it = 0; it < 2; it++) {
        const o = [line[0]];
        for (let k = 0; k < line.length - 1; k++) { const a = line[k], b = line[k + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
        o.push(line[line.length - 1]); line = o;
      }
      const pts = [];
      let carry = 0;
      for (let k = 0; k < line.length - 1; k++) {
        const a = line[k], b = line[k + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = carry; t < l; t += step) pts.push([a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l]);
        carry = (carry - l) % step; if (carry < 0) carry += step;
      }
      // per point: tangent, outward normal, the face profile behind it
      let run = [];
      const flush = () => { if (run.length >= 6) chains.push(run); run = []; };
      for (let k = 0; k < pts.length; k++) {
        const a = pts[Math.max(0, k - 2)], b = pts[Math.min(pts.length - 1, k + 2)];
        let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
        let nx = -tz, nz = tx;
        const [x, z] = pts[k];
        if (!reachAt(x + nx * 3, z + nz * 3)) { nx = -nx; nz = -nz; }
        if (!reachAt(x + nx * 3, z + nz * 3) || reachAt(x - nx * 3, z - nz * 3)) { flush(); continue; }
        // into the mass: the sculpted face (envelope of the visual heights along the inward ray)
        const foot = VH(x + nx * 1.5, z + nz * 1.5), prof = [];
        for (let t = 0; t <= 36; t += 1) prof.push(Math.max(VH(x - nx * t, z - nz * t), prof.length ? prof[prof.length - 1] : -Infinity));
        // the face: from the foot while it stays steep (rise over the next 3 m above 1.4 m per m); the curtain
        // ends where the slope lies back (no sheets stretched over the gentle top)
        // the steep band: allow a gentler foot and short gaps; it ends after 5 m that are no longer steep
        let tTop = 0, seen = false, calm = 0;
        for (let t = 0; t < prof.length - 3; t++) {
          if ((prof[t + 3] - prof[t]) / 3 > 0.9) { seen = true; calm = 0; tTop = t + 3; }
          else if (seen && ++calm > 5) break;
          else if (!seen && t > 6) break;
        }
        const top = prof[tTop];
        if (top - foot < (opts.minRise || 7)) { flush(); continue; }
        run.push({ x, z, nx, nz, foot, top, tTop, prof });
      }
      flush();
    }
    return chains;
  }

  // Geometry of one chain (or a slice of it): rows every `rowStep` m from the foot to the crest.
  // Returns { position: Float32Array, index: Uint32Array } in the Irkalla local frame.
  function curtain(chain, rowStep, colStride, gain = 1) {
    const cols = [];
    for (let k = 0; k < chain.length; k += colStride) cols.push(chain[k]);
    if (cols[cols.length - 1] !== chain[chain.length - 1]) cols.push(chain[chain.length - 1]);
    const yLo = Math.min(...cols.map(c => c.foot)) - 1.5, yHi = Math.max(...cols.map(c => c.top));
    const rows = Math.max(2, Math.ceil((yHi - yLo) / rowStep) + 1);
    const pos = new Float32Array(cols.length * rows * 3), idx = [];
    const C = cols.length, OUT = new Float32Array(C * rows), TF = new Float32Array(C * rows), Y = new Float32Array(C * rows), HID = new Uint8Array(C * rows);
    let u = 0;
    // pass 1: where the sculpted face is at each level, and the geology's displacement along its normal
    cols.forEach((c, ci) => {
      if (ci) u += Math.hypot(c.x - cols[ci - 1].x, c.z - cols[ci - 1].z);
      const endT = Math.min(ci, C - 1 - ci) * (chain.length > 1 ? 1 : 0);
      for (let r = 0; r < rows; r++) {
        // shared absolute levels (no slanted triangles between columns of different heights); a level above this
        // column's crest, or below its foot, sinks back into the mountain where the terrain hides it
        const yRow = yLo + (yHi - yLo) * r / (rows - 1), hidden = yRow > c.top || yRow < c.foot - 1.5;
        const y = clamp(yRow, c.foot - 1.5, c.top) - (hidden ? 2.5 : 0);
        let t = 0; while (t < c.prof.length - 1 && c.prof[t] < y) t++;
        const tPrev = Math.max(0, t - 1), hA = c.prof[tPrev], hB = c.prof[t], tf = hB > hA ? tPrev + clamp((y - hA) / (hB - hA), 0, 1) : t;
        // the geology, along the face (u) and up it (y): bed ledges, joints, blocks, buttresses
        const wu = u + 9 * (fbm(u / 40, y / 40) - 0.5), bedT = 3.8 + 3 * fbm(u / 90 + 2, 3.3);
        const fy = (y + 6 * fbm(u / 70, 1.7)) / bedT, bf = fy - Math.floor(fy);
        const ledge = 1.9 * sstep(0.5, 0.88, bf) * (1 - sstep(0.88, 1, bf)) * (0.5 + fbm(wu / 25, Math.floor(fy)));
        const joint = -1.6 * Math.pow(ridgedMF(wu / 11 + 3.1, Math.floor(fy) * 0.37, 2), 3);
        const blocks = 1.1 * (fbm(wu / 4.5, y / 3.5) - 0.5) + 0.5 * (fbm(wu / 1.7, y / 1.4) - 0.5);
        const tall = clamp((c.top - c.foot) / 40, 0.4, 1.6);
        const mass = tall * (6.5 * (fbm(wu / 26 + 4.1, y / 34) - 0.5) + 3 * (fbm(wu / 9 - 2, y / 12) - 0.5));
        const lift = sstep(0, 2.5, y - c.foot) * sstep(0, 3, c.top - y) * Math.min(1, endT / 3);
        const k = ci * rows + r;
        OUT[k] = hidden ? -4 : ((ledge + joint) * (0.7 + 0.6 * tall) + blocks + mass) * lift * gain;
        TF[k] = tf; Y[k] = y; HID[k] = hidden ? 1 : 0;
      }
    });
    // pass 2: smooth the displacement (3 × 3, twice) and cap its change between neighbours: ledges overhang,
    // nothing folds back into shards
    const tmpA = new Float32Array(OUT.length);
    for (let it = 0; it < 1; it++) {
      for (let ci = 0; ci < C; ci++) for (let r = 0; r < rows; r++) {
        const k = ci * rows + r; if (HID[k]) { tmpA[k] = OUT[k]; continue; }
        let sum = 0, n = 0;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const cc = ci + a, rr = r + b; if (cc < 0 || cc >= C || rr < 0 || rr >= rows) continue;
          const q = cc * rows + rr; if (HID[q]) continue;
          const wgt = a === 0 && b === 0 ? 4 : 1; sum += OUT[q] * wgt; n += wgt;
        }
        tmpA[k] = sum / n;
      }
      OUT.set(tmpA);
    }
    const capR = rowStep * 1.1;
    for (let ci = 0; ci < C; ci++) for (let r = 1; r < rows; r++) {
      const k = ci * rows + r; if (HID[k] || HID[k - 1]) continue;
      const d = OUT[k] - OUT[k - 1]; if (Math.abs(d) > capR) OUT[k] = OUT[k - 1] + Math.sign(d) * capR;
    }
    for (let ci = 0; ci < C; ci++) for (let r = 0; r < rows; r++) {
      const k = ci * rows + r, c = cols[ci], back = TF[k] - OUT[k];   // metres into the mass from the foot line
      pos[3 * k] = c.x - c.nx * back; pos[3 * k + 1] = Y[k]; pos[3 * k + 2] = c.z - c.nz * back;
    }
    for (let ci = 0; ci < cols.length - 1; ci++) for (let r = 0; r < rows - 1; r++) {
      const a = ci * rows + r, b = a + rows;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { position: pos, index: Uint32Array.from(idx), cols: cols.length, rows };
  }

  // ---------------------------------------------------------------- rock faces built from blocks (kitbash)
  // Along a cliff foot (cliffChains), columns of large rock blocks, every 6–9 m (fixed by position):
  //   • a foot block on the edge of the walkable ground (its front at the edge, sunk a quarter of its height);
  //   • tiers up the face, each following the face at its own height, larger as they rise, overlapping;
  //   • a jagged crest piece on top, sunk a third.
  // One dip for every block of a column (the beds tilt into the mountain, the same way along the cliff), a
  // small yaw / roll scatter; scree blocks at the foot between columns. Pure data: { kind, x, y, z, w, h, d,
  // yaw, dip, roll, collide }. `keep(x, z)` limits the region.
  function kitbash(chains, keep) {
    const out = [];
    for (const chain of chains) {
      let acc = 0, next = 0;
      for (let k = 0; k < chain.length; k++) {
        const c = chain[k];
        if (k) acc += Math.hypot(c.x - chain[k - 1].x, c.z - chain[k - 1].z);
        if (!keep(c.x, c.z)) continue;
        // scree at the foot, every ~2.5 m
        const hs = hash(Math.round(c.x * 3), Math.round(c.z * 3));
        if (hs < 0.45) {
          const sz = 0.7 + hs * 2.2, off = 0.4 + hs * 1.2;
          out.push({ kind: 'StoneFragment', tier: -1, x: c.x - c.nx * off, z: c.z - c.nz * off, y: c.foot - sz * 0.3,
            w: sz * 1.2, h: sz * 0.75, d: sz, yaw: hs * 40, dip: 0, roll: 0, collide: 0 });
        }
        if (acc < next) continue;
        const r = i => hash(Math.round(c.x * 7) + i * 131, Math.round(c.z * 7) - i * 71);
        next = acc + 6 + r(1) * 3;
        const yawF = Math.atan2(c.nx, c.nz);             // local +Z toward the walkable ground
        const dip = 0.14 + 0.06 * (fbm(c.x / 80, c.z / 80) - 0.5);
        const prof = c.prof, tAt = y => { let t = 0; while (t < prof.length - 1 && prof[t] < y) t++; return t; };
        const top = prof[prof.length - 1];
        // foot block
        let w = 3.5 + r(2) * 3.5, h = 2.4 + r(3) * 2.4, d = 3 + r(4) * 2.5;      // fallen boulders at the foot
        let y = c.foot - h * 0.25;
        out.push({ kind: 'Rubble', tier: 0, x: c.x - c.nx * (d * 0.5 - 0.2), z: c.z - c.nz * (d * 0.5 - 0.2), y, w, h, d,
          yaw: yawF + (r(5) - 0.5) * 0.6, dip, roll: (r(6) - 0.5) * 0.18, collide: d * 0.42 });
        // (the face itself is the rock curtain: no blocks stacked up it)
        for (let tier = 1; tier < 1; tier++) {
          y += h * (0.55 + r(10 + tier) * 0.15);
          if (y > top - 3) break;
          w *= 1.12 + r(20 + tier) * 0.18; h *= 1.08 + r(30 + tier) * 0.2; d *= 1.1;
          const t = tAt(y + h * 0.3), back = t + d * 0.32;
          out.push({ kind: 'StoneFragment', tier, x: c.x - c.nx * back, z: c.z - c.nz * back, y: y - h * 0.15, w, h, d,
            yaw: yawF + (r(40 + tier) - 0.5) * 0.7, dip, roll: (r(50 + tier) - 0.5) * 0.2, collide: 0 });
        }
        // crest
        if (top - c.foot > 10) {
          const tall = 7 + r(60) * 7, wide = tall * (0.7 + r(61) * 0.4), t = tAt(top - 1) + 2;
          out.push({ kind: 'JaggedOutcrop', tier: 9, x: c.x - c.nx * t, z: c.z - c.nz * t, y: top - tall * 0.33, w: wide, h: tall, d: wide,
            yaw: r(62) * 6.283, dip: dip * 0.5, roll: 0, collide: 0 });
        }
      }
    }
    return out;
  }

  // Rock outcrops breaking through the rocky slopes (not on walkable ground, not on the curtained cliffs):
  // on a fixed 7 m lattice with a hashed offset, where the shown slope is rocky (0.3–1.3) and 5–40 m from the
  // walkable ground; each a block sunk ~half its height, the column dip shared with the cliffs, sizes 3–9 m.
  function outcrops(I, sc, keep, limit = 90) {
    const VH = sc.visualHeight, out = [];
    for (let z = sc.rect.z0; z > sc.rect.z1; z -= 7) for (let x = sc.rect.x0; x < sc.rect.x1; x += 7) {
      const hx = hash(Math.round(x * 3) + 11, Math.round(z * 3) - 5), hz = hash(Math.round(x * 3) - 7, Math.round(z * 3) + 13);
      const px = x + (hx - 0.5) * 6, pz = z + (hz - 0.5) * 6;
      if (!keep(px, pz)) continue;
      const d = distAt(sc, I, px, pz);
      if (d < 5 || d > 40) continue;
      const gx = (VH(px + 2, pz) - VH(px - 2, pz)) / 4, gz = (VH(px, pz + 2) - VH(px, pz - 2)) / 4, sl = Math.hypot(gx, gz);
      if (sl < 0.3 || sl > 1.3) continue;
      const dens = 0.35 + 0.5 * sstep(0.4, 0.7, fbm(px / 40 + 3, pz / 40 - 1));
      const hh = hash(Math.round(px * 5), Math.round(pz * 5));
      if (hh > dens) continue;
      const k = hash(Math.round(px * 9) + 3, Math.round(pz * 9) + 1), w = 3 + k * 6, h = 2.5 + hash(Math.round(pz * 9), Math.round(px * 9)) * 3.5;
      out.push({ kind: 'Rubble', tier: 5, x: px, z: pz, y: VH(px, pz) - h * 0.35, w, h: h * 1.3, d: w * (0.7 + hh * 0.4),
        yaw: Math.atan2(-gx, -gz) + (hx - 0.5) * 1.2, dip: 0.14 + 0.06 * (fbm(px / 80, pz / 80) - 0.5), roll: (hz - 0.5) * 0.25, collide: 0 });
      if (out.length >= limit) return out;
    }
    return out;
  }

  root.SinIrkallaGeology = { groundRelief, sculpt, distAt, fbm, ridgedMF, cliffChains, curtain, kitbash, outcrops };
})(typeof window !== 'undefined' ? window : globalThis);
