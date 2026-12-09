/* ABZU · M1, the arrival dock — its dressing: the furniture kit, the flowers, the violet planters and the trees of the
   uploads (tools/abzu-m1-assets.cjs splits and compresses them into assets/abzu/m1), placed over A1 (abzu-arrival.js).
   ---------------------------------------------------------------------------------------------------------------
   plan(A)   pure data (node tests read it): the items { id, piece, x, y, z, yaw, s, mirror, ground } and their
             colliders (abzu-world.js format). From the arrival's sockets: a brazier on every brazier socket (the
             plaza, the circle's rim, the pylons, the processional way), a banner on every banner socket (facing the
             way the socket says: toward the arrival, as in the reference), the two Lamassu reliefs set in the
             cliff's dressed faces (scaled to them, the right one mirrored: both bulls stride toward the harbour),
             flowers in every planter, a tree in every tree bed (its foot sunk into the mound of its soil), the two
             harbour markets (kiosk, pergola, cargo, crates, pots). Authored: the violet planters before the gate's
             pylons and flanking the reliefs, cargo on the quay, pots by the gate's trees, flowers along the foot of
             the cliff on the crescent walks, trees on the canyon's crest. Items with `ground` stand on the terrain:
             their height (and whether the slope takes them) is read when built. A piece's `size` scales its items.
   load()    the five packs (GLTFLoader + Meshopt): each piece with its near level and its far one (`<name>_LOD1`).
   build()   one InstancedMesh per piece, level and primitive (mirrored pieces as plain meshes, their winding kept by
             three); the soil of the beds in one mesh (a mound round each tree, mud and leaf litter of the M1 ground
             when it is loaded); a flame over each brazier (a card turned to the camera about the vertical, its
             flicker in the shader, additive, with a glow). update(x, y, z) sorts the instances between the levels
             by distance (over the item's scale) and drops the far ones; abzu-world.js calls it a few times a second.
   Classic script, no dependency: window.SinAbzuM1Dressing = { plan, load, build, moundAt, PIECES, MOUND, FILES, DIR, FLAME }. */
