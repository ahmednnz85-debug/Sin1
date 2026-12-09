/* ABZU · A1, the arrival mooring — re-engineered architecture and terrain (procedural, parametric).
   ---------------------------------------------------------------------------------------------------------------
   One axis runs from the Ganzir transit gate (south-west, against the canyon wall) to the lake (north-east). The
   levels climb along it as in the reference composition, all of them standing out of one sheet of water (the lake,
   Y = 0, carried into a moat round the whole complex):

     water 0 ── gate plaza +4.5 ── arched causeway +4.5 ── flight ── ring terrace +7.5 ── flight ── circular
     platform +10.5 ── flight ── rear landing +13.5 (over the moat) ── flight ── harbour terrace +16.5 ── imperial
     water stair (two flights a side) ── quay +2 ── steps ── pier, the boat's deck +0.5 (mooring M1)

   Beside the platform: arched bridges at +10.5 cross the moat to two crescent side terraces (promenade +10.5,
   seven stepped tiers to +13.5, an upper walkway against the cliff), whose flights reach the harbour terrace: every
   level is joined on foot. The moat reaches the lake through two vaulted culverts under the harbour terrace and the
   water stair. Waterfalls leave spout niches in the ring wall, the side terraces, the harbour wall and the cliffs.

   Terrain: the bowl inside the cliff line is carved to the moat bed; a parametric cliff curtain (strata, joints,
   buttresses, the dressed faces of the two Lamassu reliefs) stands on that line, a rim and ridge rise behind it into the existing
   mountains, and the basin in front of the water stair is added to the lake.

   Frame: G is the gate ring's centre; +v runs along the axis (yaw THETA), +u to its right. Every element is
   placed in (u, v) and converted with W(u, v); collision is written in the stage's own format (abzu-world.js:
   oriented boxes, discs, ramps, and annular sectors `arc`). Geometry carries normals and UVs in metres (walls:
   along × height; floors: the axis frame or polar round the platform; reveals: girth × depth; steps: one course
   per step), one buffer per surface slot, and a second channel `clad` that places the cladding on it (the friezes,
   the inlay strips, the stair runners, the archivolts, the pylon panels, the medallion, the relief panels: see
   CLAD below; abzu-arrival-cladding.js shades them). Placeholder colours stay as the fallback. Nothing decorative is
   built: sockets (braziers, banners, the lamassu panels, tents, planters, bollards) are exported as data.

   Classic script, no dependency: the plan is pure data (node tests read it); geometry is built by build(T). */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, DEG = Math.PI / 180;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function vnoise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
  }
  function fbm(x, z, oct = 4) { let a = 0, s = .5, f = 1; for (let o = 0; o < oct; o++) { a += s * vnoise(x * f + o * 17.3, z * f - o * 9.1); s *= .5; f *= 2.03; } return a / (1 - Math.pow(.5, oct)); }
  function ridged(x, z) { let a = 0, s = .5, f = 1; for (let o = 0; o < 4; o++) { a += s * (1 - Math.abs(vnoise(x * f + 3.1 * o, z * f + 7.7 * o) * 2 - 1)); s *= .5; f *= 2.1; } return a / .9375; }

  // ============================================================================ the frame and the levels
  const THETA = 130 * DEG, G = Object.freeze([-234.5, 417.3]);
  const D = [Math.sin(THETA), Math.cos(THETA)], R = [-Math.cos(THETA), Math.sin(THETA)];
  const W = (u, v) => [G[0] + u * R[0] + v * D[0], G[1] + u * R[1] + v * D[1]];
  const UV = (x, z) => { const dx = x - G[0], dz = z - G[1]; return [dx * R[0] + dz * R[1], dx * D[0] + dz * D[1]]; };
  const YAW = lam => THETA - lam;                       // the world yaw of a local direction (λ 0 = +v, π/2 = +u)
  const NW = (nu, nv) => [nu * R[0] + nv * D[0], nu * R[1] + nv * D[1]];   // a local direction in the world
  const LV = Object.freeze({ water: 0, bed: -.75, base: -1.5, sea: -4.0, deck: .5, quay: 2.0, gate: 4.5, ring: 7.5, circle: 10.5, tier: 13.5, harbour: 16.5 });
  // the circular platform: its centre on the axis, the top disc, the ring terrace, the moat, the side terraces
  const VC = 64.4, CIR = Object.freeze({ top: 23, ring: 29, moat: 41, promenade: 47, tiers: 53, walk: 57.5, cliff: 59.5 });
  const C = W(0, VC);
  const pol = (sg, rho, phi) => [sg * rho * Math.cos(phi), VC + rho * Math.sin(phi)];
  const PAR = Object.freeze({ h: 1.0, t: .55, cap: .14 });        // parapets: height, thickness, coping
  const RISER = .2, TREAD = .36;
  const SIDE = Object.freeze({ front: -56 * DEG, back: 36 * DEG, walkBack: 40 * DEG, tierFront: -50 * DEG, tierBack: 30 * DEG, tiers: 7 });
  // the harbour terrace and the water stair
  const HB = Object.freeze({ v0: 104.2, v1: 124, half: 48, shelf: 129.5, quayHalf: 8.5, quayV: 132, culvert: 22, culvertW: 7, spout: 13.5 });
  const STAIR = Object.freeze({ top: [37.5, 41.5], mid: [21.5, 24.5], low: 8.5, midY: LV.harbour - (LV.harbour - LV.quay) / 2, width: 4.8 });
  const PIER = Object.freeze({ root: HB.quayV + 8 * TREAD, length: 18, width: 6 });

  // ============================================================================ cladding (assets/abzu/a1, abzu-arrival-cladding.js)
  // the texture arrays of tools/abzu-a1-textures.py (their layer order is a1-cladding.json's); every vertex carries
  // clad = (band u, band v, band layer, stone layer): where 0 ≤ band v ≤ 1 the band (a frieze, an inlay strip, a stair
  // runner, an archivolt, a pylon panel, the medallion) covers the surface, elsewhere the stone layer, from uv in
  // metres at its own scale (TILE; 1 = uv already in tile units: the step courses, the pilaster panel)
  const STONE = Object.freeze({ paving: 0, ashlar: 1, cobble: 2, wet: 3, masonry: 4, carved: 5, tread: 6, riser: 7, coping: 8, pilaster: 9 });
  const BAND = Object.freeze({ frieze: 0, frieze_gilt: 1, frieze_double: 2, frieze_small: 3, palmette: 4, lozenge: 5, narrow: 6, arc: 7, pilaster: 8, medallion: 9 });
  const TILE = Object.freeze({ paving: 4, ashlar: 2.6, cobble: 2.8, wet: 3.6, masonry: 3.8, carved: 2.4, tread: 1, riser: 1, coping: 1.2, pilaster: 1 });
  const COURSES = 8, BAND_ASPECT = 4, PILASTER_ASPECT = 2.17;    // steps per course layer; band 1024 × 256; the panel h / w
  // The photographed atlas has a dark nosing baked into each 64 px course.
  // Use the lit stone portion rather than drawing a second black lip over the real geometry.
  const treadCourseUv = (i, t) => (i + .16 + .68 * t) / COURSES;
  // the stone of each surface slot (a primitive may name another)
  const SLOT_STONE = Object.freeze({ paving: 'paving', inlay: 'paving', medallion: 'paving', wall: 'ashlar', trim: 'coping', parapet: 'ashlar',
    tread: 'tread', riser: 'ashlar', arch: 'masonry', pylon: 'ashlar', cliff: 'paving', cliffTop: 'paving', relief: 'paving' });
  // a band's period along a run of length L: whole repeats when that stretches it little (always on a closed loop)
  function bandPeriod(L, natural, closed) {
    const n = Math.max(1, Math.round(L / natural)), p = L / n;
    return closed || Math.abs(p / natural - 1) < .2 ? p : natural;
  }
  const CLAD = Object.freeze({ STONE, BAND, TILE, COURSES, BAND_ASPECT, PILASTER_ASPECT, SLOT_STONE });

  // ============================================================================ collision (abzu-world.js format)
  function obbW(cx, cz, hx, hz, yaw, y0, y1, tag, opt) {
    return Object.assign({ cx, cz, hx, hz, yaw, c: Math.cos(yaw), s: Math.sin(yaw), y0, y1, tag, cam: false, ceiling: false }, opt || {});
  }
  // a box in the axis frame: centre (u, v), half extents across (hw) and along (hd) the local direction λ
  const obbL = (u, v, hw, hd, lam, y0, y1, tag, opt) => { const [cx, cz] = W(u, v); return obbW(cx, cz, hw, hd, YAW(lam), y0, y1, tag, opt); };
  const rectL = (u0, v0, u1, v1, y0, y1, tag, opt) => obbL((u0 + u1) / 2, (v0 + v1) / 2, Math.abs(u1 - u0) / 2, Math.abs(v1 - v0) / 2, 0, y0, y1, tag, opt);
  // an annular sector round the platform's centre: σ the side, φ from +σu toward +v; flat top or a radial ramp
  const arcL = (sg, r0, r1, p0, p1, y0, y1, tag, opt) => Object.assign({ arc: true, cx: C[0], cz: C[1], r0, r1, p0, p1,
    bx: sg * R[0], bz: sg * R[1], dx: D[0], dz: D[1], y0, y1, tag, cam: false }, opt || {});

  // Lay the same atlas direction on the floor and unfold it over every nosing.
  const axialRunner = (band, hw, v0, y0) => ({ band, hw, v0, y0, period: BAND_ASPECT * 2 * hw });
  const runnerClad = (run, lateral, along, height, stone) => [
    (along - run.v0 + height - run.y0) / run.period, (lateral + run.hw) / (2 * run.hw), BAND[run.band], stone
  ];
  const runnerFloor = (M, hw, v0, v1, y, run, margin = 'paving') => {
    for (const [l0, l1, band] of [[-hw, -run.hw, false], [-run.hw, run.hw, true], [run.hw, hw, false]]) {
      const coords = (u, v) => [u, v, band ? runnerClad(run, u, v, y, STONE[margin]) : [0, -1, 0, STONE[margin]]];
      M.floorPoly(band ? 'inlay' : 'paving', [[l0, v0], [l1, v0], [l1, v1], [l0, v1]], y, [], coords);
    }
  };
  // Fill only the small crescent between the circular platform's exact 96-segment
  // mesh rim and the straight stair throat. Do not cover the mosaic or add a collider.
  function rimStairJoint(M, hw, v, y, side, run) {
    const rim = Array.from({ length: 13 }, (_, k) => {
      const a = (side > 0 ? 24 + 6 - k : 72 - 6 + k) * TAU / 96;
      return [Math.cos(a) * CIR.top, VC + Math.sin(a) * CIR.top];
    });
    for (let i = 0; i + 1 < rim.length; i++) {
      const [u0, v0] = rim[i], [u1, v1] = rim[i + 1];
      const rv = u => lerp(v0, v1, (u - u0) / (u1 - u0));
      for (const [lo, hi, band] of [[-hw, -run.hw, false], [-run.hw, run.hw, true], [run.hw, hw, false]]) {
        let l = Math.max(lo, u0), r = Math.min(hi, u1);
        if (r - l < 1e-4) continue;
        const dl = side * (v - rv(l)), dr = side * (v - rv(r));
        if (dl <= 1e-5 && dr <= 1e-5) continue;
        if (dl < 0) l = lerp(l, r, dl / (dl - dr));
        else if (dr < 0) r = lerp(l, r, dl / (dl - dr));
        const poly = [[l, v], [r, v], ...[[r, rv(r)], [l, rv(l)]].filter(([, z]) => Math.abs(z - v) > 1e-6)];
        if (poly.length >= 3) M.floorPoly(band ? 'inlay' : 'paving', poly, y, [], (u, z) => [
          u, z, band ? runnerClad(run, u, z, y, STONE.paving) : [0, -1, 0, STONE.paving]
        ]);
      }
    }
  }

  // ============================================================================ the plan
  function plan() {
    const colliders = [], walks = [], flights = [], falls = [], sockets = [], ops = [], skins = [];
    const col = c => { colliders.push(c); return c; };
    const op = f => ops.push(f);
    const sock = (id, kind, u, v, y, extra) => { const [x, z] = W(u, v); sockets.push(Object.assign({ id, kind, x: +x.toFixed(3), y, z: +z.toFixed(3), u, v }, extra || {})); };
    // a stone planter or tree bed (size square, facing λ), its collider and its socket: the M1 dressing (abzu-m1-
    // dressing.js) fills it (soil at `soil`, `inner` its half width inside the walls; a tree bed names its tree)
    const planter = (id, kind, u, v, y, size, lam, h, extra) => {
      const hs = size / 2, [x, z] = W(u, v), yaw = YAW(lam);
      col(obbW(x, z, hs + .06, hs + .06, yaw, y, y + h + .9, kind, { cam: false }));    // over the step height: no walking on the flowers
      op(M => M.planterBox(x, z, yaw, hs, y, h));
      sock(id, kind, u, v, y, Object.assign({ size, top: y + h, soil: +(y + h - .1).toFixed(3), inner: hs - .2, yaw: +yaw.toFixed(5) }, extra || {}));
    };
    // a round raised bed for an ancient tree (radius r to the curb's face, height h): wide enough for its roots,
    // which go into its soil; the collider stands over the curb (nobody walks on the roots)
    const roundBed = (id, u, v, y, r, h, extra) => {
      const [x, z] = W(u, v);
      col({ disc: true, cx: x, cz: z, r: r + .12, y0: y, y1: y + h + 1.1, tag: 'treebed', cam: false });
      op(M => M.roundBed(u, v, r, y, h));
      sock(id, 'treebed', u, v, y, Object.assign({ round: true, size: 2 * r, top: y + h, soil: +(y + h - .1).toFixed(3), inner: +(r - .42).toFixed(3), yaw: 0 }, extra || {}));
    };
    const radial = (pu, pv) => Math.atan2(pu, pv - VC);    // λ of the line from the platform's centre
    const ang = (rho, hw) => Math.asin(clamp(hw / rho, -1, 1));
    // cladding coordinates (CLAD): (u, v[, ρ, φ]) → [uv u, uv v, clad]. The medallion's decal (its tree toward +v), a
    // straight inlay strip along v, polar stone (whole tiles round a closed ring), a polar band between two radii
    const medal = (cu, cv, R) => (u, v) => [u, v, [(u - cu) / (2 * R) + .5, (v - cv) / (2 * R) + .5, BAND.medallion, STONE.paving]];
    // a strip wider than its band keeps the band at its own scale in the middle, carved slabs either side
    const strip = (band, c, hw, v0, len, bw = hw, margin = 'carved') => {
      const per = bandPeriod(len, BAND_ASPECT * 2 * bw, false);
      return (u, v) => [u, v, [(v - v0) / per, (u - c + bw) / (2 * bw), BAND[band], STONE[margin]]];
    };
    const polar = (stone, rhoRef, closed) => {
      const k = closed ? Math.max(1, Math.round(TAU * rhoRef / TILE[stone])) * TILE[stone] / TAU : rhoRef;
      return (u, v, rho, phi) => [rho, phi * k, [0, -1, 0, STONE[stone]]];
    };
    const ringBand = (band, r0, r1, closed, span = TAU) => {
      const rm = (r0 + r1) / 2, per = bandPeriod(span * rm, BAND_ASPECT * (r1 - r0), closed);
      return (u, v, rho, phi) => [rho, phi * rm, [phi * rm / per, (rho - r0) / (r1 - r0), BAND[band], STONE.paving]];
    };

    // ---------------------------------------------------------------- parapets (a coped wall and its box)
    // along the edge (u0, v0) → (u1, v1) of the floor that holds the point `inside`: the wall stands on that floor
    function parapetLine(u0, v0, u1, v1, floor, inside, opt = {}) {
      const len = Math.hypot(u1 - u0, v1 - v0); if (len < .3) return;
      const lam = Math.atan2(u1 - u0, v1 - v0), nu = Math.cos(lam), nv = -Math.sin(lam);   // right of the run
      const t = opt.t || PAR.t, h = opt.h || PAR.h;
      // unflipped, the wall's body lies behind its face (toward −n); the floor must be on that side
      const back = (inside[0] - (u0 + u1) / 2) * nu + (inside[1] - (v0 + v1) / 2) * nv < 0;
      op(M => M.parapet(lineL(u0, v0, u1, v1), floor, floor + h, t, { flip: !back }));
      const sgn = back ? -1 : 1;
      col(obbL((u0 + u1) / 2 + sgn * nu * t / 2, (v0 + v1) / 2 + sgn * nv * t / 2, t / 2, len / 2, lam, floor - .2, floor + h + PAR.cap, 'parapet', { cam: len > 1.5 }));
    }
    // a sloped end wall (a cheek) along (u0, v0) → (u1, v1), its body toward `toward`, its top from top0 to top1
    function cheekLine(u0, v0, u1, v1, toward, t, y0, top0, top1) {
      const len = Math.hypot(u1 - u0, v1 - v0), lam = Math.atan2(u1 - u0, v1 - v0), nu = Math.cos(lam), nv = -Math.sin(lam);
      const back = (toward[0] - (u0 + u1) / 2) * nu + (toward[1] - (v0 + v1) / 2) * nv < 0, sgn = back ? -1 : 1;
      op(M => M.wall({ path: lineL(u0, v0, u1, v1), y0, y1: q => lerp(top0, top1, q / len), t, mat: 'trim', faces: { front: 1, back: 1, top: 1, ends: 1 }, flip: !back }));
      col(obbL((u0 + u1) / 2 + sgn * nu * t / 2, (v0 + v1) / 2 + sgn * nv * t / 2, t / 2, len / 2, lam, y0, Math.max(top0, top1), 'tier cheek', { ramp: [top0, top1], cam: true }));
    }
    // along an arc of the platform (σ, ρ the face, toward `facing` 'out' | 'in'), from φ0 to φ1
    function parapetArc(sg, rho, p0, p1, floor, facing = 'out', opt = {}) {
      if (p1 - p0 < 1e-3) return;
      const t = opt.t || PAR.t, h = opt.h || PAR.h, mid = facing === 'out' ? rho - t / 2 : rho + t / 2;
      op(M => M.parapet(arcPath(sg, rho, p0, p1, facing), floor, floor + h, t, opt));
      const n = Math.max(1, Math.ceil((p1 - p0) * mid / 3));
      for (let k = 0; k < n; k++) {
        const a = p0 + (p1 - p0) * k / n, b = p0 + (p1 - p0) * (k + 1) / n, [pu, pv] = pol(sg, mid, (a + b) / 2);
        const chord = 2 * mid * Math.sin((b - a) / 2) + .12, tang = Math.atan2(-sg * Math.sin((a + b) / 2) * sg, Math.cos((a + b) / 2));
        col(obbL(pu, pv, t / 2, chord / 2, Math.atan2(-sg * Math.sin((a + b) / 2), Math.cos((a + b) / 2)) + 0 * tang, floor - .2, floor + h + PAR.cap, 'parapet', { cam: chord > 1.5 }));
      }
    }
    // camera / solid skin along a curved retaining face (its top is the floor beside it: harmless to walkers there)
    function skinArc(sg, rho, p0, p1, y0, y1, facing = 'out', thick = 1.2) {
      const mid = facing === 'out' ? rho - thick / 2 : rho + thick / 2, n = Math.max(1, Math.ceil((p1 - p0) * rho / 4));
      for (let k = 0; k < n; k++) {
        const a = p0 + (p1 - p0) * k / n, b = p0 + (p1 - p0) * (k + 1) / n, [pu, pv] = pol(sg, mid, (a + b) / 2);
        const chord = 2 * mid * Math.sin((b - a) / 2);
        skins.push(col(obbL(pu, pv, thick / 2, chord / 2, Math.atan2(-sg * Math.sin((a + b) / 2), Math.cos((a + b) / 2)), y0, y1, 'retaining', { cam: true })));
      }
    }
    // a flight from the low end (u, v) up along λ: risers ≈ .2 m, treads .36 m; ramp, cheeks, mesh
    // a wall spout: the niche's stone tray (its top 6 cm proud of the niche's sill, projecting `reach` from the face,
    // a channel between two low cheeks), the water over it and off its lip in a parabola to the water (fall.path)
    function spout(id, fu, fv, lam, w, sill, depth, reach = .8, v0 = 1.2) {
      const yaw = YAW(lam), [x0, z0] = W(fu, fv), F = [Math.sin(yaw), Math.cos(yaw)], top = sill + .06;
      const inlet = Math.min(depth - .10, 1.02);
      op(M => M.spout(x0, z0, yaw, w, top, reach, inlet));
      const path = [], at = (f, y, ww) => path.push([+(x0 + F[0] * f).toFixed(3), +y.toFixed(3), +(z0 + F[1] * f).toFixed(3), +ww.toFixed(3)]);
      const ww = w - .3, g = 9.8, tHit = Math.sqrt(2 * (top + .04 - LV.water) / g);
      at(-inlet + .08, top + .018, ww * .84);
      at(-.22, top + .032, ww * .93);
      at(reach * .55, top + .04, ww * .98);
      for (let k = 0; k <= 14; k++) { const t = tHit * Math.pow(k / 14, 1.35); at(reach + v0 * t, top + .04 - g * t * t / 2, ww * (1 + .22 * (k / 14) ** 1.7)); }
      const [lx, lz] = W(fu + Math.sin(lam) * reach, fv + Math.cos(lam) * reach);
      falls.push({ x: lx, z: lz, yaw, width: ww, top: top + .04, bottom: LV.water, id, path });
    }
    function flight(id, u, v, lam, width, y0, y1, opt = {}) {
      const n = Math.max(1, Math.round((y1 - y0) / RISER)), run = n * TREAD, du = Math.sin(lam), dv = Math.cos(lam);
      const cu = u + du * run / 2, cv = v + dv * run / 2, base = opt.base ?? y0 - 1;
      const ramp = col(obbL(cu, cv, width / 2, run / 2, lam, base, y1, 'stairs', { ramp: [y0, y1] }));
      const [lx, lz] = W(u, v), [hx, hz] = W(u + du * run, v + dv * run);
      flights.push({ id, low: [lx, lz, y0], high: [hx, hz, y1], width, yaw: YAW(lam) });
      const cheek = opt.cheeks ?? [1, 1], ct = opt.cheekT || .7, ch = opt.cheekH ?? .85, cbase = opt.cheekBase ?? base;
      // the cheeks may start part-way up (cf, a whole number of treads): below it the flight's sides stay open to the
      // terrace it rises from
      const cf = Math.round((opt.cheekFrom || 0) / TREAD) * TREAD, clen = run - cf, yAt = a => y0 + (y1 - y0) * a / run;
      [-1, 1].forEach((s, k) => {
        if (!cheek[k]) return;
        const mu = u + du * (cf + clen / 2), mv = v + dv * (cf + clen / 2);
        const ou = mu + Math.cos(lam) * s * (width / 2 + ct / 2), ov = mv - Math.sin(lam) * s * (width / 2 + ct / 2);
        col(obbL(ou, ov, ct / 2, clen / 2, lam, cbase, y1 + ch, 'stair cheek', { ramp: [yAt(cf) + ch, y1 + ch] }));
      });
      op(M => M.flight({ id, u, v, lam, width, y0, y1, n, run, base, cheeks: cheek, ct, ch, cbase, cf, runner: opt.runner, underflight: opt.underflight }));
      return { end: [u + du * run, v + dv * run], run };
    }
    const walk = (u0, v0, u1, v1) => walks.push(rectL(u0, v0, u1, v1, 0, 0, 'walk'));

    // ---------------------------------------------------------------- L0: the gate plaza (+4.5) against the cliff
    const GP = { u: 16, v0: -17.5, v1: 12 };
    col(rectL(-GP.u, GP.v0, GP.u, GP.v1, LV.base, LV.gate, 'gate plaza', { cam: true }));
    op(M => {
      const band = { layer: 'frieze', h: 1, off: .35 };
      M.wall({ path: lineL(GP.u, GP.v1, -GP.u, GP.v1), y0: LV.base, y1: LV.gate, t: 2, mat: 'wall', faces: { front: 1, ends: 0 }, band,
        openings: [-11.5, 11.5].map(s => ({ s: GP.u + s, w: 1.6, sill: 1.6, spring: 2.6, depth: 1.1 })) });
      for (const sg of [-1, 1]) M.wall({ path: lineL(sg * GP.u, sg > 0 ? GP.v0 : GP.v1, sg * GP.u, sg > 0 ? GP.v1 : GP.v0), y0: LV.base, y1: LV.gate, t: 2, mat: 'wall', faces: { front: 1, ends: 0 }, band });
      M.coping(lineL(GP.u, GP.v1, -GP.u, GP.v1), LV.gate);
      M.floorPoly('paving', [[-GP.u, GP.v0], [GP.u, GP.v0], [GP.u, GP.v1], [-GP.u, GP.v1]], LV.gate, [[0, -.58, 7.2, 64]]);
      M.floorDisc('medallion', 0, -.58, 0, 7.2, LV.gate, 64, medal(0, -.58, 7.2));
    });
    for (const sg of [-1, 1]) {
      parapetLine(sg * GP.u, GP.v0 + 3, sg * GP.u, GP.v1, LV.gate, [0, 0]);
      parapetLine(sg * GP.u, GP.v1, sg * 7.15, GP.v1, LV.gate, [sg * 11, GP.v1 - 3]);
    }
    // the two gate pylons beside the ring (structure: plinth, battered shaft, cornice)
    for (const sg of [-1, 1]) {
      col(obbL(sg * 8.6, 1.2, 1.45, 1.45, 0, LV.gate, LV.gate + 9.6, 'pylon', { cam: true }));
      op(M => M.pylon(sg * 8.6, 1.2, LV.gate, 9.6, 2.6));
      sock('A1-gate-brazier-' + (sg < 0 ? 'L' : 'R'), 'brazier', sg * 8.6, 1.2, LV.gate + 9.6 + .55);
    }
    for (const [k, [u, v]] of [[-13.5, 9.5], [13.5, 9.5], [-13.5, -12], [13.5, -12]].entries()) sock('A1-plaza-brazier-' + k, 'brazier', u, v, LV.gate, { plinth: 1.2 });
    // the banners: in pairs along the axis, all facing the arrival (the gate), as in the reference: one side of
    // their cloth carries the emblem. `face` is the λ they look along. Here the mouth of the causeway.
    for (const sg of [-1, 1]) sock('A1-causeway-banner-' + (sg < 0 ? 'L' : 'R'), 'banner', sg * 7.9, GP.v1 - 1.1, LV.gate, { face: Math.PI });
    // two trees behind the gate, framing it from the causeway (their crowns clear the pylons and the rear braziers)
    for (const sg of [-1, 1]) planter('A1-gate-tree-' + (sg < 0 ? 'L' : 'R'), 'treebed', sg * 6.8, -12.8, LV.gate, 2.4, 0, .45, { tree: sg < 0 ? 'M1_Tree1' : 'M1_Tree3' });

    // ---------------------------------------------------------------- the causeway (+4.5): three arches over the front pools
    const CW = { v0: GP.v1, v1: 30, half: 7 };
    const frontRunner = axialRunner('palmette', 2, CW.v0, LV.gate);
    col(rectL(-CW.half, CW.v0, CW.half, CW.v1, LV.gate - 1.3, LV.gate, 'causeway', { cam: true }));
    op(M => {
      const arches = [3.5, 9, 14.5].map(s => ({ s, w: 4, sill: LV.base - 1, spring: 1.4, arch: 'round' }));
      M.wall({ path: lineL(CW.half, CW.v0, CW.half, CW.v1), y0: LV.base, y1: LV.gate, t: 2 * CW.half, mat: 'wall', revealMat: 'arch',
        faces: { front: 1, back: 1, top: 0, ends: 0 }, openings: arches, voussoir: .55 });
      runnerFloor(M, CW.half, CW.v0, CW.v1, LV.gate, frontRunner);
    });
    for (const sg of [-1, 1]) parapetLine(sg * CW.half, CW.v0, sg * CW.half, CW.v1, LV.gate, [0, (CW.v0 + CW.v1) / 2]);

    // ---------------------------------------------------------------- F1 (+4.5 → +7.5), the ring landing, F2 (+7.5 → +10.5)
    const FW = 12.9;
    const f1 = flight('A1 F1', 0, CW.v1, 0, FW, LV.gate, LV.ring, { base: LV.base, front: false, runner: frontRunner });
    const LAND = { v0: f1.end[1], v1: f1.end[1] + 1.25 };
    col(rectL(-FW / 2 - .7, LAND.v0 - .1, FW / 2 + .7, LAND.v1 + .3, LV.base, LV.ring, 'ring landing'));
    op(M => runnerFloor(M, FW / 2 + .7, LAND.v0 - .1, LAND.v1 + .3, LV.ring, frontRunner));
    const f2 = flight('A1 F2', 0, LAND.v1, 0, FW, LV.ring, LV.circle, { base: LV.ring - .2, cheekBase: LV.ring - .2, cheekFrom: 5 * TREAD, runner: frontRunner });
    op(M => rimStairJoint(M, FW / 2, f2.end[1], LV.circle, -1, frontRunner));

    // ---------------------------------------------------------------- the ring terrace (+7.5) and its retaining wall
    // the outer wall (ρ 29) faces the moat; four spout niches pour into it; the parapet opens at the landing and at the
    // bridge piers; the rear flight's mass closes the ring behind the platform (a horseshoe walk)
    col(arcL(1, CIR.top - .05, CIR.ring, -Math.PI, Math.PI, LV.base, LV.ring, 'ring terrace'));
    const gapF = ang(CIR.ring, FW / 2 + 2.6), gapB = ang(CIR.ring, 9.2), gapBr = ang(CIR.ring, 4.1);
    op(M => {
      M.wall({ path: arcPath(1, CIR.ring, -Math.PI / 2 - Math.PI, Math.PI / 2, 'out'), y0: LV.base, y1: LV.ring, t: 1.6, mat: 'wall', revealMat: 'arch', voussoir: .32, faces: { front: 1, ends: 0 }, band: { layer: 'frieze_gilt', h: 1.2, off: .4 },
        openings: [-35, 35, 145, 215].map(a => ({ s: CIR.ring * (a + 270) * DEG % (CIR.ring * TAU), w: 2.2, sill: 2.4, spring: 3.34, depth: 1.25, arch: 'round' })) });
      for (const [a,b] of [[-Math.PI,-Math.PI/2-gapF],[-Math.PI/2+gapF,Math.PI/2-gapB],[Math.PI/2+gapB,Math.PI]]) M.copingArc(1, CIR.ring, a, b, LV.ring, 'out');
      M.floorArc('paving', 1, CIR.top, CIR.ring, -Math.PI, Math.PI, LV.ring, polar('paving', (CIR.top + CIR.ring) / 2, true));
    });
    skinArc(1, CIR.ring, -Math.PI, Math.PI, LV.base, LV.ring);
    for (const sg of [-1, 1]) {
      parapetArc(sg, CIR.ring, -Math.PI / 2 + gapF, -gapBr, LV.ring, 'out');
      parapetArc(sg, CIR.ring, gapBr, Math.PI / 2 - gapB, LV.ring, 'out');
      for (const a of [-35, 35]) { const [fu, fv] = pol(sg, CIR.ring, a * DEG); spout('A1 ring spout', fu, fv, Math.atan2(sg * Math.cos(a * DEG), Math.sin(a * DEG)), 2.2, 2.4, 1.25, .38, .83); }
      for (const a of [-60, -20, 20, 60]) { const [pu, pv] = pol(sg, CIR.ring - 2.6, a * DEG); planter('A1-ring-planter-' + (sg < 0 ? 'L' : 'R') + a, 'planter', pu, pv, LV.ring, 1.7, radial(pu, pv), .55); }
    }

    // ---------------------------------------------------------------- the circular platform (+10.5)
    col(Object.assign({ disc: true, cx: C[0], cz: C[1], r: CIR.top, y0: LV.base, y1: LV.circle, tag: 'circle', cam: false }));
    const cF = ang(CIR.top, FW / 2 + .75), cB = ang(CIR.top, 5.75), cS = ang(CIR.top, 3.1);
    op(M => {
      // Set the retaining face back from the actual stair throat. At full height the front
      // arc crossed F2 above its last two treads, so a blue wall band went through the steps.
      const cut = ang(CIR.top, FW / 2 + .10), front = -Math.PI / 2;
      for (const sg of [-1, 1]) {
        M.wall({ path: arcPath(sg, CIR.top, front + cut, Math.PI / 2, 'out'), y0: LV.ring - .3, y1: LV.circle, t: 1.2, mat: 'wall', faces: { front: 1, top: 0, ends: 0 },
          band: { layer: 'frieze_double', h: 1.5, off: .3 } });
        M.wall({ path: arcPath(sg, CIR.top, front, front + cut, 'out'), y0: LV.ring - .3, y1: LV.ring, t: 1.2, mat: 'wall', faces: { front: 1, top: 0, ends: 0 } });
      }
      for (const [a,b] of [[-Math.PI,-Math.PI/2-cF],[-Math.PI/2+cF,Math.PI/2-cB],[Math.PI/2+cB,Math.PI]]) M.copingArc(1, CIR.top, a, b, LV.circle, 'out');
      // the great mosaic over the three inner discs (0 … 18.2), the gilt arc band round it, an ashlar ring to the rim
      const mosaic = medal(0, VC, 18.2);
      M.floorDisc('medallion', 0, VC, 0, 8.6, LV.circle, 96, mosaic);
      M.floorDisc('medallion', 0, VC, 8.6, 9.6, LV.circle, 96, mosaic);
      M.floorDisc('medallion', 0, VC, 9.6, 18.2, LV.circle, 96, mosaic);
      M.floorDisc('inlay', 0, VC, 18.2, 19.6, LV.circle, 96, ringBand('arc', 18.2, 19.6, true));
      M.floorDisc('paving', 0, VC, 19.6, CIR.top, LV.circle, 96, polar('ashlar', (19.6 + CIR.top) / 2, true));
    });
    skinArc(1, CIR.top, -Math.PI, Math.PI, LV.ring - .3, LV.circle);
    for (const sg of [-1, 1]) {
      parapetArc(sg, CIR.top, -Math.PI / 2 + cF, -cS, LV.circle, 'out');
      parapetArc(sg, CIR.top, cS, Math.PI / 2 - cB, LV.circle, 'out');
    }
    for (let k = 0; k < 12; k++) {                         // the rim braziers of the reference, as sockets
      const a = -Math.PI / 2 + (k + .5) * TAU / 12, [pu, pv] = pol(1, CIR.top - 1.6, a);
      sock('A1-circle-brazier-' + k, 'brazier', pu, pv, LV.circle, { plinth: .9 });
    }
    sock('A1-circle-medallion', 'mosaic', 0, VC, LV.circle, { radius: 9.6 });
    // banners on the rim, between the braziers, flanking the front flight and the rear one
    for (const sg of [-1, 1]) for (const a of [-60, 60]) {
      const [pu, pv] = pol(sg, CIR.top - 1.6, a * DEG);
      sock('A1-circle-banner-' + (sg < 0 ? 'L' : 'R') + (a < 0 ? 'front' : 'back'), 'banner', pu, pv, LV.circle, { face: Math.PI });
    }

    // ---------------------------------------------------------------- the side bridges (+10.5) over the ring walk and the moat
    for (const sg of [-1, 1]) {
      const lam = sg * Math.PI / 2;                                   // along ±u
      col(obbL(sg * (CIR.top + CIR.moat) / 2, VC, 3, (CIR.moat - CIR.top) / 2 + .2, lam, LV.circle - .9, LV.circle, 'bridge', { cam: true, ceiling: true }));
      col(obbL(sg * (CIR.ring - .1), VC, 4, 1.05, lam, LV.ring - .2, LV.circle - .85, 'bridge pier', { cam: true }));
      op(M => {
        const s0 = CIR.ring - 1.1, len = CIR.moat - s0;
        M.wall({ path: lineL(sg * s0, VC - sg * 3, sg * CIR.moat, VC - sg * 3), y0: LV.base, y1: LV.circle, t: 6, mat: 'wall', revealMat: 'arch',
          faces: { front: 1, back: 1, top: 0, ends: 0 }, voussoir: .5, band: { layer: 'frieze_small', h: .8, off: .35 },
          openings: [2.1 + 2.2, 2.1 + 4.4 + 1.2 + 2.2].map(s => ({ s, w: 4.4, sill: LV.base - 1, spring: 5.4, arch: 'round' })).filter(o => o.s + o.w / 2 < len - .6) });
        // the lintel span over the ring walk: a flat soffit at +9.6
        const inner = CIR.top - .2, outer = CIR.moat + .2; // exact bridge collider overlap at both rims
        M.slab(sg * inner, VC - 3, sg * s0, VC + 3, LV.circle - .9, LV.circle, 'wall', false);
        M.floorPoly('paving', [[sg * inner, VC - 3], [sg * outer, VC - 3], [sg * outer, VC + 3], [sg * inner, VC + 3]], LV.circle);
      });
      parapetLine(sg * (CIR.top + .2), VC - 3, sg * CIR.moat, VC - 3, LV.circle, [sg * 32, VC]);
      parapetLine(sg * (CIR.top + .2), VC + 3, sg * CIR.moat, VC + 3, LV.circle, [sg * 32, VC]);
    }

    // ---------------------------------------------------------------- R1 (+10.5 → +13.5), the rear landing over the moat, R2 (→ +16.5)
    const RW = 10, L3 = { v0: VC + CIR.top + 15 * TREAD, v1: 0, half: 9 };
    const backRunner = axialRunner('palmette', 2, VC + CIR.top, LV.circle);
    op(M => rimStairJoint(M, RW / 2, VC + CIR.top, LV.circle, 1, backRunner));
    flight('A1 R1', 0, VC + CIR.top, 0, RW, LV.circle, LV.tier, { base: LV.ring - .2, cheekBase: LV.ring - .2, runner: backRunner });
    L3.v1 = L3.v0 + 6.2;
    col(rectL(-L3.half, L3.v0 - .1, L3.half, L3.v1, LV.base, LV.tier, 'rear landing', { cam: true }));
    flight('A1 R2', 0, L3.v1, 0, RW, LV.tier, LV.harbour, { base: LV.tier - .2, cheekBase: LV.tier - .2, runner: backRunner });
    op(M => {
      const len = HB.v0 - L3.v0;
      for (const sg of [-1, 1]) M.wall({ path: lineL(sg * L3.half, sg > 0 ? L3.v0 : HB.v0, sg * L3.half, sg > 0 ? HB.v0 : L3.v0), y0: LV.base, y1: LV.tier, t: 2 * L3.half, mat: 'wall', revealMat: 'arch',
        faces: { front: 1, back: 0, top: 0, ends: 0 }, voussoir: .6, band: { layer: 'frieze', h: 1.2, off: .4 },
        openings: [{ s: sg > 0 ? len / 2 + .4 : len / 2 - .4, w: 7.6, sill: LV.base - 1, spring: 2.6, arch: 'round', depth: 2 * L3.half }] });
      runnerFloor(M, L3.half, L3.v0 - .1, L3.v1, LV.tier, backRunner);
    });
    for (const sg of [-1, 1]) {
      parapetLine(sg * L3.half, L3.v0, sg * L3.half, L3.v1, LV.tier, [0, (L3.v0 + L3.v1) / 2]);
      col(obbL(sg * 7.4, (L3.v0 + L3.v1) / 2, 1.3, 1.3, 0, LV.tier, LV.tier + 11, 'pylon', { cam: true }));
      op(M => M.pylon(sg * 7.4, (L3.v0 + L3.v1) / 2, LV.tier, 11, 2.4));
      sock('A1-rear-brazier-' + (sg < 0 ? 'L' : 'R'), 'brazier', sg * 7.4, (L3.v0 + L3.v1) / 2, LV.tier + 11 + .55);
    }

    // ---------------------------------------------------------------- the harbour terrace (+16.5)
    // front wall over the moat: two culverts (through to the sea face) and two great spouts; the sea face carries the
    // imperial water stair; the ends abut the cliffs
    col(rectL(-HB.half, HB.v0, HB.half, HB.v1, LV.sea, LV.harbour, 'harbour terrace', { cam: true }));
    op(M => {
      const L = 2 * HB.half;
      M.wall({ path: lineL(-HB.half, HB.v0, HB.half, HB.v0), y0: LV.sea, y1: LV.harbour, t: HB.v1 - HB.v0, mat: 'wall', revealMat: 'arch', faces: { front: 1, back: 1, top: 0, ends: 1 }, voussoir: .7,
        band: { layer: 'frieze_gilt', h: 1.6, off: .45 },
        openings: [
          ...[-1, 1].map(sg => ({ s: HB.half + sg * HB.culvert, w: HB.culvertW, sill: LV.sea - 1, spring: 1.6, arch: 'round' })),
          ...[-1, 1].map(sg => ({ s: HB.half + sg * HB.spout, w: 2.2, sill: 12.3, spring: 13, depth: 1.45, arch: 'round' }))] , L });
      for (const [l, r] of [[-HB.half, -46.25], [-40.75, -5.75], [5.75, 40.75], [46.25, HB.half]]) {
        M.coping(lineL(l, HB.v0, r, HB.v0), LV.harbour);
      }
      runnerFloor(M, HB.half, HB.v0, HB.v1, LV.harbour, backRunner);
    });
    for (const sg of [-1, 1]) {
      spout('A1 harbour spout', sg * HB.spout, HB.v0, Math.PI, 2.2, 12.3, 1.45, .43, .66);
      // front parapet: R2's opening, the side flights' openings; sea parapet: the stair heads
      const onTerrace = [sg * 20, (HB.v0 + HB.v1) / 2];
      parapetLine(sg * 5.75, HB.v0, sg * 40.75, HB.v0, LV.harbour, onTerrace);
      parapetLine(sg * 46.25, HB.v0, sg * HB.half, HB.v0, LV.harbour, onTerrace);
      parapetLine(sg * HB.half, HB.v1, sg * STAIR.top[1], HB.v1, LV.harbour, onTerrace);
      parapetLine(sg * STAIR.top[0], HB.v1, sg * .001, HB.v1, LV.harbour, onTerrace);
      for (const v of [HB.v0 + 5.5, HB.v1 - 5.5]) {
        col(obbL(sg * 12, v, 1.45, 1.45, 0, LV.harbour, LV.harbour + 12, 'pylon', { cam: true }));
        op(M => M.pylon(sg * 12, v, LV.harbour, 12, 2.6));
        sock('A1-harbour-brazier-' + (sg < 0 ? 'L' : 'R') + Math.round(v), 'brazier', sg * 12, v, LV.harbour + 12 + .55);
      }
      for (let k = 0; k < 4; k++) {                        // four a side, evenly from 3 m inside each end of the way
        const v = HB.v0 + 3 + k * (HB.v1 - HB.v0 - 6) / 3;
        sock('A1-way-brazier-' + (sg < 0 ? 'L' : 'R') + Math.round(v), 'brazier', sg * 5, v, LV.harbour, { plinth: .9 });
      }
      sock('A1-harbour-tents-' + (sg < 0 ? 'L' : 'R'), 'market', sg * 30, (HB.v0 + HB.v1) / 2, LV.harbour, { area: [16, 14] });
      // banners: at the head of the flight from the circle, and at the heads of the water stair (seen from the terrace)
      sock('A1-harbour-banner-' + (sg < 0 ? 'L' : 'R'), 'banner', sg * 8.4, HB.v0 + 2.4, LV.harbour, { face: Math.PI });
      for (const [j, du] of [STAIR.top[0] - .7, STAIR.top[1] + .7].entries()) sock('A1-stair-banner-' + (sg < 0 ? 'L' : 'R') + j, 'banner', sg * du, HB.v1 - 1.4, LV.harbour, { face: Math.PI });
    }
    sock('A1-processional-way', 'inlay', 0, (HB.v0 + HB.v1) / 2, LV.harbour, { width: 7, length: HB.v1 - HB.v0 });
    // the harbour terrace's trees: the two ancient ones at its ends against the cliffs (they frame the terrace from the
    // sea and from the circle), two of the medium ones by its north parapet, clear of the pylons and the stalls
    roundBed('A1-harbour-ancient-L', -41.4, 114.2, LV.harbour, 6.3, .55, { tree: 'M1_AncientTree1' });
    roundBed('A1-harbour-ancient-R', 41.4, 114.0, LV.harbour, 6.3, .55, { tree: 'M1_AncientTree2' });
    for (const sg of [-1, 1]) planter('A1-harbour-tree-' + (sg < 0 ? 'L' : 'R'), 'treebed', sg * 19, 121.6, LV.harbour, 2.4, 0, .45, { tree: 'M1_Tree2' });

    // ---------------------------------------------------------------- the imperial water stair, the quay (+2) and the pier
    // shelf in front of the sea wall (v 124 … 129.5): from each stair head (+16.5) a flight down toward the axis, a landing
    // over the culvert's outlet (+9.25), a second flight to the quay
    const SV = (HB.v1 + HB.shelf - .7) / 2, SWd = HB.shelf - .7 - HB.v1;     // the treads' centre line and width (the outer cheek beyond)
    for (const sg of [-1, 1]) {
      const lam = sg * Math.PI / 2;
      col(obbL(sg * (STAIR.top[0] + STAIR.top[1]) / 2, (HB.v1 + HB.shelf) / 2, (HB.shelf - HB.v1) / 2, (STAIR.top[1] - STAIR.top[0]) / 2 + .05, lam, LV.sea, LV.harbour, 'stair head'));
      col(obbL(sg * (STAIR.mid[0] + STAIR.mid[1]) / 2, (HB.v1 + HB.shelf) / 2, (HB.shelf - HB.v1) / 2, (STAIR.mid[1] - STAIR.mid[0]) / 2 + .05, lam, LV.sea, STAIR.midY, 'stair landing'));
      flight('A1 water stair ' + (sg < 0 ? 'L' : 'R') + ' upper', sg * STAIR.mid[1], SV, lam, SWd, STAIR.midY, LV.harbour, { base: LV.sea, cheeks: sg > 0 ? [1, 0] : [0, 1], cheekBase: LV.sea, underflight: .80 });
      flight('A1 water stair ' + (sg < 0 ? 'L' : 'R') + ' lower', sg * STAIR.low, SV, lam, SWd, LV.quay, STAIR.midY, { base: LV.sea, cheeks: sg > 0 ? [1, 0] : [0, 1], cheekBase: LV.sea, underflight: .80 });
      const head = [sg * (STAIR.top[0] + STAIR.top[1]) / 2, (HB.v1 + HB.shelf) / 2], mid = [sg * (STAIR.mid[0] + STAIR.mid[1]) / 2, (HB.v1 + HB.shelf) / 2];
      parapetLine(sg * STAIR.top[0], HB.shelf, sg * STAIR.top[1], HB.shelf, LV.harbour, head);
      parapetLine(sg * STAIR.top[1], HB.shelf, sg * STAIR.top[1], HB.v1, LV.harbour, head);
      parapetLine(sg * STAIR.mid[0], HB.shelf, sg * STAIR.mid[1], HB.shelf, STAIR.midY, mid);
      walk(sg * 8, HB.v1 - .2, sg * (STAIR.top[1] + .2), HB.shelf + .2);
    }
    op(M => {
      // the shelf's sea face: its top follows the flights (the cheeks stand on it); arches over the culvert outlets
      const s0 = -STAIR.top[1], prof = s => {
        const u = Math.abs(s + s0);
        if (u >= STAIR.top[0]) return LV.harbour; if (u >= STAIR.mid[1]) return lerp(STAIR.midY, LV.harbour, (u - STAIR.mid[1]) / (STAIR.top[0] - STAIR.mid[1]));
        if (u >= STAIR.mid[0]) return STAIR.midY; if (u >= STAIR.low) return lerp(LV.quay, STAIR.midY, (u - STAIR.low) / (STAIR.mid[0] - STAIR.low)); return LV.quay;
      };
      const L = 2 * STAIR.top[1], br = [STAIR.top[1] - STAIR.top[0], STAIR.top[1] - STAIR.mid[1], STAIR.top[1] - STAIR.mid[0], STAIR.top[1] - STAIR.low, STAIR.top[1] + STAIR.low, STAIR.top[1] + STAIR.mid[0], STAIR.top[1] + STAIR.mid[1], STAIR.top[1] + STAIR.top[0]];
      M.wall({ path: lineL(STAIR.top[1], HB.shelf, -STAIR.top[1], HB.shelf), y0: LV.sea, y1: prof, breaks: br, t: HB.shelf - HB.v1, mat: 'wall', layer: 'masonry', revealMat: 'arch', faces: { front: 1, ends: 1 }, voussoir: .44, plainVoussoir: true,
        openings: [-1, 1].map(sg => ({ s: STAIR.top[1] + sg * HB.culvert, w: HB.culvertW, sill: LV.sea - 1, spring: 1.6, arch: 'round', depth: HB.shelf - HB.v1 })) });
      for (const sg of [-1, 1]) {
        M.floorPoly('paving', [[sg * STAIR.top[0], HB.v1], [sg * STAIR.top[1], HB.v1], [sg * STAIR.top[1], HB.shelf], [sg * STAIR.top[0], HB.shelf]], LV.harbour);
        M.floorPoly('paving', [[sg * STAIR.mid[0], HB.v1], [sg * STAIR.mid[1], HB.v1], [sg * STAIR.mid[1], HB.shelf], [sg * STAIR.mid[0], HB.shelf]], STAIR.midY);
      }
      // the quay: a block in front of the shelf, its curb on the water
      M.wall({ path: lineL(HB.quayHalf, HB.quayV, -HB.quayHalf, HB.quayV), y0: LV.sea, y1: LV.quay, t: HB.quayV - HB.v1, mat: 'wall', layer: 'masonry', faces: { front: 1, ends: 1 } });
      M.floorPoly('paving', [[-HB.quayHalf, HB.v1 - .1], [HB.quayHalf, HB.v1 - .1], [HB.quayHalf, HB.quayV], [-HB.quayHalf, HB.quayV]], LV.quay);
      M.coping(lineL(HB.quayHalf, HB.quayV, -HB.quayHalf, HB.quayV), LV.quay);
    });
    col(rectL(-HB.quayHalf, HB.v1 - .1, HB.quayHalf, HB.quayV, LV.sea, LV.quay, 'quay', { cam: true }));
    walk(-HB.quayHalf, HB.v1 - .2, HB.quayHalf, HB.quayV + .2);
    for (const sg of [-1, 1]) for (const u of [4.8, 7.6]) sock('A1-bollard-' + (sg < 0 ? 'L' : 'R') + u, 'bollard', sg * u, HB.quayV - .5, LV.quay);
    // the steps down to the deck (.5): the pier itself is the stage's mooring M1 (its deck, berth and basin)
    flight('A1 pier steps', 0, PIER.root, Math.PI, 4, LV.deck, LV.quay, { base: LV.sea, cheekBase: LV.sea, front: true, cheekH: .6 });
    walk(-2.4, HB.quayV - .2, 2.4, PIER.root + .3);
    sock('A1-ship', 'ship', -4.1, PIER.root + PIER.length - 4.5, 0, { yaw: THETA });

    // ---------------------------------------------------------------- the side terraces (crescents round the platform)
    // promenade +10.5 (ρ 41 … 47) behind the moat wall, seven tiers to +13.5 (ρ 47 … 53), the upper walkway +13.5 against
    // the cliff (ρ 53 … 57.5); its flight rises to the harbour terrace's corner
    for (const sg of [-1, 1]) {
      const S = SIDE, gBr = ang(CIR.moat, 3.1);
      col(arcL(sg, CIR.moat, CIR.promenade + .05, S.front, S.back, LV.base, LV.circle, 'promenade'));
      col(arcL(sg, CIR.promenade, CIR.tiers + .05, S.front, S.tierFront, LV.base, LV.circle, 'promenade end'));
      col(arcL(sg, CIR.promenade, CIR.tiers + .05, S.tierBack, S.back, LV.base, LV.circle, 'promenade end'));
      const th = (LV.tier - LV.circle) / S.tiers, td = (CIR.tiers - CIR.promenade) / S.tiers;
      for (let k = 0; k < S.tiers; k++) col(arcL(sg, CIR.promenade + k * td, CIR.promenade + (k + 1) * td + .02, S.tierFront, S.tierBack, LV.base, LV.circle + (k + 1) * th, 'tier'));
      // the tier block's ends: sloped cheeks (nothing to drop from onto the promenade's ends)
      for (const [phi, side] of [[S.tierFront, -1], [S.tierBack, 1]]) {
        const a = pol(sg, CIR.promenade - .3, phi), b = pol(sg, CIR.tiers, phi);
        cheekLine(a[0], a[1], b[0], b[1], pol(sg, (CIR.promenade + CIR.tiers) / 2, phi + side * .05), .6, LV.circle - .3, LV.circle + .9, LV.tier + .9);
      }
      col(arcL(sg, CIR.tiers, CIR.walk, S.front, S.walkBack, LV.base, LV.tier, 'side walkway'));
      skinArc(sg, CIR.moat, S.front, S.back, LV.base, LV.circle, 'in');
      op(M => {
        M.wall({ path: arcPath(sg, CIR.moat, S.front, S.back, 'in'), y0: LV.base, y1: LV.circle, t: 2.2, mat: 'wall', revealMat: 'arch', voussoir: .32, faces: { front: 1, ends: 0 }, band: { layer: 'frieze', h: 1.1, off: .35 },
          openings: [-30, 16].map(a => ({ s: CIR.moat * ((a * DEG) - S.front), w: 2.25, sill: 6.4, spring: 7.3, depth: 1.4, arch: 'round' })) });
        M.copingArc(sg, CIR.moat, S.front, S.back, LV.circle, 'in');
        const prom = polar('paving', (CIR.moat + CIR.promenade) / 2, false), ends = polar('paving', (CIR.promenade + CIR.tiers) / 2, false);
        M.floorArc('paving', sg, CIR.moat, CIR.promenade, S.front, S.back, LV.circle, prom, true);
        M.floorArc('paving', sg, CIR.promenade, CIR.tiers, S.front, S.tierFront, LV.circle, ends, true);
        M.floorArc('paving', sg, CIR.promenade, CIR.tiers, S.tierBack, S.back, LV.circle, ends, true);
        M.tiers(sg, CIR.promenade, CIR.tiers, S.tierFront, S.tierBack, LV.circle, LV.tier, S.tiers);
        M.floorArc('paving', sg, CIR.tiers, CIR.walk + .8, S.front, S.walkBack, LV.tier, polar('cobble', (CIR.tiers + CIR.walk) / 2, false), true);
        // the walkway's retaining faces where it overhangs the promenade's ends (+10.5 → +13.5)
        const small = { layer: 'frieze_small', h: .7, off: .25 };
        M.wall({ path: arcPath(sg, CIR.tiers, S.front, S.tierFront, 'in'), y0: LV.circle - .2, y1: LV.tier, t: 1, mat: 'wall', faces: { front: 1, ends: 0 }, band: small });
        M.wall({ path: arcPath(sg, CIR.tiers, S.tierBack, S.walkBack, 'in'), y0: LV.circle - .2, y1: LV.tier, t: 1, mat: 'wall', faces: { front: 1, ends: 0 }, band: small });
        // the crescent's ends over the water: radial retaining faces (front and back)
        M.radialEnd(sg, CIR.moat, CIR.tiers, S.front, LV.base, LV.circle, -1);
        M.radialEnd(sg, CIR.tiers, CIR.cliff + 1.5, S.front, LV.base, LV.tier, -1);
        M.radialEnd(sg, CIR.moat, CIR.tiers, S.back, LV.base, LV.circle, 1);
        M.radialEnd(sg, CIR.tiers, CIR.cliff + 1.5, S.walkBack, LV.base, LV.tier, 1);
      });
      skinArc(sg, CIR.tiers, S.front, S.tierFront, LV.circle - .2, LV.tier, 'in', .8);
      skinArc(sg, CIR.tiers, S.tierBack, S.walkBack, LV.circle - .2, LV.tier, 'in', .8);
      parapetArc(sg, CIR.moat, S.front + ang(CIR.moat, .3), -gBr, LV.circle, 'in');
      parapetArc(sg, CIR.moat, gBr, S.back - ang(CIR.moat, .3), LV.circle, 'in');
      // the crescent's ends: parapets along the radial edges (front: promenade, walkway; back: promenade)
      radialParapet(sg, CIR.moat, CIR.tiers, S.front, LV.circle, 1);
      radialParapet(sg, CIR.tiers, CIR.walk, S.front, LV.tier, 1);
      radialParapet(sg, CIR.moat, CIR.promenade - .2, S.back, LV.circle, -1);
      // the walkway's inner edge over the promenade's ends (+13.5 over +10.5)
      parapetArc(sg, CIR.tiers, S.front + ang(CIR.tiers, .6), S.tierFront, LV.tier, 'in');
      parapetArc(sg, CIR.tiers, S.tierBack, S.walkBack - ang(CIR.tiers, .3), LV.tier, 'in');
      for (const a of [-30, 16]) { const [fu, fv] = pol(sg, CIR.moat, a * DEG); spout('A1 side spout', fu, fv, Math.atan2(-sg * Math.cos(a * DEG), -Math.sin(a * DEG)), 2.25, 6.4, 1.4, .38, .72); }
      // the planters of the promenade; the one on the side bridge's axis stands back at the tiers' foot, ending the
      // bridge's view and leaving the landing clear
      for (const a of [-40, -20, 0, 20]) { const [pu, pv] = pol(sg, CIR.moat + (a ? 1.6 : 3.8), a * DEG); planter('A1-side-planter-' + (sg < 0 ? 'L' : 'R') + a, 'planter', pu, pv, LV.circle, 1.7, radial(pu, pv), .55); }
      // the side flight (+13.5 → +16.5) to the harbour terrace's corner, its outer flank closed to the cliff
      flight('A1 side flight ' + (sg < 0 ? 'L' : 'R'), sg * 43.5, HB.v0 - 15 * TREAD, 0, 4, LV.tier, LV.harbour, { base: LV.base, cheekBase: LV.base });
      // Use the exact same envelope for the roof and collider; the old roof
      // stopped 10 cm short on both edges beside the upper side-stair landings.
      const bu = 47.9, hw = 1.8, hd = 4.2;
      col(obbL(sg * bu, HB.v0 - hd, hw, hd, 0, LV.base, LV.harbour, 'corner bastion', { cam: true }));
      op(M => M.slab(sg * (bu - hw), HB.v0 - hd * 2, sg * (bu + hw), HB.v0, LV.base, LV.harbour, 'wall', 'paving'));
      // the crescent's back: below the walkway end, a retaining wall to the moat lobe
      const b0 = pol(sg, CIR.moat, S.back), b1 = [sg * 41.5, HB.v0 - 15 * TREAD];
      op(M => M.wall({ path: lineL(b0[0], b0[1], b1[0], b1[1]), y0: LV.base, y1: LV.circle, t: 2, mat: 'wall', faces: { front: 1, ends: 0 }, flip: sg > 0, band: { layer: 'frieze', h: 1.1, off: .35 } }));
    }
    function radialParapet(sg, r0, r1, phi, floor, side) {     // side: the crescent lies at φ + side · …
      const a = pol(sg, r0, phi), b = pol(sg, r1, phi);
      parapetLine(a[0], a[1], b[0], b[1], floor, pol(sg, (r0 + r1) / 2, phi + side * .05));
    }

    // ---------------------------------------------------------------- the waterfalls from the cliffs (sockets of the curtain)
    // placed on the curtain below; the reliefs too: two Lamassu reliefs over the crescent walks, each set in a dressed
    // vertical face cut into the cliff (RELIEF below). width × (y1 − y0) is the relief's front, standing on the walk
    // (the M1 dressing scales its relief block to it: abzu-m1-dressing.js PIECES.M1_Lamassu.relief); `plinth` the
    // height of the block's plinth there, where the frame's pilasters stand (reliefFrame)
    const reliefs = [
      { id: 'A1-lamassu-L', side: -1, v: 34, width: 18, y0: LV.tier, y1: LV.tier + 14.58, plinth: 3.78 },
      { id: 'A1-lamassu-R', side: 1, v: 44, width: 18, y0: LV.tier, y1: LV.tier + 14.58, plinth: 3.78 }];
    const cliffFalls = [{ side: 1, v: 1.5, width: 3.4 }, { side: -1, v: 15, width: 2.8 }, { side: -1, v: -13.5, width: 2.4 }, { side: 1, v: 84, width: 2.2 }];

    // ---------------------------------------------------------------- the transit gate, the mooring, spawns
    const machine = W(0, -.58), ring = W(0, 0);
    const gate = { ring, machine, top: LV.gate, face: THETA, yaw: THETA - Math.PI, frame: (([x, z]) => [x, LV.gate, z])(W(0, 10)) };   // frame: [x, y, z]
    col(Object.assign({ disc: true, cx: machine[0], cz: machine[1], r: 4.6, y0: LV.gate - 1.2, y1: LV.gate + .4, tag: 'gate dais', cam: false }));
    col(obbW(machine[0], machine[1], 4.37, 1.48, gate.yaw, LV.gate + .4, LV.gate + 8.4, 'transit gate', { cam: true }));
    const shore = W(0, PIER.root), tip = W(0, PIER.root + PIER.length), approach = W(0, PIER.root + PIER.length + 6.2), anchor = W(0, (HB.v1 + HB.quayV) / 2);
    const dock = { id: 'M1', area: 'A1', anchor, shore, tip, approach, length: PIER.length, width: PIER.width, yaw: THETA };
    const at = (u, v, y, face) => { const [x, z] = W(u, v); return [x, y, z, face]; };
    const spawns = {
      A1: at(0, 5.4, LV.gate, THETA),
      A1C: at(0, VC - 12, LV.circle, THETA),
      A1H: at(0, HB.v0 + 4, LV.harbour, THETA),
      A1Q: at(0, (HB.v1 + HB.quayV) / 2 + .6, LV.quay, THETA),
      A1S: at(26, VC - 30, LV.circle, THETA + 40 * DEG)
    };
    spawns.A1S = (() => { const [pu, pv] = pol(1, (CIR.moat + CIR.promenade) / 2, -30 * DEG); return at(pu, pv, LV.circle, YAW(-Math.PI / 2 + 0 * DEG) + 0); })();
    const landing = at(0, (HB.v1 + HB.quayV) / 2, LV.quay, THETA);
    // the axis route (the region's walk line): gate, platform, harbour terrace, quay
    const route = [[0, 5.4, LV.gate], [0, VC, LV.circle], [0, HB.v0 + 4, LV.harbour], [0, (HB.v1 + HB.quayV) / 2, LV.quay]].map(([u, v, y]) => [...W(u, v), y]);

    return { colliders, walks, flights, falls, sockets, ops, skins, reliefs, cliffFalls, gate, dock, spawns, landing, route };
  }

  // ============================================================================ paths for the wall generator (world)
  // path: { L, at(s) → [x, z], n(s) → [nx, nz] (the front face's outward normal), t(s) → tangent, curved }
  function lineL(u0, v0, u1, v1) {
    const a = W(u0, v0), b = W(u1, v1), L = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / L, tz = (b[1] - a[1]) / L;
    // the front normal: right of the run (looking along it), i.e. (−tz, tx) in x–z
    return { L, curved: false, at: s => [a[0] + tx * s, a[1] + tz * s], n: () => [-tz, tx], t: () => [tx, tz] };
  }
  // an arc of the platform's circles: σ the side, ρ the face radius, φ0 → φ1; facing 'out' (normal away from C) or 'in'
  function arcPath(sg, rho, p0, p1, facing) {
    const L = rho * (p1 - p0), out = facing === 'out' ? 1 : -1;
    const local = s => { const p = p0 + s / rho; return [sg * Math.cos(p), Math.sin(p)]; };
    return { L, curved: true, rho, at: s => { const [cu, cv] = local(s); return W(cu * rho, VC + cv * rho); },
      n: s => { const [cu, cv] = local(s); return NW(cu * out, cv * out); },
      t: s => { const p = p0 + s / rho; return NW(-sg * Math.sin(p), Math.cos(p)); } };
  }

  // ============================================================================ the cliff line and the terrain
  // the curtain's face line in the axis frame (right side; the left side mirrors it with its own noise), from the
  // lake flank round the back to the other lake flank; its crest height by position
  const RIGHT = [[0, -18.6], [9, -18.6], [17, -17.6], [22.5, -14.8], [26, -9.5], [27.6, -2], [28.3, 6], [29.6, 12.4],
    ...[-52, -42, -30, -15, 0, 15, 28].map(a => pol(1, CIR.cliff, a * DEG)),
    [51.2, 98.5], [50.4, 104], [50.1, 112], [50.1, 120], [50.3, 124.2], [49.6, 131], [47.8, 139], [46, 147], [44.8, 154], [49, 159.5], [57, 162]];
  const SEA = 124.3;                                     // the sea wall line: the bowl closes here
  function catmull(pts, step) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(c => .5 * ((2 * p1[c]) + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }
  const crestOf = (v, side) => {
    const base = v < -8 ? 54 : v < 20 ? lerp(54, 47, (v + 8) / 28) : v < 64 ? lerp(47, 44, (v - 20) / 44) : v < 104 ? lerp(44, 38, (v - 64) / 40)
      : v < SEA ? lerp(38, 33, (v - 104) / 20) : v < 160 ? lerp(33, 17, (v - SEA) / 36) : 14;
    return base + (side < 0 ? 2.5 : 0);
  };
  function curtainLine() {
    const right = catmull(RIGHT, 1.2), left = right.map(([u, v]) => [-u, v]).reverse();
    const pts = [...left, ...right.slice(1)];
    // arc length, normals (out of the bowl = into the rock), crest height with noise, notches at the cliff falls
    const line = [];
    let s = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], tu = b[0] - a[0], tv = b[1] - a[1], tl = Math.hypot(tu, tv) || 1;
      // walking the line left flank → back → right flank the rock lies to the right of the run: n = (tv, −tu)
      const [u, v] = pts[i], side = u < 0 ? -1 : 1;
      const noise = (fbm(s / 23 + (side < 0 ? 40 : 0), 3.7) - .5) * 11 + (ridged(s / 9, 1.3) - .5) * 3;
      line.push({ u, v, s, nu: tv / tl, nv: -tu / tl, side, top: crestOf(v, side) + noise });
    }
    // the ends sink into the shore (no open edge of the curtain shows)
    const S = s;
    for (const L of line) L.top = lerp(2.5, L.top, sstep(0, 10, Math.min(L.s, S - L.s)));
    for (const L of line) { const [x, z] = W(L.u, L.v), [nx, nz] = NW(L.nu, L.nv); Object.assign(L, { x, z, nx, nz }); }
    return line;
  }
  const LINE = curtainLine();
  // the bowl (A1's zone: walkable mask, carving): the curtain from the sea line round the back to the sea line
  const BOWL_LOCAL = (() => { const inner = LINE.filter(p => p.v <= SEA); return [...inner.map(p => [p.u, p.v]), [inner[inner.length - 1].u, SEA], [inner[0].u, SEA]]; })();
  const BOWL = BOWL_LOCAL.map(([u, v]) => W(u, v));
  // the basin before the water stair, added to the lake: from the sea line between the two lake flanks
  const BASIN_LOCAL = (() => {
    const L = LINE.filter(p => p.u < 0 && p.v >= SEA - .5 && p.v <= 156).map(p => [p.u + .6, p.v]).sort((a, b) => a[1] - b[1]);
    const Rt = LINE.filter(p => p.u > 0 && p.v >= SEA - .5 && p.v <= 156).map(p => [p.u - .6, p.v]).sort((a, b) => b[1] - a[1]);
    return [[L[0][0], SEA], ...L, [L[L.length - 1][0], 157.5], [Rt[0][0], 157.5], ...Rt, [Rt[Rt.length - 1][0], SEA]];
  })();
  const BASIN = BASIN_LOCAL.map(([u, v]) => W(u, v));

  function inPoly(poly, x, z) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, az] = poly[j], [bx, bz] = poly[i];
      if ((az > z) !== (bz > z) && x < ax + (z - az) / (bz - az) * (bx - ax)) inside = !inside;
    }
    return inside;
  }
  // the nearest point of the curtain line: distance, crest height, arc length (a 4 m bucket index over the line)
  const BUCKET = 6, buckets = new Map();
  for (let i = 0; i + 1 < LINE.length; i++) {
    const a = LINE[i], b = LINE[i + 1];
    for (let bx = Math.floor((Math.min(a.x, b.x) - 60) / BUCKET); bx <= Math.floor((Math.max(a.x, b.x) + 60) / BUCKET); bx++) {
      for (let bz = Math.floor((Math.min(a.z, b.z) - 60) / BUCKET); bz <= Math.floor((Math.max(a.z, b.z) + 60) / BUCKET); bz++) {
        const k = bx * 65536 + bz; let l = buckets.get(k); if (!l) buckets.set(k, l = []); l.push(i);
      }
    }
  }
  function nearestLine(x, z, far = false) {
    const list = far ? null : buckets.get(Math.floor(x / BUCKET) * 65536 + Math.floor(z / BUCKET));
    let best = Infinity, top = 0, s = 0, side = 1, k = 0;
    const visit = i => {
      const a = LINE[i], b = LINE[i + 1], ex = b.x - a.x, ez = b.z - a.z;
      const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1), d = Math.hypot(x - a.x - ex * t, z - a.z - ez * t);
      if (d < best) { best = d; top = lerp(a.top, b.top, t); s = lerp(a.s, b.s, t); side = a.side; k = i + t; }
    };
    if (list) list.forEach(visit); else for (let i = 0; i + 1 < LINE.length; i++) visit(i);
    return { d: best, top, s, side, k };
  }
  // the curtain's face: its displacement toward the bowl (≥ 0: strata ledges, joints, buttresses) at girth s, height y;
  // the batter (the face leans back with height, and rounds over at the crest)
  function cliffDisp(s, y) {
    const layer = 3.4 + 2.2 * vnoise(s / 40, 7.7), ph = vnoise(s / 17, 3.3) * 2.2, f = ((y + ph) / layer) % 1, t = f < 0 ? f + 1 : f;
    const strata = .75 * (t < .82 ? t / .82 : (1 - t) / .18), joint = .55 * Math.pow(Math.abs(Math.sin(s / 2.9 + 2.4 * vnoise(s / 11, y / 17))), 4);
    const butt = 1.3 * fbm(s / 21 + 3, y / 26 + 1, 3);
    return Math.max(0, strata + butt - joint - .25);
  }
  const cliffBatter = (y, top) => .055 * Math.max(0, y) + 1.4 * sstep(top - 4, top, y);
  // the relief faces (see the design below): the plane's offset from the line (− toward the bowl), the band of
  // dressed face round the relief's front, the recess inside it (all metres; band and recess > one curtain cell)
  const RELIEF = Object.freeze({ face: -.6, edge: 2.7, deep: .9 });
  // where a curtain vertex (line point q, height y) falls on a relief face: null, or { dd, deep, u, w } (dd: its
  // offset along q's normal onto the plane, plus the recess when deep; u, w the decal's coordinates)
  function reliefAt(reliefs, q, y) {
    for (const r of reliefs) {
      if (q.side !== r.side || r.bx === undefined) continue;
      const k = q.nx * r.bx + q.nz * r.bz;                 // −1 when the column faces the relief's way
      if (k > -.5) continue;
      const dd = -((q.x - r.px) * r.bx + (q.z - r.pz) * r.bz) / k;
      const a = (q.x + q.nx * dd - r.px) * r.bz - (q.z + q.nz * dd - r.pz) * r.bx, hw = r.width / 2;
      if (Math.abs(a) > hw + RELIEF.edge || y > r.y1 + RELIEF.edge || y < r.y0 - 4) continue;
      const deep = Math.abs(a) < hw - RELIEF.edge && y < r.y1 - RELIEF.edge;
      return { dd: dd + (deep ? RELIEF.deep : 0), deep, u: .5 + a / r.width, w: (y - r.y0) / (r.y1 - r.y0) };
    }
    return null;
  }
  // the crest is lowered at the cliff falls (a notch) and around nothing else
  function fallNotch(s) { let n = 0; for (const f of CLIFF_FALLS) n = Math.max(n, 4.5 * (1 - sstep(f.width * .6, f.width * 2.2, Math.abs(s - f.s)))); return n; }
  let CLIFF_FALLS = [];

  // terrain carving over the stage's 2 m grid (called by abzu-world.js buildGrid, after the lake is carved):
  //   inside the bowl: the moat bed; behind the curtain: low for 3.5 m (hidden), then the crest, a craggy rim and a
  //   ridge that blends into the relief; nodes of other regions and of the lake are left alone; `away(x, z)` gives the
  //   distance to the nearest other walkable region (the rim falls back to the relief near it)
  function carve(g, opt) {
    const { h, paint, reserved, zone, nx, nz, minX, minZ, cell } = g, { PAINT, ZONE, A1, away } = opt;
    const [bx0, bx1, bz0, bz1] = LINE.reduce((b, p) => [Math.min(b[0], p.x), Math.max(b[1], p.x), Math.min(b[2], p.z), Math.max(b[3], p.z)], [Infinity, -Infinity, Infinity, -Infinity]);
    const M = 70, i0 = Math.max(0, Math.floor((bx0 - M - minX) / cell)), i1 = Math.min(nx - 1, Math.ceil((bx1 + M - minX) / cell));
    const j0 = Math.max(0, Math.floor((bz0 - M - minZ) / cell)), j1 = Math.min(nz - 1, Math.ceil((bz1 + M - minZ) / cell));
    let changed = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i, x = minX + i * cell, z = minZ + j * cell, zn = zone[k];
      if (zn === A1) {                                    // the bowl: the moat bed (a gentle variation under the water)
        const [u, v] = UV(x, z);
        h[k] = LV.bed - .2 * fbm(u / 7, v / 7, 2); paint[k] = PAINT.mud; reserved[k] = 1; changed++;
        continue;
      }
      if (zn === ZONE.water) {                            // the basin: the ground under the shelf, the quay and the pier steps
        const [u, v] = UV(x, z), au = Math.abs(u);
        if (v > SEA - 1 && ((v < HB.shelf + .6 && au < STAIR.top[1] + 1) || (v < HB.quayV + .6 && au < HB.quayHalf + .6) || (v < PIER.root && au < 2.7))) {
          h[k] = Math.max(h[k], LV.bed); paint[k] = PAINT.mud; reserved[k] = 1; changed++;
        }
        continue;
      }
      if (zn !== ZONE.barrier) continue;                  // the other regions
      const near = nearestLine(x, z);
      if (near.d > M) continue;
      const e = near.d, top = near.top - fallNotch(near.s);
      let y;
      if (e < 3.5) y = LV.bed;
      else if (e < 5.5) y = lerp(LV.bed, top - .4, (e - 3.5) / 2);
      else {
        const crag = (ridged(x / 13, z / 13) - .45) * 7, crest = (7 + 9 * ridged(x / 31 + 5, z / 31)) * sstep(6, 18, e) * (1 - sstep(24, 60, e));
        y = top - .4 + Math.max(0, crag) * sstep(5.5, 9, e) + crest;
        const keep = 1 - sstep(30, M, e), off = away ? sstep(6, 34, away(x, z)) : 1;   // back to the relief far out and near the other regions
        y = Math.max(h[k], lerp(h[k], y, keep * off));
        if (e < 8) y = Math.max(y, top - .4);
      }
      h[k] = y; paint[k] = PAINT.rock; reserved[k] = 1; changed++;
    }
    return changed;
  }

  // ============================================================================ geometry (needs THREE)
  // placeholder colours (sRGB, the fallback when the cladding cannot load): neutral stone, the cliff near the terrain's rock
  const MATS = Object.freeze({
    paving: { color: 0xa89a82, name: 'A1_Paving' }, inlay: { color: 0x8a8271, name: 'A1_PavingInlay' }, medallion: { color: 0x6f7a8c, name: 'A1_Medallion' },
    wall: { color: 0x9c8d75, name: 'A1_RetainingWall' },
    trim: { color: 0xb3a68e, name: 'A1_Trim' }, parapet: { color: 0xa29580, name: 'A1_Parapet' }, tread: { color: 0xaea18a, name: 'A1_StairTread' },
    riser: { color: 0x8a7e6b, name: 'A1_StairRiser' }, arch: { color: 0x7a7062, name: 'A1_ArchIntrados' }, pylon: { color: 0x9e8f77, name: 'A1_Pylon' },
    cliff: { color: 0x7b7266, name: 'A1_Cliff' }, cliffTop: { color: 0x70695e, name: 'A1_CliffCrest' }, relief: { color: 0x857b6c, name: 'A1_ReliefPanel' }
  });
  function Mesher(T, auditSolids) {
    const parts = new Map();
    // each slot: positions, normals, uv (metres or tile units), clad (band u, band v, band layer, stone layer: CLAD)
    const plain = stone => [0, -1, 0, STONE[stone]];
    // src: the primitive call each triangle came from (the coplanar pass compares faces of different calls only)
    let SRC = 0;
    const sealed = new Map(); // sources whose boundary must never be cut or recessed
    const P = mat => { let p = parts.get(mat); if (!p) parts.set(mat, p = { pos: [], nor: [], uv: [], cl: [], idx: [], src: [], def: plain(SLOT_STONE[mat] || 'paving') }); return p; };
    const vtx = (p, x, y, z, n, u, w, c) => { const q = c || p.def; p.pos.push(x, y, z); p.nor.push(n[0], n[1], n[2]); p.uv.push(u, w); p.cl.push(q[0], q[1], q[2], q[3]); return p.pos.length / 3 - 1; };
    // a triangle wound to face its hint normal (three.js: counter-clockwise from the front)
    function tri(p, a, b, c, hint) {
      const A = p.pos, ax = A[a * 3], ay = A[a * 3 + 1], az = A[a * 3 + 2];
      const ux = A[b * 3] - ax, uy = A[b * 3 + 1] - ay, uz = A[b * 3 + 2] - az, vx = A[c * 3] - ax, vy = A[c * 3 + 1] - ay, vz = A[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nx * nx + ny * ny + nz * nz < 1e-12) return;
      if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) p.idx.push(a, c, b); else p.idx.push(a, b, c);
      p.src.push(SRC);
    }
    const quad = (p, a, b, c, d, hint) => { tri(p, a, b, c, hint); tri(p, a, c, d, hint); };
    const flatQuad = (mat, pts, uvs, cls) => {             // four world points [x, y, z]; normal from the first three
      const p = P(mat), [a, b, c] = pts, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
      const ids = pts.map((q, k) => vtx(p, q[0], q[1], q[2], n, uvs[k][0], uvs[k][1], cls && cls[k]));
      p.idx.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]); p.src.push(SRC, SRC);
    };
    const triangulate = (contour, holes = []) => T.ShapeUtils.triangulateShape(contour.map(q => new T.Vector2(q[0], q[1])), holes.map(h => h.map(q => new T.Vector2(q[0], q[1]))));
    // the outline of an opening in (s, y): up the left jamb, over the head (round / flat), down the right jamb
    function outline(o, y0) {
      const l = o.s - o.w / 2, r = o.s + o.w / 2, sill = Math.max(o.sill, y0), pts = [];
      pts.push({ s: l, y: sill, c: true }, { s: l, y: o.spring, c: o.arch !== 'round' });
      if (o.arch === 'round') { const n = Math.max(8, Math.round(o.w * 3)); for (let k = 1; k < n; k++) { const a = Math.PI - Math.PI * k / n; pts.push({ s: o.s + Math.cos(a) * o.w / 2, y: o.spring + Math.sin(a) * o.w / 2 }); } }
      pts.push({ s: r, y: o.spring, c: o.arch !== 'round' }, { s: r, y: sill, c: true });
      return pts;
    }
    const headOf = o => o.spring + (o.arch === 'round' ? o.w / 2 : 0);
    // ---------------------------------------------------------------- the wall: front face, back face, top, ends, openings
    function wall(spec) {
      const { path, y0, t, mat, revealMat = mat } = spec, L = spec.L && !path.curved ? Math.min(spec.L, path.L) : path.L;
      const faces = Object.assign({ front: 1, back: 0, top: 1, ends: 1 }, spec.faces || {});
      const top = typeof spec.y1 === 'function' ? spec.y1 : () => spec.y1;
      const openings = (spec.openings || []).filter(o => o.s - o.w / 2 > .05 && o.s + o.w / 2 < L - .05).sort((a, b) => a.s - b.s);
      const flip = spec.flip ? -1 : 1, nrm = s => { const n = path.n(s); return [n[0] * flip, n[1] * flip]; };
      // a point of the wall: s along, y up, depth d behind the front face (toward the back)
      const at = (s, y, d) => { const [x, z] = path.at(s), [nx, nz] = nrm(s); return [x - nx * d, y, z - nz * d]; };
      // the faces' cladding: the stone (spec.layer or the slot's), uv (s, y) unless spec.uv; a band (a frieze) from
      // `off` to `off + h` below the top, its period fitted to the run (whole repeats round a closed ring)
      const stone = STONE[spec.layer || SLOT_STONE[mat]], uvOf = spec.uv || ((s, y) => [s, y]);
      const band = spec.band ? { layer: BAND[spec.band.layer], h: spec.band.h, off: spec.band.off,
        per: bandPeriod(L, BAND_ASPECT * spec.band.h, path.curved && Math.abs(L - TAU * path.rho) < .01) } : null;
      const cladAt = (s, y) => band ? [s / band.per, (band.off + band.h - (top(s) - y)) / band.h, band.layer, stone] : [0, -1, 0, stone];
      const fv = (p, s, y, d, n) => { const [U, V] = uvOf(s, y); return vtx(p, ...at(s, y, d), n, U, V, cladAt(s, y)); };
      const dsMax = path.curved ? Math.max(.8, Math.min(1.6, path.rho * .06)) : Infinity;
      // spans: openings (with a margin) and the solid runs between; columns along each span
      const spans = []; let s0 = 0;
      for (const o of openings) {
        const a = Math.max(s0, o.s - o.w / 2 - .5), b = Math.min(L, o.s + o.w / 2 + .5);
        if (a > s0 + 1e-3) spans.push({ a: s0, b: a }); spans.push({ a, b, o }); s0 = b;
      }
      if (s0 < L - 1e-3) spans.push({ a: s0, b: L });
      const breaks = (spec.breaks || []).filter(b => b > 0 && b < L);
      const cols = (a, b) => { const n = Math.max(1, Math.ceil((b - a) / dsMax)), out = []; for (let k = 0; k <= n; k++) out.push(a + (b - a) * k / n); for (const q of breaks) if (q > a && q < b) out.push(q); return [...new Set(out)].sort((p, q) => p - q); };
      const allCols = [];
      for (const sp of spans) for (const s of cols(sp.a, sp.b)) if (!allCols.length || s > allCols[allCols.length - 1] + 1e-6) allCols.push(s);
      const side = (d, sign) => {                          // one face (d = 0 front, d = t back): its spans
        const p = P(mat);
        for (const sp of spans) {
          const cs = cols(sp.a, sp.b);
          if (!sp.o) {
            for (let k = 0; k + 1 < cs.length; k++) {
              const a = cs[k], b = cs[k + 1], na = nrm(a), nb = nrm(b);
              const ids = [[a, y0], [b, y0], [b, top(b)], [a, top(a)]].map(([s, y]) => { const n = s === a ? na : nb; return fv(p, s, y, d, [n[0] * sign, 0, n[1] * sign]); });
              const hn = nrm((a + b) / 2); quad(p, ...ids, [hn[0] * sign, 0, hn[1] * sign]);
            }
            continue;
          }
          const o = sp.o, ol = outline(o, y0), through = (o.depth ?? t) >= t - 1e-6;
          if (d > 0 && !through) {                         // the back face behind a niche is whole
            const ids = []; const ring = [[sp.a, y0], [sp.b, y0], ...cs.slice().reverse().map(s => [s, top(s)])];
            const tris = triangulate(ring);
            for (const [s, y] of ring) { const n = nrm(s); ids.push(fv(p, s, y, d, [n[0] * sign, 0, n[1] * sign])); }
            const hn = nrm((sp.a + sp.b) / 2);
            for (const f of tris) tri(p, ids[f[0]], ids[f[1]], ids[f[2]], [hn[0] * sign, 0, hn[1] * sign]);
            continue;
          }
          const notch = o.sill <= y0 + 1e-3;
          let contour, holes = [];
          const topRun = cs.slice().reverse().map(s => [s, top(s)]);
          if (notch) contour = [[sp.a, y0], ...ol.map(q => [q.s, q.y]), [sp.b, y0], ...topRun];
          else { contour = [[sp.a, y0], [sp.b, y0], ...topRun]; holes = [ol.map(q => [q.s, q.y])]; }
          const flat = [...contour, ...holes.flat()], tris = triangulate(contour, holes), ids = flat.map(([s, y]) => { const n = nrm(s); return fv(p, s, y, d, [n[0] * sign, 0, n[1] * sign]); });
          const hn = nrm(o.s);
          for (const f of tris) tri(p, ids[f[0]], ids[f[1]], ids[f[2]], [hn[0] * sign, 0, hn[1] * sign]);
        }
      };
      if (faces.front) side(0, 1);
      if (faces.back) side(t, -1);
      // reveals (intrados, jambs) and the niche backs
      for (const o of openings) {
        const ol = outline(o, y0), depth = Math.min(o.depth ?? t, t), p = P(revealMat), notch = o.sill <= y0 + 1e-3;
        const loop = notch ? ol : [...ol, ol[0]];
        let girth = 0;
        const normals = loop.map((q, i) => {                 // the 2D inward normal at each point (corners: per segment)
          const a = loop[Math.max(0, i - 1)], b = loop[Math.min(loop.length - 1, i + 1)], ds = b.s - a.s, dy = b.y - a.y, l = Math.hypot(ds, dy) || 1;
          return [dy / l, -ds / l];
        });
        for (let i = 0; i + 1 < loop.length; i++) {
          const a = loop[i], b = loop[i + 1], seg = Math.hypot(b.s - a.s, b.y - a.y);
          const ds = b.s - a.s, dy = b.y - a.y, sn = [dy / (seg || 1), -ds / (seg || 1)];
          const na = a.c ? sn : normals[i], nb = b.c ? sn : normals[i + 1];
          const n3 = (q, n) => { const [tx, tz] = path.t(q.s); return [tx * n[0], n[1], tz * n[0]]; };
          const ids = [[a, 0, na, girth], [b, 0, nb, girth + seg], [b, depth, nb, girth + seg], [a, depth, na, girth]].map(([q, d, n, g]) => vtx(p, ...at(q.s, q.y, d), n3(q, n), g, d));
          const hn = n3({ s: (a.s + b.s) / 2 }, sn);
          quad(p, ...ids, hn);
          girth += seg;
        }
        if (depth < t - 1e-6) {                            // the niche's back
          const ring = notch ? [...ol.map(q => [q.s, q.y])] : ol.map(q => [q.s, q.y]);
          const tris = triangulate(ring), pb = P(revealMat), n = nrm(o.s), ids = ring.map(([s, y]) => vtx(pb, ...at(s, y, depth), [n[0], 0, n[1]], s, y));
          for (const f of tris) tri(pb, ids[f[0]], ids[f[1]], ids[f[2]], [n[0], 0, n[1]]);
        }
        if (spec.voussoir && o.arch === 'round') {        // a raised arch ring on each open face
          for (const d of (o.depth ?? t) >= t - 1e-6 && faces.back ? [0, t] : [0]) archRing(o, d, d === 0 ? 1 : -1, spec.voussoir);
        }
      }
      function archRing(o, d, sign, width) {
        const ringMat = spec.plainVoussoir ? revealMat : 'trim', p = P(ringMat), n = spec.plainVoussoir ? Math.max(8, Math.round(o.w * 3)) : 18;
        const rIn = o.w / 2, rOut = o.w / 2 + width, proj = .12 * sign;
        const ids = [], girth = Math.PI * (rIn + rOut) / 2, per = bandPeriod(girth, BAND_ASPECT * width, false);
        for (let k = 0; k <= n; k++) {
          const a = Math.PI - Math.PI * k / n, nn = nrm(o.s);
          for (const r of [rIn, rOut]) ids.push(vtx(p, ...at(o.s + Math.cos(a) * r, o.spring + Math.sin(a) * r, d - proj), [nn[0] * sign, 0, nn[1] * sign], o.s + Math.cos(a) * r, o.spring + Math.sin(a) * r,
            spec.plainVoussoir ? undefined : [girth * k / n / per, (r - rIn) / width, BAND.narrow, STONE.coping]));
        }
        const nn = nrm(o.s);
        for (let k = 0; k < n; k++) quad(p, ids[k * 2], ids[k * 2 + 1], ids[k * 2 + 3], ids[k * 2 + 2], [nn[0] * sign, 0, nn[1] * sign]);
        // the ring's outer edge (its thickness)
        for (let k = 0; k < n; k++) {
          const a = Math.PI - Math.PI * k / n, b = Math.PI - Math.PI * (k + 1) / n;
          const q = [[a, d], [b, d], [b, d - proj], [a, d - proj]].map(([an, dd]) => at(o.s + Math.cos(an) * rOut, o.spring + Math.sin(an) * rOut, dd));
          if (spec.plainVoussoir) {
            const f = rOut * Math.PI * k / n, g = rOut * Math.PI * (k + 1) / n;
            flatQuad(ringMat, q, [[f, 0], [g, 0], [g, .12], [f, .12]]);
            const inner = [[b, d], [a, d], [a, d - proj], [b, d - proj]]
              .map(([an, dd]) => at(o.s + Math.cos(an) * rIn, o.spring + Math.sin(an) * rIn, dd));
            flatQuad(ringMat, inner, [[g, 0], [f, 0], [f, .12], [g, .12]]);
          } else flatQuad('trim', q, [[0, 0], [1, 0], [1, .12], [0, .12]]);
        }
      }
      if (faces.top) {                                     // the top strip (s along, depth across)
        const p = P(spec.topMat || mat);
        for (let k = 0; k + 1 < allCols.length; k++) {
          const a = allCols[k], b = allCols[k + 1];
          const ids = [[a, 0], [b, 0], [b, t], [a, t]].map(([s, d]) => vtx(p, ...at(s, top(s), d), [0, 1, 0], s, d));
          quad(p, ...ids, [0, 1, 0]);
        }
      }
      if (faces.ends) for (const [s, sg] of [[0, -1], [L, 1]]) {
        const [tx, tz] = path.t(s), y1 = top(s);
        flatQuad(mat, sg < 0 ? [at(s, y0, t), at(s, y0, 0), at(s, y1, 0), at(s, y1, t)] : [at(s, y0, 0), at(s, y0, t), at(s, y1, t), at(s, y1, 0)],
          sg < 0 ? [[t, y0], [0, y0], [0, y1], [t, y1]] : [[0, y0], [t, y0], [t, y1], [0, y1]]);
        void tx; void tz;
      }
    }
    // a coping band on a wall's top edge (projecting .1 m over the front face)
    function coping(path, y, opt = {}) {
      // its top 8 cm proud of the floor it edges: a curb, never coplanar with the paving under it
      wall({ path: offsetPath(path, -.12), y0: y - .28, y1: y + .08, t: opt.t || .62, mat: 'trim', faces: { front: 1, top: 1, ends: 1 } });
    }
    function copingArc(sg, rho, p0, p1, y, facing) { coping(arcPath(sg, rho, p0 - (facing === 'out' ? 0 : 0), p1, facing), y); }
    // a parapet: a wall of thickness t, its coping on top
    function parapet(path, y0, y1, t, opt = {}) {
      const flip = opt.flip ? -1 : 1, pth = flip < 0 ? flipPath(path) : path;
      wall({ path: pth, y0, y1, t, mat: 'parapet', faces: { front: 1, back: 1, top: 0, ends: 1 }, band: { layer: 'frieze_small', h: .42, off: .12 } });
      wall({ path: offsetPath(pth, -.07), y0: y1, y1: y1 + PAR.cap, t: t + .14, mat: 'trim', faces: { front: 1, back: 1, top: 1, ends: 1 } });
    }
    // floors: polygons in the axis frame (u, v), annular sectors, discs; UVs: the axis frame in metres
    // tex (u, v[, ρ, φ]) → [uv u, uv v, clad]: the cladding's coordinates (plan: medal, strip, polar, ringBand)
    // holes: polygons [[u, v] …] or discs [cu, cv, r, seg]: a disc's rim takes floorDisc's vertices (no cracks round an inlay)
    const ring = ([cu, cv, r, seg = 64]) => Array.from({ length: seg }, (_, a) => { const an = a / seg * TAU; return [cu + Math.cos(an) * r, cv + Math.sin(an) * r]; });
    function floorPoly(mat, poly, y, holes = [], tex) {
      const hs = holes.map(h => typeof h[0] === 'number' ? ring(h) : h), p = P(mat), tris = triangulate(poly, hs);
      const ids = [...poly, ...hs.flat()].map(([u, v]) => { const [x, z] = W(u, v), t = tex ? tex(u, v) : [u, v]; return vtx(p, x, y, z, [0, 1, 0], t[0], t[1], t[2]); });
      for (const f of tris) tri(p, ids[f[0]], ids[f[1]], ids[f[2]], [0, 1, 0]);
    }
    function terraceAngles(p0, p1) {
      const angle = TAU / 224, gaps = [SIDE.tierFront, SIDE.tierBack];
      for (let k = Math.floor(p0 / angle) + 1; k * angle < p1 - 1e-8; k++) gaps.push(k * angle);
      return [p0, ...gaps.filter(p => p > p0 + 1e-8 && p < p1 - 1e-8).sort((a, b) => a - b)
        .filter((p, i, a) => !i || p - a[i - 1] > 1e-8), p1];
    }
    function floorArc(mat, sg, r0, r1, p0, p1, y, tex, shared = false) {
      const p = P(mat), angles = shared ? terraceAngles(p0, p1) : null;
      const n = angles ? angles.length - 1 : Math.max(2, Math.ceil((p1 - p0) * r1 / 1.4)), m = Math.max(1, Math.ceil((r1 - r0) / 3)), ids = [];
      for (let a = 0; a <= n; a++) for (let b = 0; b <= m; b++) {
        const rho = lerp(r0, r1, b / m), phi = angles ? angles[a] : lerp(p0, p1, a / n), [u, v] = pol(sg, rho, phi), [x, z] = W(u, v), t = tex ? tex(u, v, rho, phi) : [u, v];
        ids.push(vtx(p, x, y, z, [0, 1, 0], t[0], t[1], t[2]));
      }
      for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) { const q = a * (m + 1) + b; quad(p, ids[q], ids[q + m + 1], ids[q + m + 2], ids[q + 1], [0, 1, 0]); }
    }
    function floorDisc(mat, cu, cv, r0, r1, y, seg = 64, tex) {
      const p = P(mat), ids = [];
      for (let a = 0; a <= seg; a++) for (const r of [r0, r1]) {
        const an = a / seg * TAU, u = cu + Math.cos(an) * r, v = cv + Math.sin(an) * r, [x, z] = W(u, v), t = tex ? tex(u, v, r, an) : [u, v];
        ids.push(vtx(p, x, y, z, [0, 1, 0], t[0], t[1], t[2]));
      }
      for (let a = 0; a < seg; a++) { const q = a * 2; if (r0 < 1e-3) tri(p, ids[q], ids[q + 1], ids[q + 3], [0, 1, 0]); else quad(p, ids[q], ids[q + 1], ids[q + 3], ids[q + 2], [0, 1, 0]); }
    }
    // a box in the axis frame (u0 … u1, v0 … v1, y0 … y1): its sides (wall) and top
    function slab(u0, v0, u1, v1, y0, y1, mat, topMat) {
      const a = Math.min(u0, u1), b = Math.max(u0, u1), c = Math.min(v0, v1), d = Math.max(v0, v1);
      const corners = [[a, c], [b, c], [b, d], [a, d]];
      for (let k = 0; k < 4; k++) {
        const [pu, pv] = corners[k], [qu, qv] = corners[(k + 1) % 4], P0 = W(pu, pv), P1 = W(qu, qv), len = Math.hypot(qu - pu, qv - pv);
        flatQuad(mat, [[P0[0], y0, P0[1]], [P1[0], y0, P1[1]], [P1[0], y1, P1[1]], [P0[0], y1, P0[1]]], [[0, y0], [len, y0], [len, y1], [0, y1]]);
      }
      if (topMat !== false) floorPoly(topMat || mat, corners, y1);
      // the underside (visible under spans)
      const q = corners.map(([u, v]) => { const [x, z] = W(u, v); return [x, y0, z]; });
      flatQuad(mat, [q[0], q[3], q[2], q[1]], [[a, c], [a, d], [b, d], [b, c]]);
    }
    // a pylon: plinth, battered shaft, cornice, cap (square, centred at u, v)
    function pylon(u, v, y0, h, w) {
      // panel: the glazed pilaster (CLAD: band layer `pilaster`) over the top of each face, its height h / w of the face
      const box = (hw, ya, yb, mat, taper = 0, panel = false) => {
        const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]], ph = Math.min(yb - ya, PILASTER_ASPECT * (2 * hw - taper)), p0 = yb - ph;
        const cl = (U, y) => panel ? [U, (y - p0) / ph, BAND.pilaster, STONE.ashlar] : undefined;
        for (let k = 0; k < 4; k++) {
          const [a1, b1] = c[k], [a2, b2] = c[(k + 1) % 4], hb = hw, ht = hw - taper;
          const pts = [[a1 * hb, b1 * hb, ya], [a2 * hb, b2 * hb, ya], [a2 * ht, b2 * ht, yb], [a1 * ht, b1 * ht, yb]].map(([du, dv, y]) => { const [x, z] = W(u + du, v + dv); return [x, y, z]; });
          flatQuad(mat, pts, [[0, ya], [2 * hb, ya], [2 * hb, yb], [0, yb]], panel ? [cl(0, ya), cl(1, ya), cl(1, yb), cl(0, yb)] : null);
        }
        floorPoly(mat, c.map(([a, b]) => [u + a * (hw - taper), v + b * (hw - taper)]), yb);
      };
      box(w / 2 + .35, y0, y0 + .9, 'trim');
      box(w / 2, y0 + .9, y0 + h - 1.0, 'pylon', .14, true);
      box(w / 2 + .18, y0 + h - 1.0, y0 + h - .55, 'trim');
      box(w / 2 + .02, y0 + h - .55, y0 + h, 'pylon');
    }
    // an oriented box in the world (centre x, z on the face; F forward = sin/cos yaw, L lateral): f0…f1 along F, l0…l1
    // along L, y0…y1; its back (f0) face is left out (it is in the wall)
    function obox(x, z, yaw, f0, f1, l0, l1, y0, y1, mat, back = false) {
      const F = [Math.sin(yaw), Math.cos(yaw)], L = [Math.cos(yaw), -Math.sin(yaw)];
      const p = (f, l, y) => [x + F[0] * f + L[0] * l, y, z + F[1] * f + L[1] * l];
      const len = (a, b) => Math.hypot(a, b);
      flatQuad(mat, [p(f0, l0, y1), p(f0, l1, y1), p(f1, l1, y1), p(f1, l0, y1)], [[l0, f0], [l1, f0], [l1, f1], [l0, f1]]);          // top
      flatQuad(mat, [p(f1, l0, y0), p(f1, l1, y0), p(f1, l1, y1), p(f1, l0, y1)], [[l0, y0], [l1, y0], [l1, y1], [l0, y1]]);          // front
      flatQuad(mat, [p(f0, l0, y0), p(f1, l0, y0), p(f1, l0, y1), p(f0, l0, y1)], [[f0, y0], [f1, y0], [f1, y1], [f0, y1]]);          // side l0
      flatQuad(mat, [p(f1, l1, y0), p(f0, l1, y0), p(f0, l1, y1), p(f1, l1, y1)], [[f1, y0], [f0, y0], [f0, y1], [f1, y1]]);          // side l1
      flatQuad(mat, [p(f0, l1, y0), p(f0, l0, y0), p(f1, l0, y0), p(f1, l1, y0)], [[l1, f0], [l0, f0], [l0, f1], [l1, f1]]);          // underside
      if (back) flatQuad(mat, [p(f0, l1, y0), p(f0, l0, y0), p(f0, l0, y1), p(f0, l1, y1)], [[l1, y0], [l0, y0], [l0, y1], [l1, y1]]);   // back
      void len;
    }
    // a round raised bed: a ring wall (frieze outside, plain inside) with its coping; one closed run, no ends
    function roundBed(cu, cv, r, y, h) {
      const ring = rho => ({ L: TAU * rho, curved: true, rho, at: s => W(cu + Math.cos(s / rho) * rho, cv + Math.sin(s / rho) * rho),
        n: s => NW(Math.cos(s / rho), Math.sin(s / rho)), t: s => NW(-Math.sin(s / rho), Math.cos(s / rho)) });
      const t = .35;
      wall({ path: ring(r), y0: y, y1: y + h, t, mat: 'parapet', faces: { front: 1, back: 1, top: 0, ends: 0 }, band: { layer: 'frieze_small', h: .3, off: .08 } });
      wall({ path: ring(r + .07), y0: y + h, y1: y + h + .1, t: t + .14, mat: 'trim', faces: { front: 1, back: 1, top: 1, ends: 0 } });
    }
    // the frame of a Lamassu relief on its dressed face (r: PLAN.reliefs, with its plane): a glazed pilaster each side
    // standing on the block's plinth (its panels stacked), a cornice over it with the frieze, its coping; built into
    // the rock (their backs 0.4 m behind the face; the face is flat RELIEF.edge round the relief)
    function reliefFrame(r, plinth) {
      const yaw = Math.atan2(r.bx, r.bz), hw = r.width / 2, F = [r.bx, r.bz], L = [r.bz, -r.bx];
      const at = (f, l, y) => [r.px + F[0] * f + L[0] * l, y, r.pz + F[1] * f + L[1] * l];
      const yA = r.y0 + plinth, yB = r.y1 + .35, yC = yB + 1.4, yD = yC + .25;
      for (const sg of [-1, 1]) {
        const l0 = sg * (hw + .05), l1 = sg * (hw + 1.45), lo = Math.min(l0, l1), hi = Math.max(l0, l1);
        obox(r.px, r.pz, yaw, -.4, .55, lo, hi, yA, yB, 'trim');
        // the glazed front: panels of the pilaster band (its aspect), stacked from the plinth up
        const w = hi - lo, n = Math.max(1, Math.round((yB - yA - .3) / (PILASTER_ASPECT * w))), ph = (yB - yA - .3) / n;
        for (let k = 0; k < n; k++) {
          const ya = yA + .15 + k * ph, yb = ya + ph, cl = (U, V) => [U, V, BAND.pilaster, STONE.ashlar];
          flatQuad('pylon', [at(.56, lo + .1, ya), at(.56, hi - .1, ya), at(.56, hi - .1, yb), at(.56, lo + .1, yb)], [[lo, ya], [hi, ya], [hi, yb], [lo, yb]], [cl(0, 0), cl(1, 0), cl(1, 1), cl(0, 1)]);
        }
      }
      const cw = hw + 2.3, per = bandPeriod(2 * cw, BAND_ASPECT * (yC - yB), false);
      obox(r.px, r.pz, yaw, -.4, .95, -cw, cw, yB, yC, 'trim');
      const fr = (l, y) => [(l + cw) / per, (y - yB) / (yC - yB), BAND.frieze, STONE.ashlar];
      flatQuad('wall', [at(.96, -cw, yB), at(.96, cw, yB), at(.96, cw, yC), at(.96, -cw, yC)], [[-cw, yB], [cw, yB], [cw, yC], [-cw, yC]], [fr(-cw, yB), fr(cw, yB), fr(cw, yC), fr(-cw, yC)]);
      obox(r.px, r.pz, yaw, -.4, 1.12, -cw - .15, cw + .15, yC, yD, 'trim');
    }
    // a stone planter (square, half size hs, height h; the M1 dressing fills it): four ashlar walls 20 cm thick under a
    // coping that oversails 6 cm; the pieces abut, none overlaps another face (the long sides run through the corners)
    function planterBox(x, z, yaw, hs, y, h) {
      const t = .2, c = .06, ch = .08, top = y + h, wy = top - ch, e = .02;
      obox(x, z, yaw, hs - t, hs, -hs, hs, y, wy, 'parapet', true);
      obox(x, z, yaw, -hs, -hs + t, -hs, hs, y, wy, 'parapet', true);
      obox(x, z, yaw, -hs + t, hs - t, -hs, -hs + t, y, wy, 'parapet', true);
      obox(x, z, yaw, -hs + t, hs - t, hs - t, hs, y, wy, 'parapet', true);
      obox(x, z, yaw, hs - t - e, hs + c, -hs - c, hs + c, wy, top, 'trim', true);
      obox(x, z, yaw, -hs - c, -hs + t + e, -hs - c, hs + c, wy, top, 'trim', true);
      obox(x, z, yaw, -hs + t + e, hs - t - e, -hs - c, -hs + t + e, wy, top, 'trim', true);
      obox(x, z, yaw, -hs + t + e, hs - t - e, hs - t - e, hs + c, wy, top, 'trim', true);
    }
    // a spout's stone tray: the channel floor (top y), two cheeks, a drip moulding under the lip; back into the niche
    function spout(x, z, yaw, w, y, reach, back) {
      const hw = w / 2 + .12;
      obox(x, z, yaw, -back, reach, -hw, hw, y - .26, y, 'trim');
      for (const sg of [-1, 1]) obox(x, z, yaw, -back, reach + .04, sg < 0 ? -hw - .02 : hw - .16, sg < 0 ? -hw + .16 : hw + .02, y, y + .2, 'trim');
      obox(x, z, yaw, reach - .12, reach + .06, -hw + .08, hw - .08, y - .44, y - .26, 'trim');
    }
    // A triangulated profile in local coordinates, with explicit outward winding.
    function solidFace(mat, poly, pt, normal) {
      const p = P(mat), ids = poly.map(([x, y]) => vtx(p, ...pt(x, y), normal, x, y));
      for (const [a, b, c] of triangulate(poly)) tri(p, ids[a], ids[b], ids[c], normal);
    }
    // Keep the lower nosing at the start as an actual boundary vertex, not an edge
    // T-junction. The same segmentation continues through the underside of the body.
    function solidSideCell(a, b, base, lo, hi, pt, normal, endBase = base) {
      const p = P('wall'), ids = [[a, base], [b, endBase], [b, hi], [a, hi], [a, lo]]
        .map(([x, y]) => vtx(p, ...pt(x, y), normal, x, y));
      for (const [i, j, k] of [[0, 1, 4], [1, 2, 4], [2, 3, 4]]) tri(p, ids[i], ids[j], ids[k], normal);
    }
    // A straight flight is one sealed stepped masonry body. Its treads and risers
    // are exterior faces of that volume, not overlapping stairs/slabs or inset cards.
    function flightMesh(f) {
      const du = Math.sin(f.lam), dv = Math.cos(f.lam), cu = Math.cos(f.lam), cv = -Math.sin(f.lam), riser = (f.y1 - f.y0) / f.n;
      const pt = (a, b, y) => { const [x, z] = W(f.u + du * a + cu * b, f.v + dv * a + cv * b); return [x, y, z]; };
      const hw = f.width / 2;
      sealed.set(SRC, f.id);
      // Use exact shared edge coordinates. Only UV/normal vertices are split across a nosing.
      // The axis inlay is a single unrolled sheet, not separate insignia rotated on every tread.
      const rn = f.runner;
      const lanes = rn ? [[-hw, -rn.hw, false], [-rn.hw, rn.hw, true], [rn.hw, hw, false]] : [[-hw, hw, false]];
      const height = i => i === f.n ? f.y1 : f.y0 + riser * i;
      const depth = i => i === f.n ? f.run : TREAD * i;
      // Only the imperial water flights cross a vaulted conduit. Their
      // visible stone stringers follow the slope rather than blocking the culvert
      // from below; the approved ramp and retaining collision remain unchanged.
      const slope = (f.y1 - f.y0) / f.run;
      const underside = a => f.underflight == null ? f.base : f.y0 + slope * a - f.underflight;
      const cheekBottom = a => f.underflight == null ? f.cbase : underside(a);
      const [fx, fz] = NW(du, dv), bl = Math.hypot(f.underflight == null ? 0 : slope, 1);
      const bottomNormal = f.underflight == null ? [0, -1, 0] : [fx * slope / bl, -1 / bl, fz * slope / bl];
      const cl = (q, a, y, stone) => runnerClad(rn, q, f.v + a, y, stone);
      for (let i = 0; i < f.n; i++) {
        const a = depth(i), b = depth(i + 1), y = height(i + 1), yl = height(i);
        const t0 = treadCourseUv(i, 0), t1 = treadCourseUv(i, 1), tu = q => q / (COURSES * TREAD);
        // Use the wall's approved cut stone at its real metre scale. The old
        // row pulled a few biased photo pixels up each face (a yellow wood-grain effect).
        const ru = q => hw - q + a * .23; // slight stagger from step to step
        for (const [l0, l1, band] of lanes) {
          // The axis frame is reflected in XZ. Face the riser down the stairs, not uphill.
          flatQuad('riser', [pt(a, l0, yl), pt(a, l1, yl), pt(a, l1, y), pt(a, l0, y)], [[ru(l0), yl], [ru(l1), yl], [ru(l1), y], [ru(l0), y]],
            band && [cl(l0, a, yl, STONE.ashlar), cl(l1, a, yl, STONE.ashlar), cl(l1, a, y, STONE.ashlar), cl(l0, a, y, STONE.ashlar)]);
          flatQuad('tread', [pt(a, l0, y), pt(a, l1, y), pt(b, l1, y), pt(b, l0, y)], [[tu(l0), t0], [tu(l1), t0], [tu(l1), t1], [tu(l0), t1]],
            band && [cl(l0, a, y, STONE.tread), cl(l1, a, y, STONE.tread), cl(l1, b, y, STONE.tread), cl(l0, b, y, STONE.tread)]);
        }
      }
      for (let i = 0; i < f.n; i++) {
        const a = depth(i), b = depth(i + 1);
        for (const s of [-1, 1]) {
          const [nx, nz] = NW(cu * s, cv * s);
          solidSideCell(a, b, underside(a), height(i), height(i + 1), (v, y) => pt(v, s * hw, y), [nx, 0, nz], underside(b));
        }
        for (const [l0, l1] of lanes) solidFace('wall', [[l0, a], [l1, a], [l1, b], [l0, b]], (l, v) => pt(v, l, underside(v)), bottomNormal);
      }
      for (const [l0, l1] of lanes) {
        solidFace('wall', [[l0, underside(0)], [l1, underside(0)], [l1, f.y0], [l0, f.y0]], (l, y) => pt(0, l, y), [-fx, 0, -fz]);
        solidFace('wall', [[l0, underside(f.run)], [l1, underside(f.run)], [l1, f.y1], [l0, f.y1]], (l, y) => pt(f.run, l, y), [fx, 0, fz]);
      }
      SRC++;  // cheeks keep their own independent decorative source
      [-1, 1].forEach((s, k) => {
        if (!f.cheeks[k]) return;
        SRC++;
        sealed.set(SRC, f.id + ' cheek ' + (s < 0 ? 'L' : 'R'));
        const inner = s * hw, outer = s * (hw + f.ct), slope = a => f.y0 + f.ch + (f.y1 - f.y0) * a / f.run, a0 = f.cf || 0;
        // outer and inner faces of the cheek, its sloped top, its two ends. A glazed raking band runs under the sloped
        // top on both faces (parallel to it: the courses end under it, no saw-tooth), whole repeats along the rake
        const BH = .32, rake = Math.hypot(f.run - a0, slope(f.run) - slope(a0)), per = bandPeriod(rake, BAND_ASPECT * BH, false), k0 = rake / (f.run - a0);
        const rk = (a, y, dir) => [((dir > 0 ? a - a0 : f.run - a) * k0) / per, (y - slope(a) + BH) / BH, BAND.narrow, STONE.coping];
        const face = (b, sign) => { const dir = sign * s > 0 ? 1 : -1, P4 = dir > 0 ? [[a0, cheekBottom(a0)], [f.run, cheekBottom(f.run)], [f.run, slope(f.run)], [a0, slope(a0)]] : [[f.run, cheekBottom(f.run)], [a0, cheekBottom(a0)], [a0, slope(a0)], [f.run, slope(f.run)]];
          flatQuad('trim', P4.map(([a, y]) => pt(a, b, y)), [[a0, cheekBottom(a0)], [f.run, cheekBottom(f.run)], [f.run, slope(f.run)], [a0, slope(a0)]].map(([a, y], i) => dir > 0 ? [a, y] : [P4[i][0], P4[i][1]]), P4.map(([a, y]) => rk(a, y, dir))); };
        face(outer, 1); face(inner, -1);
        flatQuad('trim', s > 0 ? [pt(a0, inner, slope(a0)), pt(a0, outer, slope(a0)), pt(f.run, outer, slope(f.run)), pt(f.run, inner, slope(f.run))]
          : [pt(a0, outer, slope(a0)), pt(a0, inner, slope(a0)), pt(f.run, inner, slope(f.run)), pt(f.run, outer, slope(f.run))], [[0, a0], [f.ct, a0], [f.ct, f.run], [0, f.run]]);
        const l = Math.min(inner, outer), r = Math.max(inner, outer);
        // Fit stone end caps with explicit normals; the old quads wound inward at both ends.
        solidFace('trim', [[l, cheekBottom(a0)], [r, cheekBottom(a0)], [r, slope(a0)], [l, slope(a0)]], (q, y) => pt(a0, q, y), [-fx, 0, -fz]);
        solidFace('trim', [[l, cheekBottom(f.run)], [r, cheekBottom(f.run)], [r, slope(f.run)], [l, slope(f.run)]], (q, y) => pt(f.run, q, y), [fx, 0, fz]);
        solidFace('trim', [[l, a0], [r, a0], [r, f.run], [l, f.run]], (q, z) => pt(z, q, cheekBottom(z)), bottomNormal);
      });
    }
    // Each curved terrace stair is a sealed sector of the same stepped profile.
    // Every radius shares one set of angles, including matching nodes on the two adjoining walks.
    function tiers(sg, r0, r1, p0, p1, y0, y1, n) {
      const th = (y1 - y0) / n, td = (r1 - r0) / n, base = y0 - .1;
      const radius = k => k === n ? r1 : r0 + k * td, height = k => k === n ? y1 : y0 + k * th;
      const angles = terraceAngles(p0, p1);
      const at = (rho, phi, y) => { const [x, z] = W(...pol(sg, rho, phi)); return [x, y, z]; };
      const outward = (phi, side) => { const [x, z] = NW(sg * Math.cos(phi) * side, Math.sin(phi) * side); return [x, 0, z]; };
      const face = (mat, ra, ya, rb, yb, hint, xy) => {
        const p = P(mat), ids = angles.map((phi, j) => [vtx(p, ...at(ra, phi, ya), hint(phi), ...xy(phi, 0)),
          vtx(p, ...at(rb, phi, yb), hint(phi), ...xy(phi, 1))]);
        for (let j = 0; j + 1 < ids.length; j++) quad(p, ids[j][0], ids[j][1], ids[j + 1][1], ids[j + 1][0], hint((angles[j] + angles[j + 1]) / 2));
      };
      SRC++;
      sealed.set(SRC, 'A1 curved tiers ' + sg);
      for (let k = 0; k < n; k++) {
        const r = radius(k), rr = radius(k + 1), lo = height(k), hi = height(k + 1);
        face('riser', r, lo, r, hi, phi => outward(phi, -1), (phi, v) => [phi * r + k * td * .23, lerp(lo, hi, v)]);
        face('tread', r, hi, rr, hi, () => [0, 1, 0], (phi, v) => [phi * (r + rr) / 2 / (COURSES * td), treadCourseUv(k, v)]);
        face('wall', r, base, rr, base, () => [0, -1, 0], (phi, v) => [phi * (v ? rr : r), v ? rr : r]);
        for (const [phi, side] of [[p0, -1], [p1, 1]]) {
          const [nx, nz] = NW(-sg * Math.sin(phi) * side, Math.cos(phi) * side);
          solidSideCell(r, rr, base, lo, hi, (rho, y) => at(rho, phi, y), [nx, 0, nz]);
        }
      }
      face('wall', r0, base, r0, y0, phi => outward(phi, -1), (phi, v) => [phi * r0, v ? y0 : base]);
      face('wall', r1, base, r1, y1, phi => outward(phi, 1), (phi, v) => [phi * r1, v ? y1 : base]);
      SRC++;
    }
    // a radial retaining face at angle φ from ρ0 to ρ1 (side: −1 front end, +1 back end), down to y0; stepped tops
    function radialEnd(sg, r0, r1, phi, y0, y1, side, stepTop, td) {
      const [au, av] = pol(sg, r0, phi), [bu, bv] = pol(sg, r1, phi);
      const n = stepTop ? Math.round((r1 - r0) / td) : 1;
      for (let k = 0; k < n; k++) {
        const ra = lerp(r0, r1, k / n), rb = lerp(r0, r1, (k + 1) / n), top = stepTop ? stepTop(k) : y1;
        const [pu, pv] = pol(sg, ra, phi), [qu, qv] = pol(sg, rb, phi), A = W(pu, pv), B = W(qu, qv);
        const quadPts = [[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], top, B[1]], [A[0], top, A[1]]];
        // the face looks along the tangent away from the crescent: decide the winding from the tangent at φ
        const [tx, tz] = NW(-sg * Math.sin(phi) * side, Math.cos(phi) * side);
        const ux = B[0] - A[0], uz = B[1] - A[1], cross = -(uz * 1) * 0 + 0, nrmX = -uz, nrmZ = ux;   // normal of A→B, up: (−uz, ux) or opposite
        const ok = nrmX * tx + nrmZ * tz > 0;
        flatQuad('wall', ok ? quadPts : [quadPts[1], quadPts[0], quadPts[3], quadPts[2]], [[ra, y0], [rb, y0], [rb, top], [ra, top]]);
        void cross;
      }
      void au; void av; void bu; void bv;
    }
    function offsetPath(path, d) {                         // the same path moved d along its front normal
      return { L: path.L, curved: path.curved, rho: path.rho, t: path.t, n: path.n, at: s => { const [x, z] = path.at(s), [nx, nz] = path.n(s); return [x + nx * d, z + nz * d]; } };
    }
    function flipPath(path) {                              // reversed: s runs the other way, the normal turns round
      return { L: path.L, curved: path.curved, rho: path.rho, at: s => path.at(path.L - s), n: s => { const [nx, nz] = path.n(path.L - s); return [-nx, -nz]; }, t: s => { const [tx, tz] = path.t(path.L - s); return [-tx, -tz]; } };
    }
    // ---------------------------------------------------------------- the cliff curtain
    function curtain(line, reliefs, falls) {
      const p = P('cliff'), pr = P('relief'), pt = P('cliffTop');
      const rows = 34, cols = line.length, base = LV.base - 1.5;
      // displacement toward the bowl (≥ 0): strata ledges, joints, buttresses (cliffDisp); on a relief's face the
      // vertex lies on its plane (reliefAt), recessed inside the relief's front
      const batter = cliffBatter;
      const ids = [], tops = [], faceOf = [];
      for (let i = 0; i < cols; i++) {
        const q = line[i], top = q.top - fallNotch(q.s);
        tops.push(top);
        for (let r = 0; r <= rows; r++) {
          const y = lerp(base, top, r / rows), f = reliefAt(reliefs, q, y), dd = f ? f.dd : batter(y, top) - cliffDisp(q.s, y);
          ids.push([q.x + q.nx * dd, y, q.z + q.nz * dd, q.s, y]);
          faceOf.push(f);
        }
      }
      // normals from the grid (central differences), then one buffer per slot
      const V = (i, r) => ids[i * (rows + 1) + r];
      const normal = (i, r) => {
        const a = V(Math.max(0, i - 1), r), b = V(Math.min(cols - 1, i + 1), r), c = V(i, Math.max(0, r - 1)), d = V(i, Math.min(rows, r + 1));
        const tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2], ux = d[0] - c[0], uy = d[1] - c[1], uz = d[2] - c[2];
        let n = [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux]; const l = Math.hypot(...n) || 1; n = n.map(v => v / l);
        const q = line[i]; if (n[0] * -q.nx + n[2] * -q.nz < 0) n = n.map(v => -v);       // toward the bowl
        return n;
      };
      const index = new Map();
      // a relief's recess carries its decal (CLAD band v in 0 … 1, u left to right seen from the bowl)
      const F = (i, r) => faceOf[i * (rows + 1) + r];
      const decal = (i, r) => { const f = F(i, r); return f ? [f.u, f.w, 0, 0] : undefined; };
      const vid = (part, i, r) => { const key = (part === pr ? 'r' : 'c') + i * 1000 + r; let k = index.get(key); if (k === undefined) { const v = V(i, r); k = vtx(part, v[0], v[1], v[2], normal(i, r), v[3], v[4], part === pr ? decal(i, r) : undefined); index.set(key, k); } return k; };
      for (let i = 0; i + 1 < cols; i++) for (let r = 0; r < rows; r++) {
        const part = [F(i, r), F(i + 1, r), F(i + 1, r + 1), F(i, r + 1)].every(f => f && f.deep) ? pr : p;
        const hint = [-line[i].nx, 0, -line[i].nz];
        quad(part, vid(part, i, r), vid(part, i + 1, r), vid(part, i + 1, r + 1), vid(part, i, r + 1), hint);
      }
      // the crest lip: back from the top row over the rim's transition, then tucked under the terrain
      const lipIds = [];
      for (let i = 0; i < cols; i++) {
        const q = line[i], top = tops[i], v0 = V(i, rows), back = 7.2;
        for (const [d, y] of [[0, top], [3.2, top + .35 + .5 * vnoise(q.s / 5, 1)], [back, top - 1.4]]) {
          const [x, cy, z] = d ? cliffCrestPoint(q, d) : v0;
          lipIds.push(vtx(pt, x, d ? cy : y, z, [0, 1, 0], q.s, d));
        }
      }
      for (let i = 0; i + 1 < cols; i++) for (let k = 0; k < 2; k++) quad(pt, lipIds[i * 3 + k], lipIds[(i + 1) * 3 + k], lipIds[(i + 1) * 3 + k + 1], lipIds[i * 3 + k + 1], [0, 1, 0]);
      void falls;
    }
    // ---------------------------------------------------------------- coplanar overlaps (the z-fighting pass)
    // Faces of different calls lying in one plane flicker. Each face (a call's triangles in one plane) gets a rank:
    // floors (the walking surfaces) first and never move; then the larger face; then the earlier call. A face fully
    // covered by higher-ranked coplanar faces is dropped (a wall top under the paving, a duplicated reveal); one only
    // partly covered steps back along its normal, one SETBACK per rank above it, on its own vertices: never coplanar again.
    const FLOORS = new Set(['paving', 'inlay', 'medallion', 'tread']), NATURAL = new Set(['cliff', 'relief', 'cliffTop']), SETBACK = .002; // millimetres, not centimetres: avoid opening cracks at shared stair edges
    function resolveCoplanar() {
      const tris = [];
      for (const [mat, p] of parts) {
        if (NATURAL.has(mat)) continue;                    // the cliff's own faces: displaced rock, never coplanar
        const A = p.pos, I = p.idx, floor = FLOORS.has(mat);
        for (let t = 0; t < I.length; t += 3) {
          const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
          const ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz);
          if (l < 1e-6) continue;
          nx /= l; ny /= l; nz /= l;
          tris.push({ p, t, src: p.src[t / 3], n: [nx, ny, nz], d: nx * A[a] + ny * A[a + 1] + nz * A[a + 2], area: l / 2, floor: floor && ny > .99, sealed: sealed.has(p.src[t / 3]), seam: mat === 'tread' || mat === 'riser' || mat === 'inlay' && p.cl[I[t] * 4 + 2] === BAND.palmette, depth: 0, gone: false });
        }
      }
      // planes grouped by normal (1/40) and offset (3 cm); a face meets its group and the two offset neighbours
      const nkey = n => ((Math.round(n[0] * 40) + 64) * 129 + Math.round(n[1] * 40) + 64) * 129 + Math.round(n[2] * 40) + 64;
      const groups = new Map(), faceArea = new Map();
      for (const q of tris) {
        q.k = nkey(q.n) * 1e5 + Math.round(q.d / .03) + 5e4;
        let g = groups.get(q.k); if (!g) groups.set(q.k, g = []); g.push(q);
        q.f = q.k * 4096 + q.src; faceArea.set(q.f, (faceArea.get(q.f) || 0) + q.area);
      }
      const mixed = k => { const s0 = groups.get(k)[0].src; for (const j of [k - 1, k, k + 1]) { const g = groups.get(j); if (g) for (const q of g) if (q.src !== s0) return true; } return false; };
      const live = [];
      for (const [k, g] of groups) if (mixed(k)) for (const q of g) live.push(q);
      if (!live.length) return { dropped: 0, setBack: 0 };
      const rank = (A, B) => A.sealed !== B.sealed ? (A.sealed ? -1 : 1) : A.floor !== B.floor ? (A.floor ? -1 : 1) : A.seam !== B.seam ? (A.seam ? -1 : 1) :
        faceArea.get(A.f) !== faceArea.get(B.f) ? faceArea.get(B.f) - faceArea.get(A.f) : A.src - B.src;
      for (const q of live) {                              // 2D: the plane's dominant axes, and the face's bounds there
        const A = q.p.pos, I = q.p.idx, n = q.n, ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : (Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2);
        const i = (ax + 1) % 3, j = (ax + 2) % 3;
        q.P = [0, 1, 2].map(k => [A[I[q.t + k] * 3 + i], A[I[q.t + k] * 3 + j]]);
        q.box = [Math.min(q.P[0][0], q.P[1][0], q.P[2][0]), Math.min(q.P[0][1], q.P[1][1], q.P[2][1]), Math.max(q.P[0][0], q.P[1][0], q.P[2][0]), Math.max(q.P[0][1], q.P[1][1], q.P[2][1])];
      }
      const sep = (P, Q) => {                                // a separating axis among P's edges (touching: separated, 2 mm)
        for (let k = 0; k < 3; k++) {
          const a = P[k], b = P[(k + 1) % 3], ex = b[0] - a[0], ey = b[1] - a[1], o = P[(k + 2) % 3];
          const sg = Math.sign(ex * (o[1] - a[1]) - ey * (o[0] - a[0])) / (Math.hypot(ex, ey) || 1);
          if (Q.every(q => (ex * (q[1] - a[1]) - ey * (q[0] - a[0])) * sg <= .002)) return true;
        }
        return false;
      };
      const inside = (pt, Q) => { let pos = 0, neg = 0; for (let k = 0; k < 3; k++) { const a = Q[k], b = Q[(k + 1) % 3], s = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]); if (s > 1e-7) pos++; else if (s < -1e-7) neg++; } return !(pos && neg); };
      const samples = P => { const c = [(P[0][0] + P[1][0] + P[2][0]) / 3, (P[0][1] + P[1][1] + P[2][1]) / 3], at = (q, w) => [c[0] + (q[0] - c[0]) * w, c[1] + (q[1] - c[1]) * w];
        return [c, ...P.map(q => at(q, .94)), ...[0, 1, 2].map(k => at([(P[k][0] + P[(k + 1) % 3][0]) / 2, (P[k][1] + P[(k + 1) % 3][1]) / 2], .94))]; };
      // each group's faces on a 3 m grid (its plane's 2D frame)
      const CELL = 3, cellsOf = (b, f) => { for (let x = Math.floor(b[0] / CELL); x <= Math.floor(b[2] / CELL); x++) for (let y = Math.floor(b[1] / CELL); y <= Math.floor(b[3] / CELL); y++) f(x * 73856093 ^ y * 19349663); };
      const grids = new Map();
      for (const q of live) { let G = grids.get(q.k); if (!G) grids.set(q.k, G = new Map()); cellsOf(q.box, c => { let L = G.get(c); if (!L) G.set(c, L = []); L.push(q); }); }
      // Coplanar stair/runner triangles must keep their elevation. Cut the hidden area out of the losing
      // triangle instead of displacing a whole triangle and cracking its visible nosing or floor seam.
      // Every vertex carries the barycentric weights of the losing face so the new edge keeps its UV / clad map.
      const cutBy = (poly, B) => {
        const pieces = [];
        for (let k = 0; k < 3 && poly.length >= 3; k++) {
          const a = B.P[k], b = B.P[(k + 1) % 3], c = B.P[(k + 2) % 3];
          const x = b[0] - a[0], y = b[1] - a[1], s = Math.sign(x * (c[1] - a[1]) - y * (c[0] - a[0])) / Math.hypot(x, y);
          const d = p => (x * (p[1] - a[1]) - y * (p[0] - a[0])) * s;
          const inside = [], outside = [];
          for (let j = 0; j < poly.length; j++) {
            const P = poly[j], Q = poly[(j + 1) % poly.length], p = d(P), q = d(Q);
            (p >= 0 ? inside : outside).push(P);
            if ((p < -1e-10 && q > 1e-10) || (p > 1e-10 && q < -1e-10)) {
              const t = p / (p - q), mid = P.map((v, i) => lerp(v, Q[i], t));
              inside.push(mid); outside.push(mid);
            } else if (Math.abs(p) <= 1e-10) {
              if (p < 0) inside.push(P); else outside.push(P);
            }
          }
          if (outside.length >= 3) pieces.push(outside);
          poly = inside;
        }
        return pieces;
      };
      // the faces in rank order: every face's betters are settled before it
      live.sort(rank);
      let setBack = 0, dropped = 0, seamClipped = 0;
      for (const A of live) {
        if (A.sealed) continue; // neighboring surfaces may yield; structural stairs never do
        const over = new Set();
        for (const j of [A.k - 1, A.k, A.k + 1]) {
          const G = grids.get(j); if (!G) continue;
          cellsOf(A.box, c => { const L = G.get(c); if (L) for (const B of L) {
            if (B.src === A.src || B.gone || over.has(B)) continue;
            // B wins: a floor over another face; between walls the face in front (> 5 mm: A lies inside B's solid); else by rank
            const dd = B.d - A.d;
            if (Math.abs(dd) > .005 || rank(B, A) >= 0) continue;
            if (A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2] < .998) continue;
            if (B.box[0] > A.box[2] - .002 || A.box[0] > B.box[2] - .002 || B.box[1] > A.box[3] - .002 || A.box[1] > B.box[3] - .002) continue;
            if (sep(A.P, B.P) || sep(B.P, A.P)) continue;
            over.add(B);
          } });
        }
        if (!over.size) continue;
        const W = [...over];
        const seam = W.filter(B => (A.seam || B.seam || B.sealed) && Math.abs(A.d - B.d) < 1e-4 &&
          A.n[0] * B.n[0] + A.n[1] * B.n[1] + A.n[2] * B.n[2] > .99999999);
        if (seam.length) {
          let pieces = [A.P.map((v, i) => [...v, +(i === 0), +(i === 1), +(i === 2)])];
          for (const B of seam) pieces = pieces.flatMap(poly => cutBy(poly, B));
          A.cut = pieces;
          A.gone = !pieces.length;
          if (A.gone) dropped++; else seamClipped++;
          continue;
        }
        if (samples(A.P).every(pt => W.some(B => inside(pt, B.P)))) { A.gone = true; dropped++; continue; }
        A.depth = 1 + Math.max(...W.map(B => B.depth)); setBack++;
      }
      // rebuild the index lists: dropped faces out, set-back faces on their own vertices
      const byPart = new Map();
      for (const q of live) { if (!q.gone && !q.depth && !q.cut) continue; let L = byPart.get(q.p); if (!L) byPart.set(q.p, L = []); L.push(q); }
      for (const [p, L] of byPart) {
        const drop = new Set(), cuts = [];
        for (const q of L) {
          if (q.gone) { drop.add(q.t); continue; }
          if (q.cut) { cuts.push(q); drop.add(q.t); continue; }
          const off = Math.min(.006, SETBACK * q.depth);
          for (let k = 0; k < 3; k++) {
            const v = p.idx[q.t + k], o = p.pos.length / 3;
            p.pos.push(p.pos[v * 3] - q.n[0] * off, p.pos[v * 3 + 1] - q.n[1] * off, p.pos[v * 3 + 2] - q.n[2] * off);
            p.nor.push(p.nor[v * 3], p.nor[v * 3 + 1], p.nor[v * 3 + 2]); p.uv.push(p.uv[v * 2], p.uv[v * 2 + 1]); p.cl.push(p.cl[v * 4], p.cl[v * 4 + 1], p.cl[v * 4 + 2], p.cl[v * 4 + 3]);
            p.idx[q.t + k] = o;
          }
        }
        for (const q of cuts) {
          const ids = p.idx.slice(q.t, q.t + 3), savedSource = SRC;
          SRC = q.src;
          for (const poly of q.cut) {
            const v = poly.map(b => {
              const sample = (arr, size) => Array.from({ length: size }, (_, j) => ids.reduce((sum, id, k) => sum + arr[id * size + j] * b[k + 2], 0));
              const xyz = sample(p.pos, 3), n = sample(p.nor, 3), inv = 1 / (Math.hypot(...n) || 1);
              return vtx(p, ...xyz, n.map(x => x * inv), ...sample(p.uv, 2), sample(p.cl, 4));
            });
            for (let k = 1; k + 1 < v.length; k++) tri(p, v[0], v[k], v[k + 1], q.n);
          }
          SRC = savedSource;
        }
        if (drop.size) { const I = [], S = []; for (let t = 0; t < p.idx.length; t += 3) if (!drop.has(t)) { I.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]); S.push(p.src[t / 3]); } p.idx = I; p.src = S; }
      }
      return { dropped, setBack, seamClipped };
    }
    function build() {
      const out = new Map();
      out.coplanar = resolveCoplanar();
      if (auditSolids) out.solids = new Map();
      for (const [mat, q] of parts) {
        if (!q.idx.length) continue;
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute(q.pos, 3));
        g.setAttribute('normal', new T.Float32BufferAttribute(q.nor, 3));
        g.setAttribute('uv', new T.Float32BufferAttribute(q.uv, 2));
        g.setAttribute('clad', new T.Float32BufferAttribute(q.cl, 4));
        g.setIndex(q.pos.length / 3 > 65535 ? new T.Uint32BufferAttribute(q.idx, 1) : new T.Uint16BufferAttribute(q.idx, 1));
        g.computeBoundingBox(); g.computeBoundingSphere();
        if (auditSolids) for (let i = 0; i < q.src.length; i++) {
          const id = sealed.get(q.src[i]);
          if (!id) continue;
          if (!out.solids.has(id)) out.solids.set(id, []);
          out.solids.get(id).push(q.idx.slice(i * 3, i * 3 + 3).map(j => q.pos.slice(j * 3, j * 3 + 3)));
        }
        out.set(mat, g);
      }
      return out;
    }
    const call = f => (...a) => { SRC++; return f(...a); };
    return { wall: call(wall), coping: call(coping), copingArc: call(copingArc), parapet: call(parapet), floorPoly: call(floorPoly), floorArc: call(floorArc), floorDisc: call(floorDisc),
      slab: call(slab), pylon: call(pylon), spout: call(spout), planterBox: call(planterBox), roundBed: call(roundBed), reliefFrame: call(reliefFrame), flight: call(flightMesh), tiers: call(tiers), radialEnd: call(radialEnd), curtain: call(curtain), build, parts };
  }

  // ============================================================================ the design, assembled
  const PLAN = plan();
  // the cliff falls and the relief panels sit on the curtain line (their arc length on it)
  CLIFF_FALLS = PLAN.cliffFalls.map(f => {
    const pts = LINE.filter(q => q.side === f.side), q = pts.reduce((a, b) => Math.abs(b.v - f.v) < Math.abs(a.v - f.v) ? b : a, pts[0]);
    return Object.assign({ s: q.s, q }, f);
  });
  // The crest's rendered lip uses these exact two cross-section segments.
  // Keep dressing and waterfall sources tied to the same surface instead of a guessed plane.
  function cliffCrestPoint(q, back = 0) {
    const top = q.top - fallNotch(q.s);
    const batter = cliffBatter(top, top), front = batter - cliffDisp(q.s, top);
    const lipY = top + .35 + .5 * vnoise(q.s / 5, 1);
    const d = clamp(back, 0, 7.2);
    const o = d <= 3.2 ? lerp(front, batter + 3.2, d / 3.2) : batter + d;
    const y = d <= 3.2 ? lerp(top, lipY, d / 3.2) : lerp(lipY, top - 1.4, (d - 3.2) / 4);
    return [q.x + q.nx * o, y, q.z + q.nz * o];
  }
  // Interpolate the rendered curtain rows to anchor dressing and water against their real surface.
  function cliffFacePoint(q, y) {
    const base = LV.base - 1.5, top = q.top - fallNotch(q.s);
    const v = clamp((y - base) / (top - base) * 34, 0, 34), row = Math.floor(v);
    const point = r => {
      const h = lerp(base, top, r / 34), relief = reliefAt(PLAN.reliefs, q, h);
      return relief ? relief.dd : cliffBatter(h, top) - cliffDisp(q.s, h);
    };
    const d = lerp(point(row), point(Math.min(34, row + 1)), v - row);
    return [q.x + q.nx * d, clamp(y, base, top), q.z + q.nz * d];
  }

  // a cliff fall: from the notch's floor (a short run over the crest) it leaves the edge and falls; the face's ledges
  // under it (the most protruding across its width, plus a clearance) throw it out again: a cascade down the rock
  function cliffFallPath(f) {
    const q = f.q, top = q.top - fallNotch(q.s), cols = LINE.filter(p => p.side === q.side && Math.abs(p.s - q.s) <= f.width * .55);
    const face = y => Math.min(...cols.map(p => {
      const [x, , z] = cliffFacePoint(p, y);
      return (x - p.x) * p.nx + (z - p.z) * p.nz;
    })) - .24;   // along n (into the rock)
    const pt = (o, y, w) => {
      const drop = Math.max(0, top - y), drift = f.width * .19 * Math.sin(drop * .23) * sstep(1, 8, drop);
      return [+(q.x + q.nx * o + q.nz * drift).toFixed(3), +y.toFixed(3), +(q.z + q.nz * o - q.nx * drift).toFixed(3), +w.toFixed(3)];
    };
    const source = (d, w) => { const p = cliffCrestPoint(q, d); return [+p[0].toFixed(3), +(p[1] + .055).toFixed(3), +p[2].toFixed(3), +w.toFixed(3)]; };
    const path = [source(2.25, f.width * .40), source(1.4, f.width * .56), source(.6, f.width * .70), source(0, f.width * .78)];
    const lip = cliffCrestPoint(q);
    let o = (lip[0] - q.x) * q.nx + (lip[2] - q.z) * q.nz, y = top + .055, vy = 0, vo = 1.25, run = 0, last = [o, y];
    const dt = .02, g = 9.8;
    while (y > LV.water) {
      vy += g * dt; y -= vy * dt; o -= vo * dt;
      const fy = face(y);
      if (o > fy) { o = fy; vo = Math.max(vo * .6, .5); vy *= .82; }          // on a ledge: thrown out, slowed
      run += Math.hypot(o - last[0], y - last[1]); last = [o, y];
      if (run > .45 || y <= LV.water) {
        const drop = top - y, flare = .78 + .35 * sstep(1, 25, drop) + .11 * Math.sin(drop * .57) * sstep(0, 5, drop);
        path.push(pt(o, Math.max(y, LV.water), f.width * flare)); run = 0;
      }
    }
    return { path, top, crest: [...lip, 0] };
  }
  for (const f of CLIFF_FALLS) {
    const q = f.q, { path, top, crest } = cliffFallPath(f);
    PLAN.falls.push({ x: crest[0], z: crest[2], yaw: Math.atan2(-q.nx, -q.nz), width: f.width, top, bottom: LV.water, id: 'A1 cliff fall', path });
  }
  // a relief's face: a vertical plane cut into the curtain, through the line's point nearest its v moved
  // RELIEF.face along the normal (toward the bowl: the plinth stays on the walk's paving), facing the platform's
  // centre (b). The curtain is flattened onto it round the relief (RELIEF.edge beyond its front) and recessed
  // RELIEF.deep inside it (hidden by the relief block; the carved decal shows there when the M1 dressing is not
  // loaded); the frame (Mesher reliefFrame) is built on it. The socket is the plane's point on the walk: the block's
  // front stands on it.
  for (const r of PLAN.reliefs) {
    const pts = LINE.filter(q => q.side === r.side), q = pts.reduce((a, b) => Math.abs(b.v - r.v) < Math.abs(a.v - r.v) ? b : a, pts[0]);
    const [cx, cz] = W(0, VC), bl = Math.hypot(cx - q.x, cz - q.z);     // the face turned to the platform's centre
    Object.assign(r, { px: q.x + q.nx * RELIEF.face, pz: q.z + q.nz * RELIEF.face, bx: (cx - q.x) / bl, bz: (cz - q.z) / bl });
    PLAN.sockets.push({ id: r.id, kind: 'relief', x: +r.px.toFixed(3), y: r.y0, z: +r.pz.toFixed(3), yaw: +Math.atan2(r.bx, r.bz).toFixed(5), width: r.width, height: +(r.y1 - r.y0).toFixed(3), u: +UV(r.px, r.pz)[0].toFixed(3), v: +UV(r.px, r.pz)[1].toFixed(3) });
  }
  // camera skin along the curtain: boxes from the face (1 m into the bowl) 5 m into the rock
  for (let i = 0; i + 1 < LINE.length; i += 4) {
    const a = LINE[i], b = LINE[Math.min(LINE.length - 1, i + 4)], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < .5) continue;
    const nx = (a.nx + b.nx) / 2, nz = (a.nz + b.nz) / 2, mx = (a.x + b.x) / 2 + nx * 1.5, mz = (a.z + b.z) / 2 + nz * 1.5;
    PLAN.colliders.push(obbW(mx, mz, 2.5, len / 2 + .3, Math.atan2(b.x - a.x, b.z - a.z), LV.base - 2, Math.min(a.top, b.top) - 1, 'cliff', { cam: true }));
  }

  function build(T, opts) {
    const M = Mesher(T, opts?.auditSolids);
    for (const f of PLAN.ops) f(M);
    M.curtain(LINE, PLAN.reliefs, CLIFF_FALLS);
    for (const r of PLAN.reliefs) M.reliefFrame(r, r.plinth);
    return M.build();
  }

  const api = { THETA, G, D, R, W, UV, YAW, LV, VC, CIR, HB, PIER, STAIR, MATS, CLAD, PLAN, LINE, BOWL, BOWL_LOCAL, BASIN, BASIN_LOCAL, SEA, inPoly, carve, build, nearestLine, cliffCrestPoint, cliffFacePoint };
  root.SinAbzuArrival = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
