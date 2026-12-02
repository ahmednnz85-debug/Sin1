/* Irkalla — U2 Returnless Road: walkable relief and placement data.
   The ground grid drives rendering, collision and route accessibility. The
   reach field and steep-bank contours locate the existing scanned cliff kit.
   Classic script, with no renderer dependency. */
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
      const swell = 2.15 * (fbm(wx / 70 + 1.7, wz / 70 - 3.1) - 0.5) * 2;
      const mound = 1.38 * (fbm(wx / 28 - 6, wz / 28 + 2) - 0.5) * 2;
      const rise = 0.67 * (fbm(wx / 11 + 9, wz / 11 + 4) - 0.5) * 2;
      // erosion gullies: narrow winding channels off the road (run-off from the walls toward the low ground)
      const line = Math.abs(fbm(wx / 34 + 3.3, wz / 19 - 7.1) - 0.5), gully = 1.04 * (1 - sstep(0.0, 0.07, line)) * (1 - onRoad);
      d[k] = fade * clamp(swell * (1 - 0.55 * onRoad) + (mound + rise) * (1 - 0.75 * onRoad) - gully, -2.85, 2.85);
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

  function groundSurface(I, grid, rect, seeds) {
    const field = reachField(I, grid, rect, seeds);
    const stats = { cells: field.dist.length, reachable: field.reach.reduce((a, b) => a + b, 0) };
    return { ...field, vis: grid.h, rect, stats, visualHeight: (x, z) => I.sampleGrid(grid, x, z) };
  }
  function distAt(sc, I, x, z) {
    const i = Math.round((x - I.WORLD.minX) / 4) - sc.box.i0, j = Math.round(-z / 4) - sc.box.j0;
    if (i < 0 || j < 0 || i >= sc.box.W || j >= sc.box.H) return 0;
    return sc.dist[j * sc.box.W + i];
  }

  // ---------------------------------------------------------------- cliff feet
  // The cliff feet of the walkable ground: contours of the reachable field (marching squares), smoothed and
  // resampled every 1.5 m, each point with its outward normal (toward the walkable ground) and the profile of the
  // shown face behind it (heights along the inward normal, 1 m steps, monotone), its foot and the top of its
  // steep band. The district composes its rock along these (photogrammetry walls and masses, scree).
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
        // the steep band of the face: allow a gentler foot and short gaps; it ends after 5 m that are no longer steep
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
        if (hs < 0.25) {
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
        // (the face itself is the photogrammetry wall: no blocks stacked up it)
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

  // Rock outcrops breaking through the rocky slopes (not on walkable ground, not on the cliff faces):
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

  root.SinIrkallaGeology = { groundRelief, groundSurface, distAt, cliffChains, kitbash, outcrops };
})(typeof window !== 'undefined' ? window : globalThis);