(function (root) {
  'use strict';
  const DIR = 'assets/abzu/m1/';
  const FILES = Object.freeze(['m1-props.glb', 'm1-flowers.glb', 'm1-pot.glb', 'm1-ancient-trees.glb', 'm1-trees.glb', 'm1-pachira.glb']);
  // per piece: its pack, the distances (m) of its near level and of its culling (both grow with the item's scale),
  // its shadow, its collider (half extents across x and z of the piece, its height; none for plants and small
  // pots), whether it blocks the camera, its size in the scene (a factor on the kit's: the small props and the stalls
  // read too small beside the hero and the architecture), and for a tree how deep its foot goes into the soil (the
  // kit's trunks stand on a cut, Tree3's 0.31 m over its origin)
  const P = (file, near, far, o) => Object.freeze(Object.assign({ file, near, far, shadow: false, box: null, cam: false, size: 1, sink: 0 }, o || {}));
  const PIECES = Object.freeze({
    // the relief block: its front (the frame and the glazed panel, the bull before it) is `relief.w` × `relief.h`
    // over x −2.55 … 2.45 and y 0 … 4.05, its face at z = relief.front; its plinth runs ±3.12 and stands 0.57 proud
    M1_Lamassu: P(0, 34, 260, { shadow: true, box: [3.1, 1.3, 4.19], cam: true, relief: Object.freeze({ w: 5.0, h: 4.05, front: .6, x: -.05, plinth: 1.05, plinthHalf: 3.12 }) }),
    M1_Kiosk: P(0, 28, 200, { shadow: true, box: [2.2, 1.95, 3.18], cam: true, size: 1.15 }),
    M1_Pergola: P(0, 28, 200, { shadow: true, box: [2.4, 1.78, 3.4], cam: true, size: 1.15 }),
    M1_Brazier: P(0, 22, 240, { shadow: true, box: [.72, .72, 1.71] }),
    M1_Banner: P(0, 24, 200, { shadow: true, box: [.32, .32, 3.19], size: 1.45 }),
    M1_PotTall: P(0, 14, 90, { shadow: true, box: [.5, .27, .91], size: 1.3 }),
    M1_PotLow: P(0, 10, 55, { size: 1.3 }), M1_PotSmall: P(0, 10, 55, { size: 1.3 }), M1_PotWide: P(0, 12, 95, { size: 1.3, box: [.24, .215, .52] }),
    M1_Crates: P(0, 16, 100, { shadow: true, box: [.44, .45, .745], size: 1.3 }),
    M1_Cargo: P(0, 16, 100, { shadow: true, box: [.66, .82, .96], size: 1.25 }),
    M1_FlowerBed: P(1, 18, 142, { size: 1.3 }), M1_FlowerMid: P(1, 18, 142, { size: 1.3 }), M1_FlowerTall: P(1, 18, 172, { size: 1.3 }),
    M1_VioletPot: P(2, 16, 120, { shadow: true, box: [.27, .28, .78] }),
    M1_AncientTree1: P(3, 55, 800, { shadow: true, sink: .55 }), M1_AncientTree2: P(3, 55, 800, { shadow: true, sink: .55 }),
    M1_Tree1: P(4, 42, 700, { shadow: true, sink: .3 }), M1_Tree2: P(4, 42, 700, { shadow: true, sink: .3 }), M1_Tree3: P(4, 42, 700, { shadow: true, sink: .62 }),
    M1_Pachira_A: P(5, 24, 175), M1_Pachira_B: P(5, 20, 140), M1_Pachira_C: P(5, 23, 165), M1_Pachira_D: P(5, 25, 175)
  });
  // the soil of a bed rises into a mound round its tree (height over `soil`, at a point of the bed's own frame):
  // 0 at the walls, `peak` at the middle; a planter's soil stays flat
  const MOUND = Object.freeze({ square: .26, round: .5, harbour: .66 });
  function moundAt(bed, lx, lz) {
    if (bed.kind !== 'treebed') return 0;
    const R = bed.inner, x = bed.round ? Math.hypot(lx, lz) / R : Math.pow(Math.pow(Math.abs(lx), 4) + Math.pow(Math.abs(lz), 4), .25) / R;
    if (x >= 1) return 0;
    // The mature roots spread almost across the full harbour bed. A wide,
    // low earth shoulder supports them; taper to zero at the original curb.
    if (bed.round && bed.id?.startsWith('A1-harbour-ancient-')) return MOUND.harbour * (1 - x * x * x) ** 2;
    return (bed.round ? MOUND.round : MOUND.square) * (1 - x * x) * (1 - x * x);
  }
  // the brazier's bowl and the dynamic flame card set over it, in the piece's metres
  const FLAME = Object.freeze({ y: 1.18, w: .95, h: 1.25 });
  const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

  // ============================================================================ the plan (data)
  function plan(A) {
    const { W, UV, YAW, LV, HB, VC, CIR } = A, items = [], colliders = [], DEG = Math.PI / 180;
    const put = (id, piece, x, y, z, yaw, o) => {
      if (!PIECES[piece]) throw new Error('[M1 dressing] unknown piece ' + piece);
      const it = Object.assign({ id, piece, x: +x.toFixed(3), y: +y.toFixed(3), z: +z.toFixed(3), yaw: +yaw.toFixed(5), s: 1, mirror: false, ground: false }, o || {});
      it.s = +(it.s * PIECES[piece].size).toFixed(4);
      items.push(it); return it;
    };
    const at = (id, piece, u, v, y, lam, o) => { const [x, z] = W(u, v); return put(id, piece, x, y, z, YAW(lam), o); };
    // a point in a socket's own frame (f forward along its yaw, l to its side, as abzu-arrival.js obox)
    const inFrame = (s, f, l) => [s.x + Math.sin(s.yaw) * f + Math.cos(s.yaw) * l, s.z + Math.cos(s.yaw) * f - Math.sin(s.yaw) * l];
    const sockets = A.PLAN.sockets;

    const hang = (id, x, y, z, yaw, s, pitch = 1.72) =>
      put(id, 'M1_FlowerMid', x, y, z, yaw, { s, pitch });
    const awayFromFalls = (x, z, pad = 2.8) =>
      !A.PLAN.falls.some(f => Math.hypot(x - f.x, z - f.z) < f.width * .58 + pad);
    const toAxis = (u) => u === 0 ? 0 : (u < 0 ? Math.PI / 2 : -Math.PI / 2);
    // Garden-pots use the approved sculpted vessel. Seat two separate original
    // flower shapes at its measured lip instead of leaving stray flowers on the paving.
    const gardenPot = (id, u, v, y, lam, size = 1.62) => {
      const pot = at(id + '-pot', 'M1_PotWide', u, v, y, lam, { s: size });
      const lip = y + .45 * pot.s;
      for (const [j, l, f, piece, scale] of [[0, -.17, .035, 'M1_FlowerTall', .90], [1, .17, -.055, 'M1_FlowerMid', 1.08]]) {
        const [x, z] = inFrame(pot, f * pot.s, l * pot.s);
        put(id + '-bloom-' + j, piece, x, lip + (j ? -.045 : 0), z, pot.yaw + j * .84, { s: scale * size, vessel: pot.id });
      }
    };
    for (const s of sockets) {
      if (s.kind === 'brazier') {
        const onPylon = !s.plinth && s.y > LV.harbour - .1 || /gate-brazier|rear-brazier/.test(s.id);
        put(s.id, 'M1_Brazier', s.x, s.y, s.z, YAW(toAxis(s.u)), { s: onPylon ? .97 : 1.12, flame: true });
      } else if (s.kind === 'banner') {
        put(s.id, 'M1_Banner', s.x, s.y, s.z, YAW(s.face ?? Math.PI), { s: 1.27 });
      } else if (s.kind === 'planter') {
        // three clumps on the soil, the tall one at the back; the layout turned a quarter per planter
        const r = s.inner, turn = 0;
        const wetBed = /^A1-(side|ring)-planter-[LR]-20$/.test(s.id);
        const rearSideBed = /^A1-side-planter-[LR]20$/.test(s.id);
        const hasPachira = wetBed || rearSideBed;
        // Let the Pachira read as the central canopy; keep flowers as low accents at its feet.
        const spots = hasPachira
          ? [['M1_FlowerBed', .55, .38, .98], ['M1_FlowerMid', .43, -.51, .95], ['M1_FlowerBed', -.42, -.53, .9]]
          : [['M1_FlowerTall', -.42, -.29, 1.0], ['M1_FlowerMid', .41, .36, 1.04], ['M1_FlowerBed', .43, -.42, 1.03], ['M1_FlowerBed', -.34, .49, .91]];
        spots.forEach(([piece, f, l, sc], j) => {
          const c = Math.cos(turn), sn = Math.sin(turn), ff = (f * c - l * sn) * r, ll = (f * sn + l * c) * r, [x, z] = inFrame(s, ff, ll);
          put(s.id + '-flower-' + j, piece, x, s.soil, z, s.yaw + turn + j * 1.27, { s: sc * (hasPachira ? 1.44 : 1.78) });
        });
        // The compact Pachira belongs at the wet side and ring terraces, not on the axial stairs.
        if (hasPachira) {
          const piece = rearSideBed ? 'M1_Pachira_C' : 'M1_Pachira_B';
          const [x,z] = inFrame(s, -.06, 0);
          put(s.id + '-pachira', piece, x, s.soil - .045, z, s.yaw + hash(s.x,s.z) * 5.5, { s: rearSideBed ? .82 : 1.11 });
        }
        // Trail out of selected water-facing planters. Anchor within the planter's soil and
        // stay low enough that the pot, not a hovering flower mesh, hides the root.
        if (/^A1-(side|ring)-planter-[LR](?:-60|-40|-20|20|60)$/.test(s.id)) {
          const outward = Math.atan2(s.u, s.v - VC) + (s.id.startsWith('A1-side') ? Math.PI : 0);
          const yaw = YAW(outward), [x, z] = inFrame({ ...s, yaw }, r * .76, r * .15);
          hang(s.id + '-trail', x, s.top - .075, z, yaw, 1.82, 1.87);
        }
      } else if (s.kind === 'treebed') {
        // the tree's foot in the mound (its sink below the mound's top), flowers on the mound's flanks
        put(s.id + '-tree', s.tree, s.x, s.soil + moundAt(s, 0, 0) - PIECES[s.tree].sink - (s.round ? .21 : 0), s.z, hash(s.z, s.x) * Math.PI * 2);
        // Taller silhouettes frame the upper harbour inside its broad soil beds,
        // away from the market route and in front of, not on top of, the mature trunks.
        if (s.round && s.id.startsWith('A1-harbour-ancient-')) {
          const [x,z] = W(s.u - Math.sign(s.u) * 4.38, s.v - .92);
          const dx = x - s.x, dz = z - s.z, cos = Math.cos(s.yaw), sin = Math.sin(s.yaw);
          const soil = s.soil + moundAt(s, cos * dx - sin * dz, sin * dx + cos * dz);
          put(s.id + '-pachira', s.u < 0 ? 'M1_Pachira_A' : 'M1_Pachira_D', x, soil - .052,
            z, s.yaw + (s.u < 0 ? .8 : 2.2), { s: .99 });
        }
        const big = !!s.round, spots = big ? [0, 1, 2, 3, 4, 5].map(k => [Math.cos(k * 1.047 + .4) * s.inner * .8, Math.sin(k * 1.047 + .4) * s.inner * .8])
          : [[1, 1], [-1, -1]].map(([f, l]) => [f * s.inner * .7, l * s.inner * .7]);
        spots.forEach(([f, l], j) => {
          const [x, z] = inFrame(s, f, l);
          put(s.id + '-flower-' + j, j % 3 === 2 ? 'M1_FlowerMid' : 'M1_FlowerBed', x, s.soil + moundAt(s, f, l) - .03, z, s.yaw + j * 1.7, { s: big ? 1.72 : 1.32 });
        });
      } else if (s.kind === 'relief') {
        // The glazed panel sits in the cut rock, not in front of it. Retain the depth
        // of the sculpted bull and plinth while burying the flat back of the panel.
        const R = PIECES.M1_Lamassu.relief, k = s.width / R.w, back = R.front * k + .05, fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
        const mirror = s.u > 0, ox = R.x * k * (mirror ? -1 : 1);     // the front's centre onto the socket
        put(s.id, 'M1_Lamassu', s.x - fx * back - fz * ox, s.y, s.z - fz * back + fx * ox, s.yaw, { s: +k.toFixed(4), mirror, relief: true });
      } else if (s.kind === 'market') {
        // the stall faces the processional way: the kiosk north, the pergola south, the cargo behind the kiosk
        // (clear of the ancient tree's round bed beyond u 35)
        const sg = Math.sign(s.u), face = toAxis(s.u), v0 = s.v, u = du => sg * du, side = s.id.slice(-1);
        at('A1-kiosk-' + side, 'M1_Kiosk', u(26.4), v0 + 5.25, s.y, face, { s: 1.39 });
        at('A1-pergola-' + side, 'M1_Pergola', u(26.2), v0 - 4.15, s.y, face, { s: 1.42 });
        at('A1-cargo-' + side, 'M1_Cargo', u(32.6), v0 + 5.65, s.y, face + .42 * sg, { s: 1.35 });
        at('A1-crates-' + side + '0', 'M1_Crates', u(31.7), v0 + 2.8, s.y, face - .3 * sg, { s: 1.28 });
        at('A1-crates-' + side + '1', 'M1_Crates', u(32.7), v0 + 8.0, s.y, face + .9 * sg, { s: 1.05 });
        at('A1-pot-' + side + '0', 'M1_PotTall', u(30.6), v0 + 8.5, s.y, face + 1.2, { s: 1.17 });
        at('A1-pot-' + side + '1', 'M1_PotSmall', u(31.9), v0 + 8.8, s.y, face);
        at('A1-pot-' + side + '2', 'M1_PotLow', u(24.0), v0 + 1.8, s.y, face);
        at('A1-pot-' + side + '3', 'M1_PotTall', u(31.0), v0 - 1.8, s.y, face - .8, { s: .9 });
        // Group the market's planters and cargo around the supports, with a
        // broad clear lane between the stalls and the imperial processional axis.
        for (const [j, du, dv, sc] of [[0, 22.2, -7.6, 1.58], [1, 21.3, -5.7, 1.28], [2, 22.0, .1, 1.77], [3, 22.25, 3.0, 1.43], [4, 30.8, -6.6, 1.45]]) {
          gardenPot('A1-harbour-display-' + side + j, u(du), v0 + dv, s.y, face + j * .42, sc);
        }
        at('A1-harbour-loading-' + side, 'M1_Cargo', u(31.3), v0 - 4.4, s.y, face - .24 * sg, { s: 1.24 });
      }
    }
    // the gate: the violet planters before the pylons (the Lamassu reliefs are in the cliffs: the relief sockets)
    for (const sg of [-1, 1]) {
      const side = sg < 0 ? 'L' : 'R';
      at('A1-violet-' + side, 'M1_VioletPot', sg * 10.6, 5.6, LV.gate, Math.PI / 2, { s: 1.87 });
      // pots by the trees behind the gate
      at('A1-gate-pot-' + side + '0', 'M1_PotTall', sg * 9.3, -14.6, LV.gate, sg * .6);
      at('A1-gate-pot-' + side + '1', 'M1_PotSmall', sg * 10.1, -13.4, LV.gate, 0);
      // the quay: crates and cargo against its back wall, clear of the bollards, the pier and the stairs' feet
      at('A1-quay-cargo-' + side, sg < 0 ? 'M1_Crates' : 'M1_Cargo', sg * 6.0, HB.v1 + 1.9, LV.quay, sg * .3);
      at('A1-quay-pot-' + side, sg < 0 ? 'M1_PotTall' : 'M1_PotSmall', sg * 7.6, HB.v1 + 1.7, LV.quay, 1.1, { s: .9 });
      // Alternating large vessels and planted vessels at the feet and heads of
      // the main stairs. They belong to the buttress margins, not treads or mosaic.
      for (const [label, u, v, y, size] of [
        ['gatewalk-a', 8.96, 9.15, LV.gate, 1.52], ['gatewalk-b', 10.65, 9.8, LV.gate, 1.22],
        ['front-ring-a', 9.45, 39.55, LV.ring, 1.48], ['front-ring-b', 11.2, 40.5, LV.ring, 1.25],
        ['circle-head-a', 8.6, 47.2, LV.circle, 1.55], ['circle-head-b', 10.35, 48.65, LV.circle, 1.26],
        ['circle-rear-a', 8.7, 81.05, LV.circle, 1.52], ['circle-rear-b', 10.1, 80.22, LV.circle, 1.21],
        ['harbour-stair-a', 10.9, 105.6, LV.harbour, 1.72], ['harbour-stair-b', 12.75, 106.25, LV.harbour, 1.34]
      ]) gardenPot('A1-stair-garden-' + side + '-' + label, sg * u, v, y, Math.PI + sg * .28, size);
      // Measure every group against the broad annular pads, not the staircase.
      // The inner disc stays bare; stagger three vessels into short garden
      // islands at the stone margins. A tall purple silhouette punctuates each.
      for (const [zone, y, arcs] of [
        ['circle', LV.circle, [[-33, 21.05], [33, 21.05]]],
        ['ring', LV.ring, [[-49, 27.22], [49, 27.22]]]
      ]) for (const [j, [angle, baseR]] of arcs.entries()) {
        for (const [k, d, r, size] of [[0, -2.9, 0, 1.60], [1, .1, -.30, 1.78], [2, 3.1, .09, 1.52]]) {
          const a = (angle + d) * DEG, rho = baseR + r;
          const u = sg * rho * Math.cos(a), v = VC + rho * Math.sin(a);
          const key = 'A1-' + zone + '-island-' + side + j + '-' + k;
          if (k === 1) at(key, 'M1_VioletPot', u, v, y, -sg * .48, { s: 1.78 });
          else gardenPot(key, u, v, y, -sg * .48, size);
        }
      }
      // Use the generous ends of the outer promenade for larger market clusters.
      // Keep a continuous route on its inland side, with no props on the bridge
      // mouth or stairs. All three decorative pieces share this cluster.
      for (const [j, deg, radius] of [[0, -47, 43.35], [1, 12, 43.45]]) {
        const a = deg * DEG, u = sg * radius * Math.cos(a), v = VC + radius * Math.sin(a);
        const facing = Math.atan2(u, v - VC);
        at('A1-side-retreat-' + side + j, j ? 'M1_Kiosk' : 'M1_Pergola', u, v, LV.circle, facing, { s: j ? .88 : .9 });
        for (const [k, delta, r] of [[0, -3.1, 42.6], [1, 3.2, 42.6]]) {
          const b = (deg + delta) * DEG;
          at('A1-side-retreat-prop-' + side + j + k, k ? 'M1_PotTall' : 'M1_Crates',
            sg * r * Math.cos(b), VC + r * Math.sin(b), LV.circle, facing + k * .8, { s: 1.18 });
        }
        const b = (deg - 4.45) * DEG;
        at('A1-side-retreat-violet-' + side + j, 'M1_VioletPot', sg * 43.15 * Math.cos(b),
          VC + 43.15 * Math.sin(b), LV.circle, facing + .4, { s: 1.59 });
        // Dress the water side of each stall with a distinct banner/cargo silhouette.
        const atMarket = (tag, piece, offset, r, size, yaw = facing) => {
          const angle = (deg + offset) * DEG;
          return at('A1-side-market-' + side + j + '-' + tag, piece, sg * r * Math.cos(angle),
            VC + r * Math.sin(angle), LV.circle, yaw, { s: size });
        };
        atMarket('banner', 'M1_Banner', 3.0, 43.12, 1.19, Math.PI + sg * .34);
        atMarket('cargo', 'M1_Cargo', 10.5, 43.8, 1.20, facing + sg * .36);
        for (const [k, da, rr, ss] of [[0, -5.5, 43.45, 1.45], [1, 7.1, 44.35, 1.24]]) {
          const angle = (deg + da) * DEG;
          gardenPot('A1-side-market-' + side + j + '-garden-' + k,
            sg * rr * Math.cos(angle), VC + rr * Math.sin(angle), LV.circle, facing + .2, ss);
        }
      }
      // flowers along the harbour terrace's south parapet, between the pylons and the pergolas
      for (const [j, du] of [16, 18.6, 21.2].entries()) at('A1-harbour-flower-' + side + j, j === 1 ? 'M1_FlowerMid' : 'M1_FlowerBed', sg * du, HB.v0 + 2.4, LV.harbour, j * 1.3, { s: 1.44 });
      // flowers at the foot of the cliff along the crescent walk (+13.5), clear of the relief's plinth; flanking the
      // relief: a violet planter (its length along the walk) and flowers at each end of its plinth
      const rel = sockets.find(q => q.kind === 'relief' && Math.sign(q.u) === sg), rho = CIR.walk - .55;
      const relPhi = rel ? Math.atan2(rel.v - VC, Math.abs(rel.u)) : null, relHalf = rel ? (rel.width / PIECES.M1_Lamassu.relief.w * PIECES.M1_Lamassu.relief.plinthHalf + .4) / rho : 0;
      const onWalk = (phi, r = rho) => [sg * r * Math.cos(phi), VC + r * Math.sin(phi)];
      for (const [j, a] of [-44, -32, -20, -8, 6, 18, 28].entries()) {
        if (rel && Math.abs(a * DEG - relPhi) < relHalf + .03) continue;
        const [u, v] = onWalk(a * DEG);
        at('A1-walk-flower-' + side + j, ['M1_FlowerBed', 'M1_FlowerMid', 'M1_FlowerTall'][j % 3], u, v, LV.tier, Math.atan2(u, v - VC) + j, { s: 1.28 + (j % 2) * .12 });
      }
      // Upper amphitheatre: compact garden pockets against rock, not across
      // the ascending steps. Keep each relief's architectural frame clear.
      for (const [j, a] of [-42, -6, 20].entries()) {
        if (rel && Math.abs(a * DEG - relPhi) < relHalf + .105) continue;
        for (const [k, d] of [[0, -.9], [1, .65], [2, 2.35]]) {
          const [u, v] = onWalk((a + d) * DEG, CIR.walk - .65 - k * .15);
          const key = 'A1-crescent-pocket-' + side + j + '-' + k;
          if (k === 1) at(key, 'M1_VioletPot', u, v, LV.tier, sg * .6, { s: 1.59 });
          else gardenPot(key, u, v, LV.tier, sg * .6, k ? 1.24 : 1.48);
        }
      }
      if (rel) for (const e of [-1, 1]) {
        const phi = relPhi + e * (relHalf + 1.25 / rho), [u, v] = onWalk(phi, CIR.walk - .72), lam = Math.atan2(-sg * Math.sin(phi), Math.cos(phi));
        at('A1-relief-violet-' + side + (e < 0 ? 0 : 1), 'M1_VioletPot', u, v, LV.tier, lam);
        const [fu, fv] = onWalk(phi + e * 1.7 / rho, rho);
        at('A1-relief-flower-' + side + (e < 0 ? 0 : 1), 'M1_FlowerTall', fu, fv, LV.tier, phi * 7, { s: 1.43 });
      }
    }
    // Open the middle of the composition, and use the existing tree models as two
    // irregular silhouettes along the valley's shoulders. Ground checks in build
    // reject unresolved positions; foliage never falls back to a floating height.
    const L = A.LINE;
    for (const sg of [-1, 1]) {
      const line = L.filter(q => q.side === sg);
      [.16, .25, .39, .48, .59, .76, .84].forEach((f, k) => {
        const q = line[Math.round(f * (line.length - 1))];
        if (!q) return;
        const off = 8.0 + hash(q.x, q.z) * 2.8, x = q.x + q.nx * off, z = q.z + q.nz * off;
        if (!awayFromFalls(x, z, 6)) return;
        put('A1-crest-tree-' + sg + '-' + k, ['M1_Tree1', 'M1_Tree2', 'M1_Tree3'][k % 3], x, q.top, z,
          hash(q.x, q.z) * 6.283, { ground: true, s: .66 + hash(q.z, q.x) * .42, top: q.top, nx: q.nx, nz: q.nz });
      });
    }
    // Art-directed runs: location in the dock's local v, elevation and row
    // width in metres, stated in walking order from gate to harbour. Three
    // overlapping levels follow each ledge so the eye reads one curtain with
    // falling colour, not isolated flowers scattered up the entire mountain.
    const runs = [
      ['gate-left', -1, -1, 19, 5], ['gate-right', 1, 14, 17, 4.8],
      ['lamassu-left-approach', -1, 19, 24, 4.0], ['lamassu-left-exit', -1, 54, 25, 5.2],
      ['lamassu-right-approach', 1, 28, 25.8, 4.7], ['lamassu-right-exit', 1, 64, 25.8, 5.1],
      ['upper-left', -1, 89, 21.5, 5.6], ['upper-right', 1, 97, 22.5, 5.3],
      ['harbour-left', -1, 112, 24.5, 5.6], ['harbour-right', 1, 112, 23.0, 5.0]
    ];
    if (A.cliffFacePoint) {
      const curtain = (key, sg, v, y, width) => {
        const line = L.filter(q => q.side === sg);
        const near = (value, prop) => line.reduce((best, q) => Math.abs(q[prop] - value) < Math.abs(best[prop] - value) ? q : best, line[0]);
        const center = near(v, 'v');
        for (const [k, t] of [-.56, -.38, -.19, 0, .19, .38, .56].entries()) {
          const q = near(center.s + t * width * 1.44, 's');
          const py = y - 1.40 * Math.abs(t) + [.12, .58, -.18, .74, -.48, .22, -.05][k];
          const p = A.cliffFacePoint(q, py);
          if (Math.abs(p[1] - py) > .15 || !awayFromFalls(p[0], p[2], 1.0)) continue;
          const [u, pv] = UV(p[0], p[2]);
          if (sockets.some(r => r.kind === 'relief' && Math.sign(r.u) === sg && py < r.y + r.height + 1.65 && py > r.y - .4 &&
            Math.hypot(u - r.u, pv - r.v) < r.width * .65 + 1.45)) continue;
          const yaw = Math.atan2(-q.nx, -q.nz);
          put('A1-cascade-' + key + '-upper-' + k, 'M1_FlowerMid', p[0] + q.nx * .10, p[1], p[2] + q.nz * .10, yaw,
              { s: 2.32 - .53 * Math.abs(t), pitch: 1.42, stretch: 1.22, cliff: true, row: key, rowLevel: 'upper' });
          // The roots of the hanging tier overlap the upper crown; the blades
          // fall through it rather than drawing a separate floating lower row.
          if (k === 0 || k === 6) continue;
          const b = A.cliffFacePoint(q, py + .70 - .46 * Math.abs(t));
          put('A1-cascade-' + key + '-trailing-' + k, 'M1_FlowerTall', b[0] + q.nx * .10, b[1], b[2] + q.nz * .10, yaw,
              { s: 2.85 - .78 * Math.abs(t), pitch: 2.22 + .26 * Math.abs(t), stretch: 1.48, cliff: true, row: key, rowLevel: 'trailing' });
          if (k === 1 || k === 5) continue;
          // Fetch the actual lower face again: real ledges are not a plane.
          const tailY = py - 2.15 + (k === 2 ? -.32 : k === 4 ? .40 : 0);
          const tail = A.cliffFacePoint(q, tailY);
          if (tail[1] < 15 || Math.abs(tail[1] - tailY) > .2) continue;
          const [tu, tv] = UV(tail[0], tail[2]);
          if (sockets.some(r => r.kind === 'relief' && Math.sign(r.u) === sg &&
            tail[1] < r.y + r.height + .7 && tail[1] > r.y && Math.hypot(tu - r.u, tv - r.v) < r.width * .71 + 1.2)) continue;
          put('A1-cascade-' + key + '-tail-' + k, 'M1_FlowerTall', tail[0] + q.nx * .1, tail[1], tail[2] + q.nz * .1, yaw,
              { s: 2.35 - .35 * Math.abs(t), pitch: 2.38, stretch: 1.51, cliff: true, row: key, rowLevel: 'tail' });
        }
      };
      runs.forEach(r => curtain(...r));
    }
    // A few ordered ribbons over the actual crest geometry. Leave a broad
    // clear cutout at each of the four waterfall sources.
    if (A.cliffCrestPoint) for (const [sg, vv] of [[-1, [24, 59, 103]], [1, [23, 63, 111]]]) {
      const line = L.filter(q => q.side === sg);
      for (const [k, v] of vv.entries()) {
        const center = line.reduce((best, q) => Math.abs(q.v - v) < Math.abs(best.v - v) ? q : best, line[0]);
        for (const [j, t] of [-2.0, -.67, .67, 2.0].entries()) {
          const q = line.reduce((best, q) => Math.abs(q.s - center.s - t) < Math.abs(best.s - center.s - t) ? q : best, line[0]);
          const p = A.cliffCrestPoint(q, .34);
          if (A.PLAN.falls.some(f => f.id === 'A1 cliff fall' && Math.hypot(p[0] - f.x, p[2] - f.z) < f.width + 3)) continue;
          const yaw = Math.atan2(-q.nx, -q.nz);
          put('A1-crest-ribbon-' + sg + '-' + k + '-' + j, 'M1_FlowerTall', p[0], p[1] - .08, p[2], yaw,
            { s: j === 0 || j === 3 ? 1.65 : 1.95, pitch: 1.98, cliff: true, row: 'crest-' + sg + '-' + k });
        }
      }
    }
    // colliders: every item with a box (abzu-world.js oriented boxes); the planters' and tree beds' are the arrival's
    for (const it of items) {
      const p = PIECES[it.piece];
      if (!p) throw new Error('[M1 dressing] unknown piece ' + it.piece);
      if (!p.box || it.ground) continue;
      const [hx, hz, h] = p.box;
      colliders.push({ cx: it.x, cz: it.z, hx: hx * it.s, hz: hz * it.s, yaw: it.yaw, c: Math.cos(it.yaw), s: Math.sin(it.yaw), y0: it.y, y1: it.y + h * it.s, tag: 'M1 ' + it.piece.slice(3).toLowerCase(), cam: p.cam, ceiling: false });
    }
    return { items, colliders };
  }

  // ============================================================================ loading
  // The approved source scans bake the old flame and photo floor into the
  // same primitive as the prop. Keep the original compressed assets and their
  // materials, filtering only the measured local-space triangles once at load.
  function trimScan(piece, geometry) {
    const brazier = piece === 'M1_Brazier';
    if (!brazier && piece !== 'M1_VioletPot') return 0;
    const pos = geometry.attributes?.position, index = geometry.index;
    if (!pos || !index) return 0;
    const clean = [];
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
      const ya = pos.getY(a), yb = pos.getY(b), yc = pos.getY(c);
      const lo = Math.min(ya, yb, yc), hi = Math.max(ya, yb, yc);
      const narrow = v => Math.abs(pos.getX(v)) < .22 && Math.abs(pos.getZ(v)) < .10;
      const wide = v => Math.hypot(pos.getX(v) - .016, pos.getZ(v) - .055) > .165;
      const reject = brazier ? hi >= 1.145 && lo > 1.13 && narrow(a) && narrow(b) && narrow(c)
        : hi < .038 && (wide(a) || wide(b) || wide(c));
      if (!reject) clean.push(a, b, c);
    }
    const removed = (index.count - clean.length) / 3;
    if (removed && clean.length) geometry.setIndex(clean);
    return removed;
  }
  const rootEase = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
  function harbourRootVertex(piece, x, y, z) {
    const first = piece === 'M1_AncientTree1';
    if ((!first && piece !== 'M1_AncientTree2') || y >= 2.8) return [x, y, z];
    const r = Math.hypot(x, z), base = 1 - rootEase((y - .38) / 2.42);
    const distal = rootEase((r - 1.8) / 3.65);
    const bend = (first ? 1.21 : .42) * distal * base;
    const edge = rootEase((r - 3.4) / 2.8) * base;
    const reach = r > 0 ? 1 - Math.max(0, r - 5.22) / r * edge * .92 : 1;
    const cut = y - bend;
    // Soil sits over a shallow stone slab, not a metre of empty space.
    // Smoothly compress buried tips before the foot of the basin (no visible
    // protrusions below the slab, no hard clipping plane across the root).
    const buried = cut < -.20 ? -.20 + .119 * Math.tanh((cut + .20) / .119) : cut;
    return [x * reach, buried, z * reach];
  }

  function seatHarbourBark(piece, geometry, material) {
    if (!/^M1_AncientTree[12]$/.test(piece) || !/^M1_AncientBark/.test(material?.name || '')) return;
    const p = geometry.attributes?.position, n = geometry.attributes?.normal;
    if (!p || !n || !n.setXYZ) return;
    const eps = 1e-3;
    const sub = (a, b) => a.map((v, i) => (v - b[i]) / eps);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y >= 2.8) continue;
      const dst = harbourRootVertex(piece, x, y, z);
      const dx = sub(harbourRootVertex(piece, x + eps, y, z), dst);
      const dy = sub(harbourRootVertex(piece, x, y + eps, z), dst);
      const dz = sub(harbourRootVertex(piece, x, y, z + eps), dst);
      const cx = cross(dy, dz), cy = cross(dz, dx), cz = cross(dx, dy);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      const u = cx.map((v, i) => v * nx + cy[i] * ny + cz[i] * nz), len = Math.hypot(...u) || 1;
      p.setXYZ(i, ...dst); n.setXYZ(i, u[0] / len, u[1] / len, u[2] / len);
    }
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  }

  async function load(T, asset, decoder) {
    const url = p => (asset ? asset(p) : encodeURI(p));
    const loader = new T.GLTFLoader();
    if (decoder) loader.setMeshoptDecoder(await decoder());
    const packs = await Promise.allSettled(FILES.map(f => loader.loadAsync(url(DIR + f))));
    const lib = new Map();
    const warnings = [], trimmed = {};
    packs.forEach((res, file) => {
      if (res.status === 'rejected') { warnings.push(FILES[file] + ': ' + String(res.reason?.message || res.reason)); return; }
      for (const node of res.value.scene.children) {
        const meshes = [];
        node.updateMatrixWorld(true);
        node.traverse(o => { if (o.isMesh) meshes.push(o); });
        if (!meshes.length) continue;
        const name = node.name.replace(/_LOD1$/, ''), lod = /_LOD1$/.test(node.name) ? 1 : 0;
        if (!lib.has(name)) lib.set(name, [[], []]);
        lib.get(name)[lod] = meshes.map(m => {
          const removed = trimScan(name, m.geometry);
          seatHarbourBark(name, m.geometry, m.material);
          if (removed) trimmed[node.name] = (trimmed[node.name] || 0) + removed;
          return { geometry: m.geometry, material: m.material };
        });
      }
    });
    if (!lib.size) throw new Error('No M1 dressing pack loaded: ' + warnings.join('; '));
    for (const piece of Object.keys(PIECES)) {
      const p = lib.get(piece);
      if (!p || !p[0].length) { lib.delete(piece); warnings.push(piece + ': missing near mesh'); }
      else if (!p[1].length) warnings.push(piece + ': missing distant mesh');
    }
    lib.warnings = warnings; lib.trimmed = trimmed;
    return lib;
  }

  // ============================================================================ building
  const FLAME_VERT = /* glsl */`
uniform float uTime;
varying vec2 vUv;
varying float vPhase, vFade;
void main() {
  vUv = uv;
  vec4 c = modelMatrix * instanceMatrix * vec4(0., 0., 0., 1.);
  float sc = length(instanceMatrix[0].xyz);
  vPhase = fract(sin(dot(c.xz, vec2(12.9898, 78.233))) * 43758.5453);
  // turned to the camera about the vertical; it sways a little
  vec3 toCam = cameraPosition - c.xyz; toCam.y = 0.; toCam = normalize(toCam + vec3(1e-4, 0., 0.));
  vec3 side = normalize(cross(vec3(0., 1., 0.), toCam));
  float sway = sin(uTime * 2.3 + vPhase * 6.283) * .06 * uv.y * uv.y;
  vec3 p = c.xyz + side * ((position.x + sway) * sc) + vec3(0., position.y * sc, 0.);
  vFade = 1. - smoothstep(140., 260., distance(cameraPosition, c.xyz));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
  const FLAME_FRAG = /* glsl */`
uniform float uTime;
varying vec2 vUv;
varying float vPhase, vFade;
float fh(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(fh(i), fh(i + vec2(1., 0.)), f.x), mix(fh(i + vec2(0., 1.)), fh(i + vec2(1., 1.)), f.x), f.y); }
void main() {
  float t = uTime * 1.6 + vPhase * 10.;
  vec2 q = vec2((vUv.x - .5) * 2., vUv.y);
  // the tongue: narrowing upward, torn by noise rising through it
  float n = fn(vec2(q.x * 2.2, q.y * 3. - t * 2.2)) * .6 + fn(vec2(q.x * 5., q.y * 6. - t * 3.7)) * .4;
  float width = (1. - q.y) * (.55 + .25 * n) * smoothstep(0., .18, q.y);
  float body = (1. - smoothstep(width * .35, max(width, width * .35 + .001), abs(q.x + (n - .5) * .3 * q.y))) * (1. - smoothstep(.45, 1., q.y + (n - .5) * .35));
  float core = (1. - smoothstep(0., .5, abs(q.x) + q.y * .9));
  vec3 col = mix(vec3(1., .32, .06), vec3(1., .72, .26), smoothstep(.15, .7, body)) + vec3(1., .9, .6) * core * .6;
  float flick = .85 + .15 * sin(uTime * 13. + vPhase * 40.) * sin(uTime * 7.3 + vPhase * 11.);
  float a = body * flick * vFade;
  if (a < .003) discard;
  gl_FragColor = vec4(col * a * 1.25, 1.);
}`;
  const GLOW_FRAG = /* glsl */`
uniform float uTime;
varying vec2 vUv;
varying float vPhase, vFade;
void main() {
  float d = length((vUv - vec2(.5, .42)) * vec2(1., 1.25)) * 2.;
  float flick = .82 + .18 * sin(uTime * 9.1 + vPhase * 31.) * sin(uTime * 4.7 + vPhase * 7.);
  float a = pow(max(1. - d, 0.), 2.2) * .32 * flick * vFade;
  if (a < .002) discard;
  gl_FragColor = vec4(vec3(1., .55, .2) * a, 1.);
}`;
  // One extra instanced card for nearby embers. Each face models several
  // rising particles analytically; no extra particles, meshes or physics per fire.
  const EMBER_FRAG = /* glsl */`
uniform float uTime;
varying vec2 vUv;
varying float vPhase, vFade;
float hash1(float n) { return fract(sin(n * 127.1) * 43758.54); }
void main() {
  vec3 rgb = vec3(0.);
  for (int i = 0; i < 7; i++) {
    float seed = float(i) + 14. * vPhase;
    float age = fract(uTime * mix(.38, .8, hash1(seed + 17.)) + hash1(seed));
    float yy = mix(.10, .96, age);
    float xx = .5 + (hash1(seed + 3.) - .5) * (.18 + age * .65) + sin(age * 7. + seed) * age * .09;
    float r = mix(.012, .003, age);
    vec2 d = (vUv - vec2(xx, yy)) * vec2(1., 1.45);
    float spark = (1. - smoothstep(r * .3, r, length(d))) * (1. - smoothstep(.60, 1., age));
    rgb += mix(vec3(1., .87, .53), vec3(1., .25, .03), age) * spark;
  }
  rgb *= vFade;
  if (max(max(rgb.r, rgb.g), rgb.b) < .004) discard;
  gl_FragColor = vec4(rgb, 1.);
}`;
  // the soil in a planter: Lambert, the ground's mud (texture array, world xz) when the M1 ground is loaded
  // the soil of the beds: Lambert, the ground's mud (texture array, world xz) strewn with its leaf litter in patches
  // when the M1 ground is loaded (abzu-arrival-cladding.js GROUND_ORDER: 0 leaves, 4 mud)
  function soilMaterial(T, ground) {
    const m = new T.MeshLambertMaterial({ color: ground ? 0xffffff : 0x4b3b2b, name: 'M1_PlanterSoil' });
    if (!ground) return m;
    const uni = { tSoil: { value: ground.alb } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSoil;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = (modelMatrix * vec4(transformed, 1.)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2DArray tSoil;
varying vec2 vSoil;
float soilHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float soilNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(soilHash(i), soilHash(i + vec2(1., 0.)), f.x), mix(soilHash(i + vec2(0., 1.)), soilHash(i + vec2(1., 1.)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `vec3 soilMud = texture(tSoil, vec3(vSoil / 2.2, 4.)).rgb, soilLeaf = texture(tSoil, vec3(vSoil / 2.6 + .37, 0.)).rgb;
float soilMix = smoothstep(.42, .68, soilNoise(vSoil * .9) * .65 + soilNoise(vSoil * 2.3) * .35);
diffuseColor.rgb *= mix(soilMud, soilLeaf, soilMix * .85) * 1.15;`);
    };
    m.customProgramCacheKey = () => 'm1-soil';
    m.uniforms = uni;
    return m;
  }

  function seatTerrainTree(it, surface) {
    // A mountainside cannot meet the old four samples taken 1.6 m out in
    // world axes: every tree was being skipped. Measure the actual root
    // collar instead; prefer the nearest rock bench with stable ground.
    const d = .9, nx = it.nx || 0, nz = it.nz || 0;
    let best = null;
    for (const out of [0, 1.4, 2.8, 4.4, 6.5]) for (const tang of [0, -1.7, 1.7, -3.4, 3.4, -5.1, 5.1]) {
      const x = it.x + nx * out + nz * tang, z = it.z + nz * out - nx * tang, y = surface(x, z);
      if (!Number.isFinite(y) || y < it.top - 7) continue;
      const ys = [surface(x + d, z), surface(x - d, z), surface(x, z + d), surface(x, z - d)];
      if (ys.some(v => !Number.isFinite(v))) continue;
      const grade = Math.max(...ys.map(v => Math.abs(v - y)));
      if (grade >= 1.3) continue;
      const score = Math.hypot(out, tang) + 2 * grade;
      if (!best || score < best.score) best = { x, z, y, grade, score };
    }
    if (!best) return null;
    return { ...it, x: best.x, z: best.z, y: best.y - .12 - best.grade * .32 - PIECES[it.piece].sink * it.s };
  }

  function build(T, lib, items, opts = {}) {
    const group = new T.Group(); group.name = 'ABZU_M1_Dressing';
    const owned = { geometries: new Set(), materials: new Set() };
    const surface = opts.surface || null, mobile = !!opts.mobile;
    const stats = { items: 0, warnings: lib.warnings || [], trimmed: lib.trimmed || {}, skipped: [], instanced: 0, plain: 0, visible: 0, triangles: 0 };
    const o = new T.Object3D();
    const matrixOf = it => { o.position.set(it.x, it.y, it.z); o.rotation.set(it.pitch || 0, it.yaw, 0, 'YXZ'); o.scale.set(it.mirror ? -it.s : it.s, it.s * (it.stretch || 1), it.s); o.updateMatrix(); return o.matrix.clone(); };
    // the terrain's items: on the surface, if it is there and level enough
    const placed = [];
    for (const it of items) {
      if (!lib.has(it.piece)) { stats.skipped.push(it.id + ': no piece'); continue; }
      if (it.ground) {
        if (!surface) { stats.skipped.push(it.id + ': no terrain'); continue; }
        const seat = seatTerrainTree(it, surface);
        if (!seat) { stats.skipped.push(it.id + ': slope'); continue; }
        placed.push(seat);
      } else placed.push(it);
    }
    stats.items = placed.length;
    // leaves: alpha to coverage (smooth cut-out edges under MSAA), shadows from the cut-out
    for (const levels of lib.values()) for (const level of levels) for (const p of level) {
      const m = p.material;
      // The scan albedo already contains deep self-shadow. Reuse it for a small diffuse fill,
      // so petal colours survive skylit recesses without introducing a second texture or glowing white.
      if (!owned.materials.has(m) && m.name === 'M1_Flowers' && m.map && m.emissive) {
        m.emissive.setRGB(1, .86, 1); m.emissiveMap = m.map; m.emissiveIntensity = .32;
        // Lift just the red/magenta petal signal in distant shadow, not leaves or soil.
        // vMapUv/diffuseColor already contain the packed albedo sample; no second lookup.
        m.onBeforeCompile = sh => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            vec3 petals = diffuseColor.rgb;
            float maskPetals = smoothstep(.022, .15, petals.r - max(petals.g * 1.38, petals.b * .86));
            totalEmissiveRadiance += maskPetals * clamp(petals.r * .7, 0., .23) * vec3(.72, .16, .50);`);
        };
        m.customProgramCacheKey = () => 'm1-petal-colour-lift';
        m.normalScale?.multiplyScalar(.68);
      }
      if (m.alphaTest > 0) { m.alphaToCoverage = true; m.side = T.DoubleSide; }
      owned.materials.add(m); owned.geometries.add(p.geometry);
    }
    // per piece: instanced levels (mirrored items as plain meshes, always their near level)
    const batches = [];
    const byPiece = new Map();
    for (const it of placed) { if (!byPiece.has(it.piece)) byPiece.set(it.piece, []); byPiece.get(it.piece).push(it); }
    for (const [piece, list] of byPiece) {
      const spec = PIECES[piece], [near, far] = lib.get(piece), plain = list.filter(it => it.mirror), inst = list.filter(it => !it.mirror);
      for (const it of plain) for (const p of near) {
        const m = new T.Mesh(p.geometry, p.material); m.matrixAutoUpdate = false; m.matrix.copy(matrixOf(it)); m.name = 'M1_' + it.id;
        m.castShadow = spec.shadow; m.receiveShadow = true; group.add(m); stats.plain++;
      }
      if (!inst.length) continue;
      const mats = inst.map(matrixOf), pos = inst.map(it => [it.x, it.y, it.z]);
      const flower = /^M1_Flower/.test(piece);
      const reach = inst.map(it => Math.max(1, it.cliff && mobile ? Math.min(1.83, it.s) : it.s));
      const nearReach = inst.map((it, i) => mobile && flower ? Math.min(it.cliff ? 1.10 : 1.23, reach[i]) : reach[i]);
      const levels = [near, far.length ? far : near].map((parts, lv) => parts.map(p => {
        const m = new T.InstancedMesh(p.geometry, p.material, inst.length);
        m.count = 0; m.name = 'M1_' + piece.slice(3) + (lv ? '_far' : ''); m.castShadow = spec.shadow && (lv === 0 || !mobile); m.receiveShadow = true;
        group.add(m); stats.instanced++;
        return m;
      }));
      const tris = levels.map(parts => parts.reduce((k, m) => k + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0));
      batches.push({ piece, spec, mats, pos, reach, nearReach, levels, tris, sig: '' });
    }
    // soil in the planters and tree beds: one mesh, each bed's surface in place (a tree bed's mound round its
    // trunk, a little uneven; the planters' flat); a round bed's soil a disc, the others a square
    const beds = (opts.sockets || []).filter(s => s.kind === 'planter' || s.kind === 'treebed');
    if (beds.length) {
      const pos = [], idx = [];
      for (const b of beds) {
        const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), R = b.inner + .02, base = pos.length / 3, N = b.round ? 14 : (b.kind === 'treebed' ? 10 : 2), M = b.round ? 44 : N;
        const put = (lx, lz) => {
          const rough = b.kind === 'treebed' ? .035 * (hash(b.x + lx * 3.1, b.z + lz * 2.7) - .5) * Math.min(1, moundAt(b, lx, lz) * 8) : 0;
          pos.push(b.x + c * lx + sn * lz, b.soil + moundAt(b, lx, lz) + rough, b.z - sn * lx + c * lz);
        };
        if (b.round) {
          put(0, 0);
          for (let i = 1; i <= N; i++) for (let j = 0; j < M; j++) { const r = R * i / N, a = j / M * Math.PI * 2; put(Math.cos(a) * r, Math.sin(a) * r); }
          for (let j = 0; j < M; j++) idx.push(base, base + 1 + (j + 1) % M, base + 1 + j);
          for (let i = 1; i < N; i++) for (let j = 0; j < M; j++) {
            const a = base + 1 + (i - 1) * M + j, b2 = base + 1 + (i - 1) * M + (j + 1) % M, d = a + M, e = b2 + M;
            idx.push(a, b2, e, a, e, d);
          }
        } else {
          for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) put(-R + 2 * R * j / N, -R + 2 * R * i / N);
          for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = base + i * (N + 1) + j; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();   // wound to face up
      g.computeBoundingSphere(); owned.geometries.add(g);
      const mat = soilMaterial(T, opts.ground || null); owned.materials.add(mat);
      const soil = new T.Mesh(g, mat); soil.name = 'M1_BedSoil'; soil.receiveShadow = true; group.add(soil);
    }
    // the braziers' flames and glows
    const time = opts.time || { value: 0 };
    const fires = placed.filter(it => it.flame);
    let flames = null, glows = null, embers = null;
    if (fires.length) {
      const card = (w, h, y0) => { const g = new T.PlaneGeometry(w, h); g.translate(0, h / 2 + y0, 0); owned.geometries.add(g); return g; };
      const mk = (frag, name) => { const m = new T.ShaderMaterial({ name, uniforms: { uTime: time }, vertexShader: FLAME_VERT, fragmentShader: frag, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }); owned.materials.add(m); return m; };
      flames = new T.InstancedMesh(card(FLAME.w, FLAME.h, FLAME.y), mk(FLAME_FRAG, 'M1_BrazierFlame'), fires.length);
      glows = new T.InstancedMesh(card(3.2, 3.2, FLAME.y - 1.1), mk(GLOW_FRAG, 'M1_BrazierGlow'), fires.length);
      embers = new T.InstancedMesh(card(1.6, 2.2, FLAME.y + .36), mk(EMBER_FRAG, 'M1_BrazierEmber'), fires.length);
      for (const m of [flames, glows, embers]) { m.renderOrder = 5; m.frustumCulled = false; m.count = 0; group.add(m); }
      flames.name = 'M1_BrazierFlames'; glows.name = 'M1_BrazierGlows'; embers.name = 'M1_BrazierEmbers';
    }
    const firePos = fires.map(it => [it.x, it.y, it.z]), fireMats = fires.map(it => { o.position.set(it.x, it.y, it.z); o.rotation.set(0, 0, 0); o.scale.setScalar(it.s); o.updateMatrix(); return o.matrix.clone(); });
    // Recycle a tiny non-shadow-casting pool across the closest visible bowls.
    // A light belongs to the M1 group and never affects another stage.
    const warmPool = fires.length ? Array.from({ length: mobile ? 1 : 2 }, () => {
      const light = new T.PointLight(0xffa064, 0, 6.4, 2);
      light.name = 'M1_BrazierContactLight'; group.add(light); return light;
    }) : [];
    let fireSig = '';
    function update(x, y, z) {
      let visible = 0, triangles = 0;
      for (const b of batches) {
        const near = [], far = [];
        b.pos.forEach((p, k) => { const d = Math.hypot(p[0] - x, p[1] - y, p[2] - z); if (d < b.spec.near * b.nearReach[k]) near.push(k); else if (d < b.spec.far * b.reach[k]) far.push(k); });
        const sig = near.join(',') + '|' + far.join(',');
        visible += near.length + far.length; triangles += near.length * b.tris[0] + far.length * b.tris[1];
        if (sig === b.sig) continue;
        b.sig = sig;
        [near, far].forEach((list, lv) => {
          for (const m of b.levels[lv]) {
            list.forEach((k, n) => m.setMatrixAt(n, b.mats[k])); m.count = list.length; m.instanceMatrix.needsUpdate = true; m.visible = list.length > 0;
            if (m.visible) m.computeBoundingSphere();      // the frustum test then covers the members drawn
          }
        });
      }
      if (flames) {
        const lit = [], close = [], nearest = [], nearDist = mobile ? 25 : 42;
        firePos.forEach((p, k) => {
          const d = Math.hypot(p[0] - x, p[1] - y, p[2] - z);
          if (d < 260) lit.push(k);
          if (d < nearDist) close.push(k);
          if (d < 21) nearest.push([k, d]);
        });
        nearest.sort((a, b) => a[1] - b[1]);
        warmPool.forEach((light, i) => {
          const near = nearest[i];
          if (!near) { light.intensity = 0; return; }
          const [k, d] = near, it = fires[k];
          light.position.set(it.x, it.y + (FLAME.y + .35) * it.s, it.z);
          light.intensity = (7.3 + 1.3 * Math.sin(time.value * 11.4 + k * 9.7)) * Math.min(1, (21 - d) / 7);
        });
        const sig = lit.join(',') + '|' + close.join(',');
        if (sig !== fireSig) {
          fireSig = sig;
          for (const [m, ids] of [[flames, lit], [glows, close], [embers, close]]) {
            ids.forEach((k, n) => m.setMatrixAt(n, fireMats[k]));
            m.count = ids.length; m.instanceMatrix.needsUpdate = true; m.visible = ids.length > 0;
          }
        }
      }
      stats.visible = visible; stats.triangles = triangles;
    }
    function dispose() {
      group.removeFromParent();
      for (const g of owned.geometries) g.dispose();
      for (const m of owned.materials) { for (const v of Object.values(m)) if (v && v.isTexture) v.dispose(); m.dispose(); }
    }
    return { group, update, dispose, stats, owned };
  }

  const api = { plan, load, build, moundAt, trimScan, seatTerrainTree, harbourRootVertex, PIECES, MOUND, FILES, DIR, FLAME };
  root.SinAbzuM1Dressing = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
