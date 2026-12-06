/* Irkalla_World — the kingdom beyond the Gate of Irkalla (phase 01 greybox, phase 02 compaction).
   ---------------------------------------------------------------------------------------------
   One Three.js unit = one metre. Local frame: X east (width), Y up, Z depth; the playable world is
   X ∈ [-1200, 600], Z ∈ [0, -2000] (1800 × 2000 m, 3.6 km²). The Hubur river surface is Y = 0.
   The local origin is tied to the threshold of the existing Gate of Irkalla (U1-03): the threshold
   is local (0, 40, 0) and the crossing direction of the gate is local -Z.

   Phase 02 (compaction) keeps every approved region as it was built and shortens the Hubur: the middle of the
   river (gorge C, the confluence basin D, both tributaries and the tributary pool) is gone, and the Kurnugi
   block (mooring E with its landing and its reach of the river, U4, the Seven Gates of U5, the U6 dais, U7
   Ganzir) stands beside basin B, moved as ONE rigid unit by a region root transform (KURNUGI: a turn about the
   vertical and a move, no scaling). Its data keeps the authored (phase 01) frame and is evaluated there, so its
   ground, roads, gates, palace and city are the very same; the islands of D and of the pool sail into basin B
   as units. The route A → E is ~860 m instead of ~2490 m; the river leaves the world through a narrow gorge.

   Everything here is deterministic (seeded noise, fixed plan): the layout never changes between runs.

   Layers
     plan      anchors, river centres / widths / depths, basins, islands, moorings, open shapes (walkable
               corridors, clearings, plains) and highland masses (natural barriers); the Kurnugi transform
     field     heightAt(x, z): terrain = open floor + highland relief, carved by the water network (the Kurnugi
               block's land read in its authored frame, blended into the kingdom's at its footprint's rim)
     grid      the field sampled every 4 m over the whole kingdom (collision, ground and every mesh LOD
               read this one grid, so ground, sector edges and normals always agree)
     solids    gates, judgment dais, seats, Ganzir palace, moorings, the sealed gate behind the
               threshold: oriented boxes for collision, platforms for walkable tops
     stream    200 × 200 m sectors, LOD0 4 m / LOD1 8 m / LOD2 20 m with skirts, a coarse horizon ring
               and one water surface; budgeted builds, predictive loading, distance + budget eviction
     boat      6.4 × 1.92 m boat for navigation between the moorings

   Owner of the chapter 'irkalla' and of its areas in the area registry (sin-areas.js).
   Classic script; reads window.THREE only inside mount(). */
(function (root) {
  'use strict';
  const Ganzir = root.SinGanzir || (typeof module === 'object' ? require('./irkalla-u7.js') : null);
  const SevenGates = root.SinIrkallaU5 || (typeof module === 'object' ? require('./irkalla-u5.js') : null);
  const Judgment = root.SinIrkallaU6 || (typeof module === 'object' ? require('./irkalla-u6.js') : null);

  // ============================================================================ plan
  const WORLD = Object.freeze({ name: 'Irkalla_World', minX: -1200, maxX: 600, minZ: -2000, maxZ: 0,
    width: 1800, depth: 2000, sector: 200, cell: 4, water: 0 });
  // The phase-01 frame the Kurnugi block was authored in (its land is evaluated there, with these bounds).
  const AUTHORED = Object.freeze({ minX: -1200, maxX: 1200, minZ: -2000, maxZ: 0 });

  // Region root transform of the Kurnugi block (authored x, z → kingdom): a turn by `yaw` about the authored E
  // guide point, which then stands at `at`. Rigid (lengths, heights, local coordinates kept); Three's convention
  // (a rotation about +Y): an authored heading h becomes h + yaw.
  const KURNUGI = (() => {
    const pivot = [624, -1376], at = [-612, -956], yaw = 108 * Math.PI / 180, c = Math.cos(yaw), s = Math.sin(yaw);
    const toKingdom = (x, z) => { const dx = x - pivot[0], dz = z - pivot[1]; return [at[0] + dx * c + dz * s, at[1] - dx * s + dz * c]; };
    const toAuthored = (x, z) => { const dx = x - at[0], dz = z - at[1]; return [pivot[0] + dx * c - dz * s, pivot[1] + dx * s + dz * c]; };
    return Object.freeze({ id: 'Kurnugi', pivot, at, yaw, toKingdom, toAuthored });
  })();
  const KURNUGI_ANCHORS = ['E', 'U4', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'U6', 'U7'];
  const moveAnchor = ([x, y, z]) => { const [X, Z] = KURNUGI.toKingdom(x, z); return Object.freeze([X, y, Z]); };
  // Main anchors (spec table), authored frame: x, y, z. (C, the gorge, and D, the confluence, were removed.)
  const AUTHORED_ANCHOR = Object.freeze({
    threshold: [0, 40, 0], U2: [-320, 45, -180], A: [-768, 0.5, -440], B: [-280, 0, -600],
    E: [624, 0.5, -1376], U4: [848, 18, -1100],
    G1: [600, 24, -940], G2: [400, 20, -800], G3: [440, 30, -580], G4: [620, 26, -500], G5: [800, 38, -620],
    G6: [960, 34, -500], G7: [860, 48, -340], U6: [860, 52, -208], U7: [1080, 58, -160]
  });
  // The anchors in the kingdom frame (the Kurnugi block's moved with it).
  const ANCHOR = Object.freeze(Object.fromEntries(Object.entries(AUTHORED_ANCHOR)
    .map(([k, v]) => [k, KURNUGI_ANCHORS.includes(k) ? moveAnchor(v) : v])));
  // The Hubur. Guide 0–3: mooring A's reach into basin B (as authored); guide 4–6: the Kurnugi block's own reach
  // (authored, moved with the block), entered through basin B's north shore; then the outlet: the authored
  // continuation past E (moved), narrowed into a gorge that leaves the world.
  const RIVER_GUIDE = [[-800, -480], [-710, -600], [-610, -720], [-470, -720],
    ...[[390, -1200], [530, -1260], [660, -1400]].map(([x, z]) => KURNUGI.toKingdom(x, z))];
  const RIVER_WEST = [[-1700, -360], [-1450, -372], [-1220, -398], [-1010, -432]];
  const RIVER_EAST = [[790, -1522], [960, -1636], [1170, -1748], [1420, -1872], [1700, -1990]].map(([x, z]) => KURNUGI.toKingdom(x, z));
  // Per control point: channel width (m), bed depth (m), bank width (m: small = cliff banks).
  //                  west extension …   guide 0 … 3 (A)  guide 4 … 6 (E)   outlet (E's own first 200 m, then the gorge)
  const RIVER_W =    [124, 122, 120, 118, 118, 112, 120, 128, 120, 128, 120, 120, 62, 56, 56, 56];
  const RIVER_D =    [9, 9, 9, 9, 9, 10, 10, 9, 11, 10, 10, 10, 15, 16, 16, 16];
  const RIVER_BANK = [40, 40, 40, 60, 90, 70, 30, 34, 26, 40, 70, 60, 9, 7, 7, 7];
  const TRIBS = [];                                       // the tributaries were removed (phase 02)
  // Basin B (the lake below the U2 lookout): centre, radii, rotation, depth, bank width.
  const BASINS = [
    { id: 'B', c: [-300, -646], r: [262, 150], rot: -0.06, d: 9, bank: 34 }
  ];
  // Three main islands, asymmetric, and two rock islets, all in basin B. ID and IT were authored in the confluence
  // D and the tributary pool (`from`: their authored centre): moved as units (their relief is read there).
  const ISLANDS = [
    { id: 'IB', c: [-240, -712], r: [50, 32], rot: -0.25, peak: 8 },
    { id: 'ID', c: [-150, -650], r: [44, 30], rot: 0.35, peak: 7, from: [18, -1452] },
    { id: 'IT', c: [-420, -640], r: [36, 26], rot: 0.1, peak: 5, from: [-575, -1518] },
    // two rock islets of basin B (no mooring): the scattered rocks of the reference plate
    { id: 'iB1', c: [-445, -566], r: [20, 13], rot: 0.5, peak: 6, islet: true },
    { id: 'iB2', c: [-118, -548], r: [17, 12], rot: -0.3, peak: 5, islet: true }
  ];
  const MOORING_MAIN = [30, 8], MOORING_SUB = [18, 5];
  const BOAT_SCALE = .8, OAR_SCALE = .90;
  const BOAT = Object.freeze({ length: 8 * BOAT_SCALE, beam: 2.4 * BOAT_SCALE, speed: 16, reverse: 2.5 });
  // Moorings: kind, guide point; the plan snaps each to the real water edge (side: which bank faces it).
  const MOORINGS = [
    { id: 'A', kind: 'main', near: [-768, -440], toward: [-700, -360] },
    { id: 'E', kind: 'main', near: KURNUGI.toKingdom(624, -1376), toward: KURNUGI.toKingdom(700, -1300) },
    { id: 'IB', kind: 'sub', island: 'IB', toward: [-280, -600] },
    // the moved islands keep their decks where they were on them (toward: the phase 01 offset from the centre)
    { id: 'ID', kind: 'sub', island: 'ID', toward: [-150 + 42, -650 + 148] },
    { id: 'IT', kind: 'sub', island: 'IT', toward: [-420 + 35, -640 + 98] }
  ];

  // Walkable open shapes. path: [x, z, floor y, half width] vertices; zone: centre, radii, rotation, floor,
  // relief amplitude; margin: the fall-off into the surrounding highland (narrow = rock walls).
  const AUTHORED_PATHS = [
    // U2 — Road of No Return: 25 m rock corridor behind the gate, the lookout ridge, the winding descent to A.
    { id: 'U2-corridor', m: 7, pts: [[0, 8, 40, 7], [0, -25, 40, 8.5], [-26, -48, 40.5, 9]] },
    { id: 'U2-ridge', m: 22, pts: [[-26, -48, 40.5, 9], [-70, -84, 41.5, 11], [-130, -122, 43, 12], [-205, -158, 44.5, 14], [-260, -172, 45, 16]] },
    { id: 'U2-descent', m: 24, pts: [[-370, -205, 45, 15], [-430, -238, 39, 10], [-476, -268, 33.4, 9], [-526, -302, 28.9, 10],
      [-604, -338, 20.8, 9], [-662, -372, 14.6, 8], [-714, -400, 8.6, 8.5], [-744, -416, 4.8, 10]] },
    { id: 'U2-spur', m: 26, pts: [[-526, -302, 28.9, 10], [-470, -350, 24.5, 9], [-410, -392, 19.5, 9], [-340, -430, 14, 10]] },
    // East bank: arrival mooring E → Kurnugi.
    { id: 'U4-road', m: 20, pts: [[688, -1312, 3, 10], [722, -1270, 6.5, 11], [760, -1216, 12.5, 12], [804, -1160, 16, 13], [848, -1100, 18, 14]] },
    // Bend around the original portal piers before joining the east terrace road.
    { id: 'U4-east', m: 20, pts: [[848, -1100, 18, 8], [862.6,-1115.6,18,8], [867.1,-1131.4,18.2,8],
      [930, -1236, 20, 8], [1010, -1150, 23.5, 8], [992, -1018, 22, 9], [906, -958, 20, 9]] },
    { id: 'U4-west', m: 20, pts: [[804, -1160, 16, 8], [700, -1150, 16.5, 8], [652, -1060, 20, 8], [680, -985, 22, 10]] },
    // U5 — the valley chain through the Seven Gates (half width at each gate = the gate's 18 m).
    { id: 'U5-a', m: 18, pts: [[848, -1100, 18, 13], [760, -1030, 20, 12], [680, -985, 22, 12], [636, -960, 23, 15], [600, -940, 24, 18]] },
    // Between gates: open terraces of different shape and level (the reference plate's open plateau), each
    // closed by escarpments; every gate stands in the narrowing of its terrace (half width 18 = the gate).
    { id: 'U5-b', m: 16, pts: [[600, -940, 24, 18], [572, -920, 23.4, 30], [505, -875, 22, 44], [445, -832, 21, 30], [400, -800, 20, 18]] },
    { id: 'U5-c', m: 14, pts: [[400, -800, 20, 18], [397, -765, 21, 22], [398, -735, 22.4, 26], [418, -682, 25, 22], [430, -625, 28, 24], [440, -580, 30, 18]] },
    { id: 'U5-d', m: 16, pts: [[440, -580, 30, 18], [478, -562, 29.2, 30], [530, -536, 28, 46], [584, -514, 27, 30], [620, -500, 26, 18]] },
    { id: 'U5-e', m: 14, pts: [[620, -500, 26, 18], [646, -522, 27.5, 16], [672, -545, 29, 20], [720, -528, 32, 22], [758, -583, 35, 20], [782, -605, 36.6, 16], [800, -620, 38, 18]] },
    { id: 'U5-f', m: 16, pts: [[800, -620, 38, 18], [836, -600, 37, 32], [880, -575, 36, 44], [926, -535, 35, 30], [960, -500, 34, 18]] },
    { id: 'U5-g', m: 13, pts: [[960, -500, 34, 18], [951, -472, 35.8, 14], [944, -452, 37, 13], [915, -410, 41, 12], [886, -372, 45, 13], [868, -352, 46.8, 15], [860, -340, 48, 18]] },
    // U6 → U7.
    { id: 'U6-ramp', m: 18, pts: [[860, -340, 48, 18], [860, -300, 50, 20], [860, -262, 52, 22]] },
    { id: 'U7-road', m: 20, pts: [[900, -202, 52, 16], [945, -190, 54.3, 17], [978, -173, 57, 19], [997, -161, 57.9, 20], [1009, -160, 58, 22]] }
  ];
  const AUTHORED_ZONES = [
    { id: 'U2-lookout', c: [-322, -184], r: [70, 50], rot: -0.35, y: 45, amp: 1.2, m: 30 },
    { id: 'U2-clearing', c: [-542, -314], r: [42, 30], rot: -0.4, y: 27.5, amp: 0.8, m: 26 },
    { id: 'A-landing', c: [-746, -410], r: [46, 32], rot: -0.6, y: 4, amp: 0.6, m: 26 },
    { id: 'West-plain', c: [-600, -500], r: [190, 70], rot: -0.32, y: 7, amp: 5, m: 30 },
    { id: 'B-shore', c: [-170, -476], r: [110, 40], rot: 0.05, y: 6, amp: 3, m: 28 },
    { id: 'E-landing', c: [692, -1310], r: [40, 30], rot: 0.7, y: 3, amp: 0.4, m: 26 },
    { id: 'U4-plain', c: [848, -1100], r: [220, 200], rot: 0.12, y: 18, amp: 4.2, m: 30 },
    { id: 'U4-arena', c: [848, -1100], r: [120, 90], rot: 0.12, y: 18, amp: 0, m: 30, flat: true },
    { id: 'G1-court', c: [500, -872], r: [74, 46], rot: 0.62, y: 22, amp: 0.8, m: 16 },
    { id: 'G3-court', c: [528, -534], r: [78, 52], rot: -0.4, y: 28, amp: 0.8, m: 16 },
    { id: 'G5-court', c: [878, -574], r: [56, 50], rot: 0.3, y: 36, amp: 0.6, m: 16 },
    { id: 'U6-court', c: [860, -208], r: [50, 50], rot: 0, y: 52, amp: 0, m: 24, flat: true },
    { id: 'U7-forecourt', c: [1004, -160], r: [24, 62], rot: 0, y: 58, amp: 0, m: 16, flat: true },
    { id: 'U7-base', c: [1082, -160], r: [64, 116], rot: 0, y: 58, amp: 0, m: 14, flat: true, rect: true }
  ];
  // The Kurnugi block's open shapes; the kingdom's copies (PATHS, ZONES) are moved with the block. An ellipse's
  // rotation turns the other way round (its axis is (cos rot, sin rot)).
  const KURNUGI_SHAPE = id => /^(E-landing|U4-|U5-|U6-|U7-|G\d-court)/.test(id);
  const PATHS = AUTHORED_PATHS.map(p => !KURNUGI_SHAPE(p.id) ? p
    : Object.freeze({ ...p, pts: p.pts.map(([x, z, y, w]) => [...KURNUGI.toKingdom(x, z), y, w]) }));
  const ZONES = AUTHORED_ZONES.map(z => !KURNUGI_SHAPE(z.id) ? z
    : Object.freeze({ ...z, c: KURNUGI.toKingdom(...z.c), rot: z.rot - KURNUGI.yaw }));
  // Highland masses: natural barriers and the map's raised land (centre, radii, rotation, relief metres).
  const MASSES = [
    { c: [-650, -1880], r: [620, 150], rot: 0.04, a: 140 },    // northern range above the tributary
    { c: [-715, -1195], r: [130, 140], rot: 0.3, a: 105 },      // left-middle highland
    { c: [-1080, -1020], r: [140, 330], rot: 0, a: 120 },       // west edge
    { c: [-385, -367], r: [112, 86], rot: 0.5, a: 24 },        // the mesa below the U2 lookout
    { c: [-930, -110], r: [300, 125], rot: 0, a: 95 },         // south-west corner
    { c: [130, -360], r: [92, 400], rot: 0.04, a: 110, hard: true },  // ridge U1 | gates (to the river cliffs)
    { c: [-190, -960], r: [110, 210], rot: 0.2, a: 78 },       // gorge C, west cliffs
    { c: [150, -1080], r: [100, 150], rot: -0.2, a: 84 },      // gorge C, east cliffs
    { c: [330, -1030], r: [130, 110], rot: 0, a: 72 },         // between C and the gates
    { c: [420, -1730], r: [110, 80], rot: 0.3, a: 82 },        // north highland
    { c: [1135, -1105], r: [95, 150], rot: 0, a: 90 },         // east edge by Kurnugi
    { c: [700, -470], r: [520, 470], rot: 0, a: 80, hard: true }, // the gates massif: everything off the valley
    { c: [430, -1150], r: [210, 100], rot: 0, a: 58 },         // south bank between D and E
    { c: [480, -1720], r: [440, 260], rot: 0, a: 96 },         // north of the river, east
    { c: [-940, -720], r: [260, 120], rot: 0.2, a: 48 },       // north bank of the A reach
    { c: [-260, -820], r: [180, 80], rot: 0, a: 40 }           // north bank of basin B
  ];
  // Seven Gates: geometry (spec) and per-gate variation of the side walls (lengths, heights, bends).
  const GATE = Object.freeze({ width: 36, height: 26, depth: 10, openW: 14, openH: 19 });
  const GATE_WALLS = [
    { len: [46, 30], h: [22, 19], bend: [0.25, -0.1] }, { len: [28, 44], h: [18, 24], bend: [-0.3, 0.2] },
    { len: [36, 36], h: [21, 21], bend: [0.05, 0.05] }, { len: [52, 24], h: [24, 18], bend: [0.4, -0.35] },
    { len: [26, 40], h: [20, 23], bend: [-0.15, 0.3] }, { len: [40, 34], h: [19, 22], bend: [0.2, 0.18] },
    { len: [44, 44], h: [24, 24], bend: [-0.22, -0.22] }
  ];
  const DAIS = Object.freeze({ court: 100, diameter: 30, height: 2, seats: 7 });
  const PALACE = Object.freeze({ width: 60.05, depth: 58.97, height: 67.50, entranceOffset: -50 });

  // ============================================================================ math, noise
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) {
    let h = (i * 374761393 + j * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, z, oct = 4) {
    let s = 0, amp = 0.5, f = 1, n = 0;
    for (let k = 0; k < oct; k++) { s += amp * vnoise(x * f + k * 17.3, z * f - k * 9.1); n += amp; amp *= 0.5; f *= 2.03; }
    return s / n;
  }
  function ridged(x, z) {
    let s = 0, amp = 0.55, f = 1, n = 0;
    for (let k = 0; k < 4; k++) { const r = 1 - Math.abs(2 * vnoise(x * f + 31.7 * k, z * f + 7.7 * k) - 1); s += amp * r * r; n += amp; amp *= 0.5; f *= 2.1; }
    return s / n;
  }

  // ============================================================================ curves (centripetal Catmull-Rom)
  function catmull(points, step) {
    const P = points, out = [];
    const tj = (ti, a, b) => ti + Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]), 0.5) || ti + 1e-4;
    for (let k = 0; k < P.length - 1; k++) {
      const p1 = P[k], p2 = P[k + 1];
      // end tangents: reflect the neighbour so the first and last spans stay well defined
      const p0 = k > 0 ? P[k - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1]];
      const p3 = k + 2 < P.length ? P[k + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1]];
      const t0 = 0, t1 = tj(t0, p0, p1), t2 = tj(t1, p1, p2), t3 = tj(t2, p2, p3);
      const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      for (let s = 0; s < n; s++) {
        const t = t1 + (t2 - t1) * s / n, q = [0, 0];
        for (let c = 0; c < 2; c++) {
          const A1 = (t1 - t) / (t1 - t0) * p0[c] + (t - t0) / (t1 - t0) * p1[c];
          const A2 = (t2 - t) / (t2 - t1) * p1[c] + (t - t1) / (t2 - t1) * p2[c];
          const A3 = (t3 - t) / (t3 - t2) * p2[c] + (t - t2) / (t3 - t2) * p3[c];
          const B1 = (t2 - t) / (t2 - t0) * A1 + (t - t0) / (t2 - t0) * A2;
          const B2 = (t3 - t) / (t3 - t1) * A2 + (t - t1) / (t3 - t1) * A3;
          q[c] = (t2 - t) / (t2 - t1) * B1 + (t - t1) / (t2 - t1) * B2;
        }
        out.push([q[0], q[1], k + s / n]);              // x, z, control parameter
      }
    }
    const last = P[P.length - 1];
    out.push([last[0], last[1], P.length - 1]);
    return out;
  }
  // A sampled water course: x, z, half width, depth, bank, arclength.
  function course(points, attr, step = 4) {
    const raw = catmull(points, step), samples = [];
    let s = 0;
    for (let i = 0; i < raw.length; i++) {
      if (i) s += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
      const u = raw[i][2], k = Math.floor(u), f = u - k;
      const at = arr => typeof arr === 'number' ? arr : lerp(arr[k], arr[Math.min(arr.length - 1, k + 1)], sstep(0, 1, f));
      samples.push({ x: raw[i][0], z: raw[i][1], hw: at(attr.w) / 2, d: at(attr.d), bank: at(attr.bank), s, u });
    }
    return samples;
  }
  const MAIN_POINTS = [...RIVER_WEST, ...RIVER_GUIDE, ...RIVER_EAST];
  const GUIDE0 = RIVER_WEST.length;                       // control index of the first guide centre
  const MAIN = course(MAIN_POINTS, { w: RIVER_W, d: RIVER_D, bank: RIVER_BANK });
  const TRIB_COURSES = TRIBS.map(t => course(t.pts, { w: t.w, d: t.d, bank: t.bank }));
  // The navigation route: the main course from the first to the last guide centre.
  const ROUTE = MAIN.filter(p => p.u >= GUIDE0 - 1e-6 && p.u <= GUIDE0 + RIVER_GUIDE.length - 1 + 1e-6);
  const routeLength = ROUTE[ROUTE.length - 1].s - ROUTE[0].s;

  // Segment index for distance queries (64 m cells, segments registered within their influence radius).
  const SEG = [], CELL = 64, REACH = 190, segIndex = new Map();
  for (const c of [MAIN, ...TRIB_COURSES]) for (let i = 0; i < c.length - 1; i++) SEG.push([c[i], c[i + 1]]);
  SEG.forEach((seg, id) => {
    const [a, b] = seg;
    const x0 = Math.floor((Math.min(a.x, b.x) - REACH) / CELL), x1 = Math.floor((Math.max(a.x, b.x) + REACH) / CELL);
    const z0 = Math.floor((Math.min(a.z, b.z) - REACH) / CELL), z1 = Math.floor((Math.max(a.z, b.z) + REACH) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const key = i * 4096 + j;
      if (!segIndex.has(key)) segIndex.set(key, []);
      segIndex.get(key).push(id);
    }
  });
  // Nearest point of the water network: signed distance to its edge (negative inside) and the channel there.
  const near = { sd: 0, hw: 0, d: 0, bank: 0, x: 0, z: 0, t: 0, seg: -1 };
  function riverAt(x, z) {
    const list = segIndex.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    near.sd = Infinity; near.seg = -1;
    if (!list) return near;
    for (const id of list) {
      const [a, b] = SEG[id];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / l2, 0, 1);
      const px = a.x + dx * t, pz = a.z + dz * t;
      const hw = lerp(a.hw, b.hw, t), sd = Math.hypot(x - px, z - pz) - hw;
      if (sd < near.sd) { near.sd = sd; near.hw = hw; near.d = lerp(a.d, b.d, t); near.bank = lerp(a.bank, b.bank, t); near.x = px; near.z = pz; near.t = t; near.seg = id; }
    }
    return near;
  }
  function ellipse(e, x, z) {
    const dx = x - e.c[0], dz = z - e.c[1], c = Math.cos(e.rot || 0), s = Math.sin(e.rot || 0);
    const u = (dx * c + dz * s) / e.r[0], v = (-dx * s + dz * c) / e.r[1];
    return Math.hypot(u, v);
  }

  // ============================================================================ field
  // Open shapes: openness 1 inside the walkable core, 0 in the highland; floor height where open.
  function shapesOf(paths, zones) {
    return [
      ...paths.map(p => {
        const xs = p.pts.map(q => q[0]), zs = p.pts.map(q => q[1]), pad = Math.max(...p.pts.map(q => q[3])) + p.m;
        return { kind: 'path', ...p, box: [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...zs) - pad, Math.max(...zs) + pad] };
      }),
      ...zones.map(z => {
        const pad = Math.max(z.r[0], z.r[1]) + z.m;
        return { kind: 'zone', ...z, box: [z.c[0] - pad, z.c[0] + pad, z.c[1] - pad, z.c[1] + pad] };
      })
    ];
  }
  // the kingdom's own shapes (the Kurnugi block's are read in its authored frame, as authored)
  const SHAPES = shapesOf(PATHS.filter(p => !KURNUGI_SHAPE(p.id)), ZONES.filter(z => !KURNUGI_SHAPE(z.id)));
  const AUTHORED_SHAPES = shapesOf(AUTHORED_PATHS, AUTHORED_ZONES);
  const shapeOut = { o: 0, y: 0, amp: 0, flat: false };
  function shapeAt(sh, x, z) {
    if (x < sh.box[0] || x > sh.box[1] || z < sh.box[2] || z > sh.box[3]) return null;
    if (sh.kind === 'path') {
      let best = Infinity, by = 0, bw = 0;
      for (let i = 0; i < sh.pts.length - 1; i++) {
        const a = sh.pts[i], b = sh.pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1);
        const w = lerp(a[3], b[3], t), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - w;
        if (d < best) { best = d; by = lerp(a[2], b[2], t); bw = w; }
      }
      // ragged rock edge: the wall line wanders by a few metres
      const edge = best - 3.2 * (fbm(x / 23, z / 23, 2) - 0.5);
      shapeOut.o = 1 - sstep(0, sh.m, edge);
      shapeOut.y = by; shapeOut.amp = 0.35; shapeOut.flat = false;
      return shapeOut.o > 0 ? shapeOut : null;
    }
    let r;
    if (sh.rect) {
      const dx = x - sh.c[0], dz = z - sh.c[1], c = Math.cos(sh.rot || 0), s = Math.sin(sh.rot || 0);
      r = Math.max(Math.abs(dx * c + dz * s) / sh.r[0], Math.abs(-dx * s + dz * c) / sh.r[1]);
    }
    else r = ellipse(sh, x, z) * (1 + (sh.flat ? 0 : 0.09 * (fbm(x / 60, z / 60, 2) - 0.5)));
    const rmin = Math.min(sh.r[0], sh.r[1]);
    shapeOut.o = 1 - sstep(1, 1 + sh.m / rmin, r);
    shapeOut.y = sh.y; shapeOut.amp = sh.amp; shapeOut.flat = !!sh.flat;
    return shapeOut.o > 0 ? shapeOut : null;
  }
  function massAt(x, z, B) {
    // border ranges: everything beyond the playable rectangle rises (the river canyons cut through)
    const out = Math.max(B.minX + 60 - x, x - B.maxX + 60, B.minZ + 60 - z, z - B.maxZ + 40);
    let a = 68 + 90 * sstep(-40, 160, out);            // nothing outside the open shapes is flat: rugged highland (30–85 m)
    for (const m of MASSES) {
      const r = ellipse(m, x, z);
      if (r < 1.35) { const v = m.a * (1 - sstep(0.82, 1.35, r)); if (v > a) a = v; }
    }
    return a;
  }
  // Land without water: open floor, highland relief where not open (landOpen: the openness found there).
  let landOpen = 0;
  // how open (walkable design) the ground is at (x, z): 1 on roads and clearings, 0 in the highland
  function opennessAt(x, z) { landAt(x, z); return landOpen; }
  // the land of a set of open shapes within bounds B
  function landField(shapes, B) {
    return function (x, z) {
      // zones (clearings, plains, courts) blend among themselves; a road owns its own corridor
      let open = 0, wsum = 0, ysum = 0, amp = 0, flat = 0, pOpen = 0, pw = 0, py = 0;
      for (const sh of shapes) {
        const s = shapeAt(sh, x, z);
        if (!s) continue;
        const w = s.o * s.o * s.o * s.o + 1e-6;
        if (sh.kind === 'path') { const wp = Math.pow(s.o, 12) + 1e-9; pw += wp; py += wp * s.y; if (s.o > pOpen) pOpen = s.o; }
        else { wsum += w; ysum += w * s.y; amp += w * s.amp; if (s.flat) flat = Math.max(flat, s.o); }
        if (s.o > open) open = s.o;
      }
      // ground level away from every shape: rolling lowland
      const base = 7 + 6 * (fbm(x / 240, z / 240, 3) - 0.5);
      let floor = wsum > 0 ? lerp(base, ysum / wsum, Math.min(1, wsum * 30)) : base;
      const relief = (wsum > 0 ? amp / wsum : 2.5) * (1 - flat);
      floor += relief * 2 * (fbm(x / 140 + 3.3, z / 140 - 1.7, 3) - 0.5);
      if (pw > 0) floor = lerp(floor, py / pw + 0.2 * 2 * (fbm(x / 31, z / 31, 2) - 0.5), sstep(0.15, 0.95, pOpen));
      const mass = massAt(x, z, B);
      // sharp crests and gullies (two ridged scales), plus a little break-up of the surfaces
      const m = mass * (0.46 + 0.5 * ridged(x / 190, z / 190) + 0.2 * fbm(x / 80 + 5.1, z / 80 - 2.3, 3))
        + 5 * (fbm(x / 46, z / 46, 2) - 0.5) * (mass > 30 ? 1 : 0.3);
      const highland = Math.pow(1 - open, 1.25);
      landOpen = open;
      return Math.max(1.2, floor + highland * Math.max(0, m));
    };
  }
  const landKingdom = landField(SHAPES, WORLD), landAuthored = landField(AUTHORED_SHAPES, AUTHORED);
  // The Kurnugi block's footprint in its authored frame: its open shapes and its reach of the river (the authored
  // guide 13 → the first outlet point, with its banks), as a distance (m) on an 8 m lattice. The block's own land
  // within FOOT.inner, the kingdom's beyond FOOT.outer, blended between (in the highland round the block).
  const FOOT = (() => {
    const C = 8, x0 = 240, x1 = 1480, z0 = 200, z1 = -2160, nx = (x1 - x0) / C + 1, nz = (z0 - z1) / C + 1;
    const d = new Float32Array(nx * nz).fill(1e6), shapes = AUTHORED_SHAPES.filter(sh => KURNUGI_SHAPE(sh.id));
    const reach = [[530, -1260], [660, -1400], [790, -1522]];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * C, z = z0 - j * C;
      let seed = shapes.some(sh => shapeAt(sh, x, z));
      for (let k = 0; !seed && k < reach.length - 1; k++) {
        const a = reach[k], b = reach[k + 1], dx = b[0] - a[0], dz = b[1] - a[1];
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
        seed = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) < 60 + 30;
      }
      if (seed) d[j * nx + i] = 0;
    }
    const a1 = C, a2 = C * Math.SQRT2;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const k = j * nx + i; let v = d[k];
        if (i > 0) v = Math.min(v, d[k - 1] + a1);
        if (j > 0) { v = Math.min(v, d[k - nx] + a1); if (i > 0) v = Math.min(v, d[k - nx - 1] + a2); if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + a2); }
        d[k] = v;
      }
      for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
        const k = j * nx + i; let v = d[k];
        if (i < nx - 1) v = Math.min(v, d[k + 1] + a1);
        if (j < nz - 1) { v = Math.min(v, d[k + nx] + a1); if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + a2); if (i > 0) v = Math.min(v, d[k + nx - 1] + a2); }
        d[k] = v;
      }
    }
    // distance (m) from the block at an authored point (bilinear); far outside the lattice: none
    const at = (x, z) => {
      const gx = (x - x0) / C, gz = (z0 - z) / C;
      if (gx < 0 || gz < 0 || gx >= nx - 1 || gz >= nz - 1) return 1e6;
      const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * nx + i;
      return (d[o] * (1 - fx) + d[o + 1] * fx) * (1 - fz) + (d[o + nx] * (1 - fx) + d[o + nx + 1] * fx) * fz;
    };
    return { at, inner: 100, outer: 220 };
  })();
  // how much of the Kurnugi block's own land a kingdom point takes (1 inside its footprint, 0 away from it)
  function kurnugiWeight(x, z) { const [ax, az] = KURNUGI.toAuthored(x, z); return 1 - sstep(FOOT.inner, FOOT.outer, FOOT.at(ax, az)); }
  // The source's wings stand higher than its lowest stair. Grade only the
  // soil at the U7 footprint so the side walls have a footing and the sill
  // stays aligned with the unmodified U6 trail.
  function ganzirFooting(x,z) {
    const [ax,,az] = AUTHORED_ANCHOR.U7;
    const v = x - ax - PALACE.entranceOffset, u = Math.abs(z-az);
    if (v < -14 || v > 36 || u > 36) return 0;
    const front = lerp(2,-8,sstep(5,14,u));
    return 6.45 * sstep(front-5,front+3,v) * (1-sstep(28,36,v)) * (1-sstep(28,36,u));
  }
  function landAt(x, z) {
    const [ax, az] = KURNUGI.toAuthored(x, z), w = 1 - sstep(FOOT.inner, FOOT.outer, FOOT.at(ax, az));
    if (w <= 0) return landKingdom(x, z);
    if (w >= 1) return landAuthored(ax, az) + ganzirFooting(ax,az);
    const a = landAuthored(ax, az), open = landOpen, k = landKingdom(x, z);
    landOpen += (open - landOpen) * w;
    return k + (a - k) * w;
  }
  // Water bodies: river network, basins. Returns { sd (edge distance), bed, bank }.
  const water = { sd: 0, bed: 0, bank: 0 };
  function waterAt(x, z) {
    const r = riverAt(x, z);
    water.sd = r.sd; water.bank = r.bank;
    water.bed = r.sd < 0 ? -r.d * Math.pow(sstep(0, Math.max(8, r.hw * 0.42), -r.sd), 0.8) : 0;
    for (const b of BASINS) {
      const q = ellipse(b, x, z), rmin = Math.min(b.r[0], b.r[1]);
      const sd = (q - 1) * rmin * (1 + 0.05 * (fbm(x / 70, z / 70, 2) - 0.5));
      if (sd < water.sd) { water.sd = sd; water.bank = b.bank; }
      if (sd < 0) water.bed = Math.min(water.bed, -b.d * Math.pow(sstep(0, rmin * 0.38, -sd), 0.8));
    }
    return water;
  }
  function islandAt(x, z) {
    let y = -Infinity;
    for (const i of ISLANDS) {
      // a moved island keeps its own relief: its noise is read at its authored place
      const nx = i.from ? x - i.c[0] + i.from[0] : x, nz = i.from ? z - i.c[1] + i.from[1] : z;
      const q = ellipse(i, x, z) * (1 + 0.12 * (fbm(nx / 18, nz / 18, 2) - 0.5));
      // a low rocky mound with a walkable rim, then a shelf falling under the water
      if (q < 1.8) y = Math.max(y, i.peak * sstep(1.06, 0.3, q) - 4.5 * clamp((q - 0.97) / 0.45, 0, 1));
    }
    return y;
  }
  // The terrain height at (x, z) in local metres.
  function heightAt(x, z) {
    const land = landAt(x, z), open = landOpen;
    const w = waterAt(x, z);
    let y;
    if (w.sd < 0) y = w.bed;
    else {
      // highland shores: the relief is scaled down to the water (cliffs where the bank is narrow);
      // walkable shores (landings, roads): the ground meets the water on a 10 m per bank-width beach
      const s = clamp(w.sd / w.bank, 0, 1);
      y = lerp(land * s, Math.min(land, w.sd * 10 / w.bank), sstep(0.3, 0.8, open));
    }
    const isl = islandAt(x, z);
    return isl > y ? isl : y;
  }

  // ============================================================================ grid (4 m, whole kingdom)
  const NX = WORLD.width / WORLD.cell + 1, NZ = WORLD.depth / WORLD.cell + 1;
  function createGrid() { return { nx: NX, nz: NZ, cell: WORLD.cell, h: new Float32Array(NX * NZ), rows: 0 }; }
  // Fill rows [j0, j1). The caller slices the work (async, while the transition is black).
  function fillRows(grid, j0, j1) {
    for (let j = j0; j < j1; j++) {
      const z = -j * WORLD.cell;
      for (let i = 0; i < NX; i++) grid.h[j * NX + i] = heightAt(WORLD.minX + i * WORLD.cell, z);
    }
    grid.rows = Math.max(grid.rows, j1);
  }
  // Same triangulation as the meshes: diagonal (x1, z0)–(x0, z1) of each 4 m cell.
  function sampleGrid(grid, x, z) {
    const gx = (x - WORLD.minX) / WORLD.cell, gz = -z / WORLD.cell;
    if (gx < 0 || gz < 0 || gx > NX - 1 || gz > NZ - 1) return heightAt(x, z);
    const i = Math.min(NX - 2, Math.floor(gx)), j = Math.min(NZ - 2, Math.floor(gz)), fx = gx - i, fz = gz - j;
    const H = grid.h, a = H[j * NX + i], b = H[j * NX + i + 1], c = H[(j + 1) * NX + i], d = H[(j + 1) * NX + i + 1];
    return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }
  function slopeGrid(grid, x, z) {
    const e = 1.0;
    const hx = sampleGrid(grid, x + e, z) - sampleGrid(grid, x - e, z);
    const hz = sampleGrid(grid, x, z + e) - sampleGrid(grid, x, z - e);
    return Math.hypot(hx, hz) / (2 * e);
  }

  // ============================================================================ structures (data)
  // Oriented boxes: centre x/z, half extents, yaw (rotation of the box's local +X toward world, like Three),
  // y range. Platforms: walkable tops (flat or ramped) over an oriented box or a circle.
  function obb(cx, cz, hx, hz, yaw, y0, y1, tag) { return { cx, cz, hx, hz, yaw, c: Math.cos(yaw), s: Math.sin(yaw), y0, y1, tag }; }
  function toBox(b, x, z) {                     // world → box local (u along the box's x, v along its z)
    const dx = x - b.cx, dz = z - b.cz;
    return [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
  }
  // rotate a local offset (u, v) by yaw into world
  const rot = (yaw, u, v) => [u * Math.cos(yaw) + v * Math.sin(yaw), -u * Math.sin(yaw) + v * Math.cos(yaw)];
  function pathDirection(pts, at) {
    const p = pts.findIndex(q => Math.hypot(q[0] - at[0], q[1] - at[2]) < 0.5);
    const a = pts[Math.max(0, p - 1)], b = pts[Math.min(pts.length - 1, p + 1)];
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  }
  function routeOf(points) { return points.flatMap((id, k) => AUTHORED_PATHS.find(p => p.id === id).pts.slice(k ? 1 : 0)); }
  const GATE_ROUTE = routeOf(['U4-road', 'U5-a', 'U5-b', 'U5-c', 'U5-d', 'U5-e', 'U5-f', 'U5-g', 'U6-ramp']);

  // an authored box of the Kurnugi block in the kingdom
  function moveBox(b) { const [cx, cz] = KURNUGI.toKingdom(b.cx, b.cz); return obb(cx, cz, b.hx, b.hz, b.yaw + KURNUGI.yaw, b.y0, b.y1, b.tag); }
  function buildPlan() {
    const solids = [], platforms = [], visuals = [], landmarks = {};
    // ---- the sealed gate behind the threshold (closed, U1 side): wall, frame, two leaves
    visuals.push({ kind: 'backGate', x: 0, z: 2.5, y: 40 });
    solids.push(obb(0, 3.2, 16, 1.6, 0, 40, 72, 'back-gate'));
    // ---- the Kurnugi block: built in its authored frame (as in phase 01), then moved as one unit
    const block = { solids: [], platforms: [] };
    // ---- Seven Gates
    const gates = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'].map((id, k) => {
      const [x, y, z] = AUTHORED_ANCHOR[id];
      const yaw = pathDirection(GATE_ROUTE, [x, y, z]);         // passage axis (gate local +Z along the route)
      const W = GATE.width / 2, D = SevenGates ? 3.9 : GATE.depth / 2;
      const opening = SevenGates ? SevenGates.dimensions(k+1).opening-.20 : GATE.openW/2;
      const side = (W-opening)/2, off = opening+side;
      for (const sgn of [-1, 1]) {
        const [ox, oz] = rot(yaw, sgn * off, 0);
        block.solids.push(obb(x + ox, z + oz, side, D, yaw, y - 2, y + GATE.height, id + '-pylon'));
      }
      const wall = GATE_WALLS[k], walls = [];
      for (const [i, sgn] of [[0, -1], [1, 1]]) {
        // side wall: from the pylon's outer face outward, bent toward the slope, 3 m thick
        const len = wall.len[i], a = yaw + sgn * wall.bend[i], [ox, oz] = rot(yaw, sgn * W, 0), [dx, dz] = rot(a, sgn * len / 2, 0);
        const b = obb(x + ox + dx, z + oz + dz, len / 2, 1.5, a, y - 6, y + wall.h[i], id + '-wall');
        block.solids.push(b); walls.push(b);
      }
      return { id, x, y, z, yaw, walls, index: k + 1 };
    });
    landmarks.gates = gates;
    // ---- U6 Judgment Dais: court Ø100 at y 52, dais Ø30 × 2 m, two ramps, seven seats on the far arc
    {
      const [x, y, z] = AUTHORED_ANCHOR.U6, r = DAIS.diameter / 2, top = y + DAIS.height, G7 = AUTHORED_ANCHOR.G7, U7 = AUTHORED_ANCHOR.U7;
      const entry = Math.atan2(G7[0] - x, G7[2] - z), exit = Math.atan2(U7[0] - x, U7[2] - z);
      const ramps = [entry, exit].map(a => {
        const len = 17, [ox, oz] = [Math.sin(a) * (r + len / 2 - 0.5), Math.cos(a) * (r + len / 2 - 0.5)];
        // box local +X across, +Z along a (outward); top falls from the dais to the court
        return { kind: 'ramp', b: obb(x + ox, z + oz, 4.5, len / 2, a + Math.PI / 2 - Math.PI / 2, y, top), from: top, to: y, a };
      });
      block.platforms.push({ kind: 'disc', x, z, r, top });
      for (const p of ramps) block.platforms.push(p);
      // seats: opposite both entrances, a half circle facing the dais
      const far = Math.atan2(-(Math.sin(entry) + Math.sin(exit)), -(Math.cos(entry) + Math.cos(exit)));
      let seats = [], props = [], way = null, apron = null;
      if (Judgment) {
        // U6: the throne (middle seat) and six chairs on the dais's back curve, its ruins, one box per piece
        const u6 = Judgment.layout({ x, y, z, r, top, entry, exit, road: AUTHORED_PATHS.find(p => p.id === 'U7-road').pts,
          palace: { x: U7[0], y: U7[1], z: U7[2], sill: U7[0] + PALACE.entranceOffset }, heightAt: (ax, az) => heightAt(...KURNUGI.toKingdom(ax, az)) });
        const boxes = u6.solids.map(b => obb(b.cx, b.cz, b.hx, b.hz, b.yaw, b.y0, b.y1, b.tag));
        block.solids.push(...boxes);
        seats = u6.seats.map(s => boxes[u6.solids.indexOf(s)]);
        props = u6.props; way = u6.way; apron = u6.apron;
      } else for (let k = 0; k < DAIS.seats; k++) {
        const a = far + (k - 3) * 0.44, sx = x + Math.sin(a) * 40, sz = z + Math.cos(a) * 40;
        const b = obb(sx, sz, 4, 5, a, y, y + 13, 'seat');
        block.solids.push(b); seats.push(b);
      }
      landmarks.dais = { x, y, z, r, top, ramps, seats, props, way, apron };   // way, apron: authored frame
    }
    // Original sill and route heading, raised by the authored stair's climb.
    {
      const [x, y, z] = AUTHORED_ANCHOR.U7;
      landmarks.palace = { x, y, z, entrance: [x + PALACE.entranceOffset, y + (Ganzir?.RAISE ?? 0), z] };
    }
    // the block in the kingdom: every box turned and moved with it, the landmarks' places and headings too
    const moved = new Map();
    const mv = b => { if (!moved.has(b)) moved.set(b, moveBox(b)); return moved.get(b); };
    for (const b of block.solids) solids.push(mv(b));
    const at = (x, z) => KURNUGI.toKingdom(x, z), yaw = KURNUGI.yaw;
    for (const p of block.platforms) {
      if (p.kind === 'disc') { const [x, z] = at(p.x, p.z); platforms.push({ ...p, x, z }); }
      else platforms.push({ ...p, b: mv(p.b), a: p.a + yaw });
    }
    landmarks.gates = gates.map(g => { const [x, z] = at(g.x, g.z); return { ...g, x, z, yaw: g.yaw + yaw, walls: g.walls.map(mv) }; });
    {
      const d = landmarks.dais, [x, z] = at(d.x, d.z);
      landmarks.dais = { ...d, x, z, ramps: d.ramps.map(r => ({ ...r, b: mv(r.b), a: r.a + yaw })), seats: d.seats.map(mv),
        props: d.props.map(p => { const [px, pz] = at(p.x, p.z); return { ...p, x: px, z: pz, yaw: p.yaw + yaw }; }) };
      const P = landmarks.palace, [px, pz] = at(P.x, P.z), [ex, ez] = at(P.entrance[0], P.entrance[2]);
      landmarks.palace = { ...P, x: px, z: pz, yaw: yaw + Math.PI / 2, entrance: [ex, P.entrance[1], ez] };
    }
    // ---- moorings: snapped to the real water edge
    const moorings = MOORINGS.map(m => {
      const size = m.kind === 'main' ? MOORING_MAIN : MOORING_SUB;
      let px, pz;
      if (m.island) { const i = ISLANDS.find(q => q.id === m.island); [px, pz] = i.c; }
      else { const r = riverAt(m.near[0], m.near[1]); [px, pz] = [r.x, r.z]; }      // the channel centre nearest the guide point
      // island: from its centre toward the channel, the first point under water; bank: from the channel
      // centre toward the land side, the first point above water
      const tx = m.toward[0] - px, tz = m.toward[1] - pz, tl = Math.hypot(tx, tz), ux = tx / tl, uz = tz / tl;
      let sx = px, sz = pz;
      for (let d = 0; d < 400; d += 0.5) {
        sx = px + ux * d; sz = pz + uz * d;
        if (m.island ? heightAt(sx, sz) < 0 : heightAt(sx, sz) > 0) break;
      }
      // the deck runs from 4 m inland out over the water, along the outward direction
      const out = m.island ? Math.atan2(ux, uz) : Math.atan2(-ux, -uz);
      const len = size[0], [cx, cz] = [sx + Math.sin(out) * (len / 2 - 4), sz + Math.cos(out) * (len / 2 - 4)];
      const b = obb(cx, cz, size[1] / 2, len / 2, out, -6, 0.5, 'mooring');
      platforms.push({ kind: 'deck', b, top: 0.5 });
      const tip = [sx + Math.sin(out) * (len - 4.5), sz + Math.cos(out) * (len - 4.5)];
      return { ...m, size, shore: [sx, sz], yaw: out, b, tip, offset: Math.hypot(sx - (m.near || [px, pz])[0], sz - (m.near || [px, pz])[1]) };
    });
    landmarks.moorings = moorings;
    return { solids, platforms, visuals, landmarks };
  }
  const PLAN = buildPlan();

  // ============================================================================ queries (local metres)
  function inBox(b, x, z, pad = 0) { const [u, v] = toBox(b, x, z); return Math.abs(u) <= b.hx + pad && Math.abs(v) <= b.hz + pad; }
  function platformTop(p, x, z) {
    if (p.kind === 'disc') return Math.hypot(x - p.x, z - p.z) <= p.r ? p.top : null;
    if (!inBox(p.b, x, z)) return null;
    if (p.kind === 'deck') return p.top;
    const [, v] = toBox(p.b, x, z);                     // ramp: v from -len/2 (dais side) to +len/2 (court)
    return lerp(p.from, p.to, clamp((v + p.b.hz) / (2 * p.b.hz), 0, 1));
  }
  // Highest walkable surface under (x, z) reachable from feet height y (terrain or platform top).
  function surfaceAt(grid, x, z, y) {
    let s = sampleGrid(grid, x, z), plat = false;
    const tread = grid.u4Floor?.(x,z);
    if (tread != null && tread > s && tread <= y + .62) { s = tread; plat = true; }
    for (const p of PLAN.platforms) {
      const t = platformTop(p, x, z);
      if (t != null && t > s && t <= y + 0.62) { s = t; plat = true; }
    }
    return { y: s, platform: plat };
  }
  // District colliders (simplified, independent of the detailed meshes): vertical cylinders { x, z, r, y0, y1 }.
  // Registered as data when a district is created, so collision exists before (and without) its visuals.
  const DISTRICT_SOLIDS = [], U4_BOXES = [], U5_BOXES = [], U6_BOXES = [], SOLID_SETS = [PLAN.solids,U4_BOXES,U5_BOXES,U6_BOXES];
  function addSolids(list) { for (const c of list) DISTRICT_SOLIDS.push(c); }
  function clearSolids() { DISTRICT_SOLIDS.length = 0; U4_BOXES.length = 0; U5_BOXES.length = 0; U6_BOXES.length = 0; }
  function solidHit(x, z, feet, radius) {
    for (const c of DISTRICT_SOLIDS) {
      if (c.y0 >= feet + 1.9 || c.y1 <= feet + 0.08) continue;
      const dx = x - c.x, dz = z - c.z, r = c.r + radius;
      if (dx * dx + dz * dz < r * r) return c;
    }
    for (const b of SOLID_SETS) for (const box of b) {
      if (box.y0 >= feet + 1.9 || box.y1 <= feet + 0.08) continue;
      const [u, v] = toBox(box, x, z);
      const du = Math.max(0, Math.abs(u) - box.hx), dv = Math.max(0, Math.abs(v) - box.hz);
      if (du * du + dv * dv < radius * radius) return box;
    }
    return null;
  }
  const inWorld = (x, z) => x > WORLD.minX + 8 && x < WORLD.maxX - 8 && z > WORLD.minZ + 8 && z < 6;
  // Movement rule (hero): bounded world, no deep water, no step over 0.6 m, no slope over 0.62 on terrain.
  const MAX_SLOPE = 0.62, MAX_STEP = 0.6, WADE = -0.65;
  function blocked(grid, x, z, px, pz, feet, radius = 0.32) {
    if (!inWorld(x, z)) return 'bounds';
    const from = surfaceAt(grid, px, pz, feet), to = surfaceAt(grid, x, z, from.y);
    if (to.y < WADE) return 'water';
    if (Math.abs(to.y - from.y) > MAX_STEP || (grid.u4Floor?.(x,z) ?? -Infinity) > to.y + MAX_STEP) return 'step';
    // a platform out of a step's reach (the dais, a ramp's side) is a wall
    for (const p of PLAN.platforms) { const t = platformTop(p, x, z); if (t != null && t > to.y + MAX_STEP) return 'step'; }
    if (!to.platform) {
      const s = slopeGrid(grid, x, z);
      if (s > MAX_SLOPE && !(slopeGrid(grid, px, pz) > MAX_SLOPE && s <= slopeGrid(grid, px, pz))) return 'slope';
    }
    if (solidHit(x, z, to.y, radius) || grid.u5LeafHit?.(x,z,to.y,radius)) return 'solid';
    return null;
  }
  // Allow an alongside berth while retaining the wider bank probes for clearance in shallow water.
  const BERTH_GAP = .06;
  function berthPosition(m, side, along) {
    const [dx, dz] = rot(m.yaw, side * (m.b.hx + BOAT.beam / 2 + BERTH_GAP), along);
    return { x: m.b.cx + dx, z: m.b.cz + dz };
  }

  // Every hull probe must float over 1 m of water, and the hull must stay clear of the decks.
  function hullOverlapsDeck(b, x, z, yaw) {
    const [u, v] = toBox(b, x, z);
    const c = Math.cos(yaw - b.yaw), s = Math.sin(yaw - b.yaw);
    const ac = Math.abs(c), as = Math.abs(s);
    const L = BOAT.length / 2 + .025, B = BOAT.beam / 2 + .025;
    return Math.abs(u) < b.hx + B * ac + L * as &&
      Math.abs(v) < b.hz + B * as + L * ac &&
      Math.abs(u * c - v * s) < B + b.hx * ac + b.hz * as &&
      Math.abs(u * s + v * c) < L + b.hx * as + b.hz * ac;
  }

  function boatClear(grid, x, z, yaw) {
    const L = BOAT.length / 2 + 0.4, B = BOAT.beam / 2 + 0.3;
    for (const [u, v] of [[0, L], [0, -L], [B, L * 0.5], [-B, L * 0.5], [B, -L * 0.5], [-B, -L * 0.5], [B, 0], [-B, 0]]) {
      const [ox, oz] = rot(yaw, u, v), qx = x + ox, qz = z + oz;
      if (!(qx > WORLD.minX && qx < WORLD.maxX && qz > WORLD.minZ && qz < 0)) return false;
      if (sampleGrid(grid, qx, qz) > -1.0) return false;
    }
    return PLAN.landmarks.moorings.every(m => !hullOverlapsDeck(m.b, x, z, yaw));
  }

  // ============================================================================ registry (sin-areas.js)
  // Area spawns are local Irkalla metres { irk: [x, y, z], yaw } (yaw 0 = local +Z). The chapter boots
  // through the sealed-chapter loader (PalaceInterior.enterR3Direct), the same loader as the gate crossing.
  // The Kurnugi block's spawns are authored (phase 01 frame) and moved with it.
  const inKurnugi = ([x, y, z], yaw) => { const [X, Z] = KURNUGI.toKingdom(x, z); return [[X, y, Z], yaw + KURNUGI.yaw]; };
  const gateApproachSpawn = [700,21,-1003], firstGate = AUTHORED_ANCHOR.G1;
  const AREAS = [
    ['U2_ReturnlessRoad', 'طريق اللاعودة', 'Road of No Return', [0, 40, -14], Math.PI],
    ['U3_HuburRiver', 'نهر هوبور', 'Hubur River', null, 0],
    ['U4_Kurnugi', 'أرض اللاعودة (كورنوغي)', 'Kurnugi, Land of No Return',
      ...inKurnugi([AUTHORED_ANCHOR.U4[0] - 26.6, AUTHORED_ANCHOR.U4[1], AUTHORED_ANCHOR.U4[2] - 36.3], Math.atan2(44, 60))],
    ['U5_SevenGates', 'البوابات السبع', 'The Seven Gates', ...inKurnugi(gateApproachSpawn,
      Math.atan2(firstGate[0]-gateApproachSpawn[0],firstGate[2]-gateApproachSpawn[2]))],
    ['U6_JudgmentDais', 'منصة القضاء', 'Judgment Dais', ...inKurnugi([860, 52, -262], 0)],
    ['U7_Ganzir', 'قصر غانزير', 'Ganzir Palace', ...inKurnugi([AUTHORED_ANCHOR.U7[0] + PALACE.entranceOffset - 31, AUTHORED_ANCHOR.U7[1], AUTHORED_ANCHOR.U7[2]], Math.PI / 2)]
  ];
  function ganzirSpawn(u,v) {
    const p = PLAN.landmarks.palace, [dx,dz] = rot(p.yaw,u,v);
    return { irk: [p.entrance[0]+dx,p.entrance[1]+(Ganzir?.localFloor(u,v)?.y || 0),p.entrance[2]+dz], yaw:p.yaw };
  }
  function areaSpawn(id) {
    const a = AREAS.find(q => q[0] === id);
    if (id === 'U3_HuburRiver') {
      // on the A mooring deck, beside the moored test boat
      const m = PLAN.landmarks.moorings.find(q => q.id === 'A');
      const [x, z] = [m.shore[0] + Math.sin(m.yaw) * 14, m.shore[1] + Math.cos(m.yaw) * 14];
      return { irk: [x, 0.5, z], yaw: m.yaw };
    }
    return { irk: a[3], yaw: a[4] };
  }
  if (root.SinAreas) {
    const boot = (ctx, area) => root.PalaceInterior.enterR3Direct(ctx, { chapter: 'irkalla' }, area);
    root.SinAreas.chapter({ stage: 'irkalla', order: 50, ar: 'مملكة إركالا', en: 'Kingdom of Irkalla',
      boundary: 'Gate of Irkalla (U1-03 → Irkalla, one-way)', boot,
      preview: view => root.PalaceInterior.previewR3(view) }, 'irkalla-world');
    root.SinAreas.group('irkalla', 'مملكة إركالا (المرحلة 01)', 'Kingdom of Irkalla (phase 01)', 72);
    for (const [id, ar, en] of AREAS) root.SinAreas.register({ id, stage: 'irkalla', group: 'irkalla', ar, en, spawn: areaSpawn(id) }, 'irkalla-world');
    if (Ganzir) for (const [id,ar,en,spawn] of [
      ['U7_Vestibule','دهليز غانزير','Ganzir vestibule',ganzirSpawn(0,5.2)],
      ['U7_ThroneHall','قاعة عرش غانزير','Ganzir throne hall',ganzirSpawn(0,Ganzir.layout.VEST+4)],
      ['U7_TransitChamber','غرفة العبور السرية','Secret transit chamber',ganzirSpawn(0,Ganzir.layout.PARTITION+3.8)]
    ]) root.SinAreas.register({id,stage:'irkalla',group:'irkalla',ar,en,spawn},'irkalla-world');

  }

  // ============================================================================ runtime (Three.js)
  function mount(T, opts) {
    const threshold = opts.threshold;                  // stage-space [x, y, z] of the U1 gate threshold
    const yaw0 = opts.yaw ?? -Math.PI / 2;               // local -Z → crossing direction (stage +X)
    const rootNode = new T.Group();
    rootNode.name = WORLD.name;
    rootNode.rotation.y = yaw0;
    rootNode.position.set(threshold[0], threshold[1] - ANCHOR.threshold[1], threshold[2]);
    rootNode.updateMatrix();
    const cosY = Math.cos(yaw0), sinY = Math.sin(yaw0);
    // stage space ⇄ local
    const toLocal = (x, z) => { const dx = x - rootNode.position.x, dz = z - rootNode.position.z; return [dx * cosY - dz * sinY, dx * sinY + dz * cosY]; };
    const toStage = (x, y, z) => [rootNode.position.x + x * cosY + z * sinY, rootNode.position.y + y, rootNode.position.z - x * sinY + z * cosY];
    const oy = () => rootNode.position.y;

    const grid = createGrid();
    let stageOrigin = opts.origin || { x: 0, y: 0, z: 0 };   // world offset of stage space (the sealed-chapter envelope)
    const materials = {
      terrain: new T.MeshLambertMaterial({ vertexColors: true, name: 'IRK_Terrain' }),
      water: new T.MeshLambertMaterial({ color: 0x2f6f8f, transparent: true, opacity: 0.84, depthWrite: false, name: 'IRK_Water' }),
      stone: new T.MeshLambertMaterial({ color: 0x9a9286, name: 'IRK_Stone' }),
      dark: new T.MeshLambertMaterial({ color: 0x6d675e, name: 'IRK_DarkStone' }),
      dock: new T.MeshStandardMaterial({ color: 0xffffff, roughness: .82, metalness: 0, name: 'IRK_MooringStone' })
    };
    const groups = { terrain: new T.Group(), structures: new T.Group(), water: new T.Group() };
    groups.terrain.name = 'IRK_Sectors'; groups.structures.name = 'IRK_Structures'; groups.water.name = 'IRK_Water';
    rootNode.add(groups.terrain, groups.structures, groups.water);
    const stats = { built: 0, disposed: 0, buildMs: 0, maxBuildMs: 0, gridMs: 0, resident: { 0: 0, 1: 0, 2: 0 }, geometryBytes: 0, peakBytes: 0 };

    // ---------------------------------------------------------------- terrain colours
    const C = { low: [0.53, 0.47, 0.35], grass: [0.47, 0.45, 0.33], rock: [0.43, 0.41, 0.38], high: [0.52, 0.50, 0.47], sand: [0.63, 0.57, 0.43], bed: [0.25, 0.31, 0.32] };
    function colour(out, o, y, ny) {
      let c;
      const steep = sstep(0.83, 0.68, ny);
      if (y < -0.2) c = C.bed;
      else if (y < 1.6) c = C.sand;
      else c = null;
      for (let k = 0; k < 3; k++) {
        let v = c ? c[k] : lerp(lerp(C.low[k], C.grass[k], sstep(4, 16, y)), lerp(C.rock[k], C.high[k], sstep(40, 110, y)), steep);
        out[o + k] = v;
      }
    }

    // ---------------------------------------------------------------- sector meshes from the grid
    const SPC = WORLD.sector / WORLD.cell;              // 50 cells per sector
    const STEP = [1, 2, 5], SKIRT = [6, 12, 24];
    const SX = WORLD.width / WORLD.sector, SZ = WORLD.depth / WORLD.sector;
    // what the sectors show: the plan's heights, or a district's sculpted visual heights (mountain mass only;
    // walking, collision and the routes keep the plan's grid)
    let visGrid = grid;
    const H = (i, j) => visGrid.h[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
    // a district's sculpted surface at 2 m (heights cached once, bilinear in between): the sectors over it get
    // a 2 m LOD0 and sample it at every level, so their silhouettes and lighting agree
    let detail = null;
    function detailY(x, z) {
      const d = detail, fx = (x - d.x0) / d.cell, fz = (d.z0 - z) / d.cell;
      if (fx < 0 || fz < 0 || fx > d.nx - 1 || fz > d.nz - 1) return null;
      const i = Math.min(d.nx - 2, Math.floor(fx)), j = Math.min(d.nz - 2, Math.floor(fz)), u = fx - i, v = fz - j, hs = d.hs, nx = d.nx;
      return (hs[j * nx + i] * (1 - u) + hs[j * nx + i + 1] * u) * (1 - v) + (hs[(j + 1) * nx + i] * (1 - u) + hs[(j + 1) * nx + i + 1] * u) * v;
    }
    const overDetail = (si, sj) => detail && WORLD.minX + (si + 1) * WORLD.sector > detail.x0 && WORLD.minX + si * WORLD.sector < detail.x1 &&
      -sj * WORLD.sector > detail.z1 && -(sj + 1) * WORLD.sector < detail.z0;
    function buildSector(si, sj, lod) {
      const t0 = performance.now();
      const fine = overDetail(si, sj);
      // the sculpted surface keeps the plan's 4 m geometry at LOD0 (measured: the 2 m mesh cost ~15 k triangles per
      // sector and in the U2 slice the cliffs are scans); its 2 m detail lives on in the normal texture and in the
      // sampled heights every level shares
      const st = STEP[lod], n = SPC / st + 1, i0 = si * SPC, j0 = sj * SPC;
      // height at a (possibly fractional) grid index: the sculpted surface where there is one, else the grid
      const Y = (i, j) => { if (fine) { const y = detailY(WORLD.minX + i * WORLD.cell, -j * WORLD.cell); if (y !== null) return y; } return H(Math.round(i), Math.round(j)); };
      // Sectors sharing U2 relief use the same 4 m boundary at every LOD.
      // A vertical skirt on a steep LOD seam exposes a flat artificial cliff.
      const join = fine ? [sj > 0 && overDetail(si, sj - 1), si + 1 < SX && overDetail(si + 1, sj),
        sj + 1 < SZ && overDetail(si, sj + 1), si > 0 && overDetail(si - 1, sj)] : [false, false, false, false];
      const joins = join.filter(Boolean).length;
      const extra = joins * (SPC - (n - 1)), skirts = (4 - joins) * (n - 1);
      const count = n * n + extra + skirts + (4 - joins);
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
      // typed index buffer sized up front: no growing JS array, no garbage per build (no build-time spikes)
      const idx = new Uint16Array((n - 1) * (n - 1) * 6 + extra * 3 + skirts * 12);
      let ii = 0, nextVertex = n * n;
      function vertex(v, i, j, step) {
        const k = v * 3, y = Y(i, j);
        pos[k] = WORLD.minX + i * WORLD.cell; pos[k + 1] = y; pos[k + 2] = -j * WORLD.cell;
        const dx = (Y(i + step, j) - Y(i - step, j)) / (2 * step * WORLD.cell);
        const dz = (Y(i, j + step) - Y(i, j - step)) / (-2 * step * WORLD.cell);
        const l = Math.hypot(dx, 1, dz);
        nor[k] = -dx / l; nor[k + 1] = 1 / l; nor[k + 2] = -dz / l;
        colour(col, k, y, nor[k + 1]);
      }
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
        const shared = (b === 0 && join[0]) || (a === n - 1 && join[1]) ||
          (b === n - 1 && join[2]) || (a === 0 && join[3]);
        vertex(b * n + a, i0 + a * st, j0 + b * st, shared ? 1 : st);
      }
      function fan(a, b, inner, subdivide) {
        let prev = a;
        if (subdivide && st > 1) {
          const ia = Math.round((pos[a * 3] - WORLD.minX) / WORLD.cell);
          const ja = Math.round(-pos[a * 3 + 2] / WORLD.cell);
          const di = Math.sign(pos[b * 3] - pos[a * 3]), dj = Math.sign(pos[a * 3 + 2] - pos[b * 3 + 2]);
          for (let t = 1; t < st; t++) {
            const v = nextVertex++;
            vertex(v, ia + t * di, ja + t * dj, 1);
            idx[ii++] = prev; idx[ii++] = v; idx[ii++] = inner;
            prev = v;
          }
        }
        idx[ii++] = prev; idx[ii++] = b; idx[ii++] = inner;
      }
      for (let b = 0; b < n - 1; b++) for (let a = 0; a < n - 1; a++) {
        const p = b * n + a, q = p + 1, r = p + n, s = r + 1;   // p=(i,j) q=(i+1,j) r=(i,j+1) s=(i+1,j+1)
        const top = b === 0 && join[0], right = a === n - 2 && join[1];
        const bottom = b === n - 2 && join[2], left = a === 0 && join[3];
        if (st > 1 && top && left) {
          fan(r, p, s, true); fan(p, q, s, true);
        } else if (st > 1 && right && bottom) {
          fan(q, s, p, true); fan(s, r, p, true);
        } else {
          if (left) fan(r, p, q, true); else fan(p, q, r, top);
          if (bottom) fan(s, r, q, true); else fan(q, s, r, right);
        }
      }
      const rim = [
        [0, 1], [n - 1, n], [n * n - 1, -1], [n * (n - 1), -n]
      ];
      function dropVertex(v) {
        const i = nextVertex++, k = i * 3;
        pos[k] = pos[v * 3]; pos[k + 1] = pos[v * 3 + 1] - SKIRT[lod]; pos[k + 2] = pos[v * 3 + 2];
        nor[k] = nor[v * 3]; nor[k + 1] = nor[v * 3 + 1]; nor[k + 2] = nor[v * 3 + 2];
        col[k] = col[v * 3] * 0.8; col[k + 1] = col[v * 3 + 1] * 0.8; col[k + 2] = col[v * 3 + 2] * 0.8;
        return i;
      }
      for (let side = 0; side < 4; side++) {
        if (join[side]) continue;
        let [a, step] = rim[side], a2 = dropVertex(a);
        for (let e = 0; e < n - 1; e++) {
          const b = a + step, b2 = dropVertex(b);
          idx[ii++] = a; idx[ii++] = a2; idx[ii++] = b; idx[ii++] = b; idx[ii++] = a2; idx[ii++] = b2;
          idx[ii++] = a; idx[ii++] = b; idx[ii++] = a2; idx[ii++] = b; idx[ii++] = b2; idx[ii++] = a2;
          a = b; a2 = b2;
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      g.setIndex(new T.BufferAttribute(idx, 1));
      g.computeBoundingSphere(); g.computeBoundingBox();
      const mesh = new T.Mesh(g, materials.terrain);
      mesh.name = 'IRK_S' + si + '_' + sj + '_L' + lod;
      mesh.castShadow = lod < 2; mesh.receiveShadow = true;   // the cliffs shade the plazas; the far level casts nothing
      mesh.matrixAutoUpdate = false;
      // in the river's mirror from its first frame (the water's periodic tagging would leave a streamed sector out
      // of the reflection for ~45 frames: the banks behind it showed through as a pale band)
      if (root.SinIrkallaWater) mesh.layers.enable(root.SinIrkallaWater.LAYER);
      const bytes = pos.byteLength + nor.byteLength + col.byteLength + idx.byteLength;
      mesh.userData.bytes = bytes;
      const ms = performance.now() - t0;
      stats.built++; stats.buildMs += ms; stats.maxBuildMs = Math.max(stats.maxBuildMs, ms);
      return mesh;
    }
    const sectors = [];
    for (let sj = 0; sj < SZ; sj++) for (let si = 0; si < SX; si++) {
      sectors.push({ si, sj, x0: WORLD.minX + si * WORLD.sector, z0: -sj * WORLD.sector, mesh: [null, null, null], want: 2, show: -1, lastUse: 0 });
    }
    const sectorOf = (x, z) => sectors[clamp(Math.floor(-z / WORLD.sector), 0, SZ - 1) * SX + clamp(Math.floor((x - WORLD.minX) / WORLD.sector), 0, SX - 1)];
    // Sample the presented terrain triangle beneath each U3 root. Near plants also
    // use this for the 4 m ground, where U2's sculpted district overlaps the landing.
    function riverSurface(x, z, lod) {
      const s = sectorOf(x,z), step = STEP[lod ?? (s.show < 0 ? 0 : s.show)];
      const gx=(x-s.x0)/WORLD.cell, gz=(s.z0-z)/WORLD.cell;
      const i=Math.min(SPC-step,Math.floor(gx/step)*step), j=Math.min(SPC-step,Math.floor(gz/step)*step);
      const u=(gx-i)/step,v=(gz-j)/step;
      const y=(a,b)=> {
        const wx=s.x0+a*WORLD.cell, wz=s.z0-b*WORLD.cell;
        return (detail ? detailY(wx,wz) : null) ?? sampleGrid(visGrid,wx,wz);
      };
      const a=y(i,j), b=y(i+step,j), c=y(i,j+step);
      if (u+v<=1) return a+(b-a)*u+(c-a)*v;
      const d=y(i+step,j+step);
      return d+(c-d)*(1-u)+(b-d)*(1-v);
    }
    function ensure(s, lod) {
      if (s.mesh[lod]) return false;
      const m = buildSector(s.si, s.sj, lod);
      s.mesh[lod] = m; groups.terrain.add(m);
      stats.geometryBytes += m.userData.bytes; stats.peakBytes = Math.max(stats.peakBytes, stats.geometryBytes);
      stats.resident[lod]++;
      return true;
    }
    function drop(s, lod) {
      const m = s.mesh[lod];
      if (!m) return;
      m.removeFromParent(); m.geometry.dispose();
      stats.geometryBytes -= m.userData.bytes; stats.resident[lod]--; stats.disposed++;
      s.mesh[lod] = null;
    }
    function present(s) {
      // show the finest built level at or above the wanted one; the coarse level stays as the HLOD fallback
      let show = -1;
      for (let l = s.want; l <= 2; l++) if (s.mesh[l]) { show = l; break; }
      if (show < 0) for (let l = s.want - 1; l >= 0; l--) if (s.mesh[l]) { show = l; break; }
      if (show !== s.show) { for (let l = 0; l <= 2; l++) if (s.mesh[l]) s.mesh[l].visible = l === show; s.show = show; }
    }

    // ---------------------------------------------------------------- horizon ring (one mesh, 40 m) + water
    function buildRing() {
      const step = 40, x0 = -3200, x1 = 3200, z0 = 1600, z1 = -3600;
      const nx = (x1 - x0) / step + 1, nz = (z0 - z1) / step + 1;
      const hs = new Float32Array(nx * nz);
      for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) hs[b * nx + a] = heightAt(x0 + a * step, z0 - b * step);
      const pos = [], nor = [], col = [], idx = [], c3 = [0, 0, 0];
      const hv = (a, b) => hs[clamp(b, 0, nz - 1) * nx + clamp(a, 0, nx - 1)];
      for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) {
        const y = hv(a, b);
        pos.push(x0 + a * step, y, z0 - b * step);
        const dx = (hv(a + 1, b) - hv(a - 1, b)) / (2 * step), dz = (hv(a, b + 1) - hv(a, b - 1)) / (-2 * step), l = Math.hypot(dx, 1, dz);
        nor.push(-dx / l, 1 / l, -dz / l);
        colour(c3, 0, y, 1 / l); col.push(c3[0] * 0.92, c3[1] * 0.92, c3[2] * 0.92);
      }
      for (let b = 0; b < nz - 1; b++) for (let a = 0; a < nx - 1; a++) {
        const cx = x0 + (a + 0.5) * step, cz = z0 - (b + 0.5) * step;
        if (cx > WORLD.minX && cx < WORLD.maxX && cz < WORLD.maxZ && cz > WORLD.minZ) continue;   // the playable rectangle
        const p = b * nx + a, q = p + 1, r = p + nx, s = r + 1;
        idx.push(p, q, r, r, q, s);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new T.Mesh(g, materials.terrain);
      m.name = 'IRK_HorizonRing';
      m.matrixAutoUpdate = false;
      stats.ringBytes = (pos.length * 3 + idx.length) * 4;
      return m;
    }
    function buildWater() {
      const g = new T.PlaneGeometry(6400, 5200, 1, 1);
      g.rotateX(-Math.PI / 2);
      g.translate(0, WORLD.water, -1000);
      const m = new T.Mesh(g, materials.water);
      m.name = 'IRK_HuburSurface';
      m.renderOrder = 2;
      m.matrixAutoUpdate = false;
      return m;
    }

    // ---------------------------------------------------------------- structures (greybox primitives)
    function boxGeo(b) {
      // an oriented box in the root frame
      const g = new T.BoxGeometry(2 * b.hx, b.y1 - b.y0, 2 * b.hz);
      const m = new T.Matrix4().makeRotationY(b.yaw).setPosition(b.cx, (b.y0 + b.y1) / 2, b.cz);
      return g.applyMatrix4(m);
    }
    function merge(list) {
      let count = 0;
      for (const g of list) count += g.index ? g.index.count : g.attributes.position.count;
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
      const uv = list.every(g => g.attributes.uv) ? new Float32Array(count * 2) : null;
      let o = 0;
      for (const g0 of list) {
        const g = g0.index ? g0.toNonIndexed() : g0;
        pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
        if (uv) uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count;
        if (g !== g0) g.dispose();
        g0.dispose();
      }
      const out = new T.BufferGeometry();
      out.setAttribute('position', new T.BufferAttribute(pos, 3));
      out.setAttribute('normal', new T.BufferAttribute(nor, 3));
      if (uv) out.setAttribute('uv', new T.BufferAttribute(uv, 2));
      out.computeBoundingSphere();
      return out;
    }
    function mesh(name, geo, mat) { const m = new T.Mesh(geo, mat); m.name = name; return m; }
    function buildStructures() {
      const L = PLAN.landmarks;
      const mtx = new T.Matrix4();
      // dais, ramps, seats
      const d = L.dais;
      const disc = new T.CylinderGeometry(d.r, d.r + 0.6, d.top - d.y + 1, 40, 1);
      disc.translate(d.x, (d.top + d.y - 1) / 2, d.z);
      const ramps = d.ramps.map(r => {
        const g = new T.BufferGeometry(), len = 2 * r.b.hz, w = r.b.hx;
        // wedge: high at v = -len/2 (dais), low at +len/2 (court)
        const v = [[-w, r.from, -len / 2], [w, r.from, -len / 2], [w, r.to, len / 2], [-w, r.to, len / 2],
          [-w, r.to - 1, -len / 2], [w, r.to - 1, -len / 2], [w, r.to - 1, len / 2], [-w, r.to - 1, len / 2]];
        const faces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
        const p = [];
        for (const f of faces) for (const k of [0, 1, 2, 0, 2, 3]) p.push(...v[f[k]]);
        g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
        g.computeVertexNormals();
        return g.applyMatrix4(new T.Matrix4().makeRotationY(r.b.yaw).setPosition(r.b.cx, 0, r.b.cz));
      });
      if (Judgment) {
        // U6 dresses the dais, both ramps (the same wedges, the plan keeps their collision) and the seats (irkalla-u6.js)
        disc.dispose(); for (const g of ramps) g.dispose();
      } else {
        groups.structures.add(mesh('IRK_JudgmentDais', merge([disc, ...ramps]), materials.stone));
        const seatGeo = new T.BoxGeometry(8, 13, 10);
        seatGeo.translate(0, 6.5, 0);
        const seats = new T.InstancedMesh(seatGeo, materials.dark, d.seats.length);
        seats.name = 'IRK_SevenSeats';
        d.seats.forEach((b, k) => seats.setMatrixAt(k, mtx.makeRotationY(b.yaw).setPosition(b.cx, b.y0, b.cz)));
        seats.computeBoundingSphere();
        groups.structures.add(seats);
      }
      // Tile the existing stone atlas across the decks. Keep the trim on the
      // apron rather than stretching the whole sheet across the walkway.
      const decks = [];
      for (const m of L.moorings) {
        const apron = boxGeo(obb(m.b.cx, m.b.cz, m.b.hx, m.b.hz, m.b.yaw, -1.6, .5));   // the stone runs on under the water
        decks.push(dockUV(apron, [.724,.886,.979,.949]));
        const nx = Math.ceil(m.size[1] / 2.5), nz = Math.ceil(m.size[0] / 2.5);
        const width = m.size[1] / nx, depth = m.size[0] / nz;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          const [x,z] = rot(m.yaw, (i + .5) * width - m.b.hx, (j + .5) * depth - m.b.hz);
          const tile = new T.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).rotateY(m.yaw).translate(m.b.cx + x, .504, m.b.cz + z);
          decks.push(dockUV(tile, (i + j) % 3 ? [.022,.761,.174,.979] : [.55,.761,.696,.979]));
        }
      }
      const dockDecks = mesh('IRK_Moorings', merge(decks), materials.dock);
      dockDecks.receiveShadow = true;
      groups.structures.add(dockDecks);
      const posts = [];
      for (const m of L.moorings) for (let k = 0; k * 6 <= m.size[0] - 4; k++) for (const sgn of [-1, 1]) {
        const [ox, oz] = rot(m.yaw, sgn * (m.b.hx - 0.3), -m.b.hz + 3 + k * 6);
        posts.push([m.b.cx + ox, m.b.cz + oz]);
      }
      const postGeo = new T.CylinderGeometry(0.22, 0.25, 6, 6);
      postGeo.translate(0, -2.2, 0);
      const pm = new T.InstancedMesh(dockUV(postGeo, [.55,.761,.696,.979]), materials.dock, posts.length);
      pm.name = 'IRK_MooringPosts';
      posts.forEach(([x, z], k) => pm.setMatrixAt(k, mtx.makeTranslation(x, 0, z)));
      pm.computeBoundingSphere();
      groups.structures.add(pm);
      // the sealed gate behind the threshold: frame + two closed leaves (the way back is shut)
      const bg = merge([boxGeo(obb(-12, 3.2, 4, 2, 0, 40, 70)), boxGeo(obb(12, 3.2, 4, 2, 0, 40, 70)),
        boxGeo(obb(0, 3.2, 16, 2, 0, 64, 72)), boxGeo(obb(-4, 3.6, 4, 0.6, 0, 40, 64)), boxGeo(obb(4, 3.6, 4, 0.6, 0, 40, 64))]);
      groups.structures.add(mesh('IRK_SealedGate', bg, materials.dark));
      groups.structures.traverse(o => { if (o.isMesh) o.matrixAutoUpdate = false; });
    }

    function dockUV(geometry, [u0, v0, u1, v1]) {
      const a = geometry.attributes.uv;
      for (let i = 0; i < a.count; i++) a.setXY(i, lerp(u0, u1, a.getX(i)), lerp(v0, v1, a.getY(i)));
      return geometry;
    }

    const boat = { x: 0, z: 0, yaw: 0, speed: 0, sailing: false, node: null, oar: null, distance: 0, maxSpeed: 0, docked: 'A' };
    let boatMaterial = null;
    const Boat = root.SinIrkallaBoat || (typeof module === 'object' && require('./irkalla-boat.js'));
    const driveBoat = Boat.controller(boat, BOAT, (x, z, yaw) => boatClear(grid, x, z, yaw));
    const oarRest = new T.Vector3(), oarRestRotation = new T.Quaternion();
    // Centre of the rear bench (its top is at .84 m after scaling BoatHull).
    const seat = new T.Vector3(0, 1.015, -1.22);
    const STAND_Z = seat.z + .52;
    const seatWorld = new T.Vector3(), standWorld = new T.Vector3(), cameraFocus = new T.Vector3();
    const from = new T.Vector3(), shore = new T.Vector3(), footTarget = new T.Vector3();
    const transitionDirection = new T.Vector3(), vesselForward = new T.Vector3();
    const pins = {
      l: { point: new T.Vector3(), heading: new T.Vector3(), weight: 0 },
      r: { point: new T.Vector3(), heading: new T.Vector3(), weight: 0 }
    };
    let fromYaw = 0, boardYaw = 0, pose = null, motion = null, motionRequest = null, motionRetryAt = 0, pendingBoard = false;
    let mooring = null, berth = null, dockRequest = false, dockOffer = false, dockCheck = 0;
    const DROPS = 22;
    let droplets, splashAge = 1, splashEnergy = 0, bladeIn = false, dragClock = 0, water = null;
    const splashTravel = new T.Vector3();
    const float = { pitch: 0, roll: 0, heave: 0, free: 0 };
    const bladeAnchors = Array.from({ length: 4 }, () => new T.Vector3());
    const bladeTip = new T.Vector3(), bladeHeel = new T.Vector3(), bladeEdge = new T.Vector3();
    const bladeLocal = new T.Vector3(), waterPoint = new T.Vector3();
    let previousBladeZ = 0;
    const contact = { wet: false, load: 0 };
    let bladeTracked = false;

    function buildBoat(model) {
      const g = new T.Group();
      g.name = 'IRK_Boat';
      const hull = model.getObjectByName('BoatHull'), oar = model.getObjectByName('BoatOar');
      if (!hull?.isMesh || !oar?.isMesh) throw Error('Irkalla boat is missing the hull or the oar');
      boatMaterial = hull.material;
      const bounds = new T.Box3().setFromObject(hull), size = bounds.getSize(new T.Vector3()), centre = bounds.getCenter(new T.Vector3());
      hull.geometry.translate(-centre.x, .075, -centre.z);
      hull.scale.set(BOAT.length / size.x, 5.9 * BOAT_SCALE, BOAT.beam / size.z);
      hull.rotation.y = -Math.PI / 2;
      hull.position.y = .55;
      hull.castShadow = hull.receiveShadow = true;
      g.add(hull);
      const oarBounds = new T.Box3().setFromObject(oar), pivot = oarBounds.getCenter(new T.Vector3());
      oar.geometry.translate(-pivot.x, -pivot.y, -pivot.z);
      const rest = new T.Group();
      rest.name = 'IRK_BoatOarRest';
      rest.position.set(.69 * BOAT_SCALE, 0, .47);
      rest.scale.set(.64, .64, OAR_SCALE);
      rest.rotation.y = -.12;
      oar.quaternion.setFromUnitVectors(new T.Vector3(.592, -.806, .0036).normalize(), new T.Vector3(0, 0, 1));
      oar.scale.setScalar(5.2);
      // Record the end, heel and edges from the rendered blade in handle coordinates.
      // The imported blade centreline is slightly offset from the shaft.
      const positions = oar.geometry.attributes.position, point = new T.Vector3();
      const [tip, heel, left, right] = bladeAnchors;
      tip.z = -Infinity; heel.z = Infinity; left.x = Infinity; right.x = -Infinity;
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyQuaternion(oar.quaternion).multiplyScalar(oar.scale.x);
        if (point.z < Boat.BLADE_HEEL) continue;
        if (point.z > tip.z) tip.copy(point);
        if (point.z < heel.z) heel.copy(point);
        if (point.x < left.x) left.copy(point);
        if (point.x > right.x) right.copy(point);
      }
      rest.position.y = .84 - oarBounds.setFromObject(oar, true).min.y * rest.scale.y;
      oar.castShadow = oar.receiveShadow = true;
      rest.add(oar);
      g.add(rest);
      boat.oar = oar;
      boat.handle = rest;
      oarRest.copy(rest.position);
      oarRestRotation.copy(rest.quaternion);
      // The opaque floor is over half a metre above the mean waterline, well outside the
      // swell's range. The hull itself handles occlusion. A raised depth cap projects onto
      // the river past the gunwale as the camera moves and leaves a dark cutout.
      boat.node = g;
      groups.water.add(g);
      // paddle rings and froth are drawn by the water surface (irkalla-water.js); the droplets stay particles
      const splashGeo = new T.BufferGeometry();
      splashGeo.setAttribute('position', new T.BufferAttribute(new Float32Array(DROPS * 3), 3));
      droplets = new T.Points(splashGeo, new T.PointsMaterial({ color: 0xd8e2dc, size: .075, transparent: true, depthWrite: false }));
      droplets.visible = droplets.frustumCulled = false;
      droplets.renderOrder = 3;
      groups.water.add(droplets);
      resetBoatAtStart();
    }
    function resetBoatAtStart() {
      const m = PLAN.landmarks.moorings.find(q => q.id === 'A');
      Object.assign(boat, berthPosition(m, 1, m.b.hz - 4.5), { yaw: m.yaw });
      boat.node.position.set(boat.x, -.10, boat.z);
      boat.node.rotation.set(0, boat.yaw, 0);
      boat.handle.position.copy(oarRest);
      boat.handle.quaternion.copy(oarRestRotation);
      boat.docked = 'A';
    }

    // ---------------------------------------------------------------- streaming
    const RADIUS = [300, 720], KEEP = [380, 860];          // LOD0 / LOD1 build and keep distances (m)
    const BUDGET = { buildsPerFrame: 1, frameMs: 6, bytes: 40 * 1024 * 1024, lod0: 20, lod1: 56 };
    const focus = { x: 0, z: 0, vx: 0, vz: 0, px: null, pz: null, t: 0 };
    let frame = 0;
    function distTo(s, x, z) {
      const dx = Math.max(s.x0 - x, 0, x - (s.x0 + WORLD.sector)), dz = Math.max(z - s.z0, 0, (s.z0 - WORLD.sector) - z);
      return Math.hypot(dx, dz);
    }
    function stream(x, z, dt, force) {
      frame++;
      if (focus.px != null && dt > 0) {
        const k = 1 - Math.exp(-dt * 3);
        focus.vx += ((x - focus.px) / dt - focus.vx) * k; focus.vz += ((z - focus.pz) / dt - focus.vz) * k;
      }
      focus.px = x; focus.pz = z;
      const ax = x + focus.vx * 2.2, az = z + focus.vz * 2.2;        // two seconds ahead (walk, run or boat)
      const here = sectorOf(x, z), boatHere = sectorOf(boat.x, boat.z);
      const todo = [];
      for (const s of sectors) {
        const d = Math.min(distTo(s, x, z), distTo(s, ax, az));
        s.want = s === here || s === boatHere || d < RADIUS[0] ? 0 : d < RADIUS[1] ? 1 : 2;
        s.d = d;
        if (s.want < 2 && !s.mesh[s.want]) todo.push(s);
        if (s.want < 2) s.lastUse = frame;
      }
      // nearest first; occupied sectors before anything else
      todo.sort((a, b) => (a === here ? -1 : 0) - (b === here ? -1 : 0) || a.d - b.d);
      const t0 = performance.now();
      let builds = 0;
      for (const s of todo) {
        if (!force && (builds >= BUDGET.buildsPerFrame || performance.now() - t0 > BUDGET.frameMs)) break;
        if (ensure(s, s.want)) builds++;
      }
      // eviction: beyond the keep distance, or over the residency budget (oldest, farthest first)
      for (const s of sectors) {
        if (s === here || s === boatHere) continue;
        if (s.mesh[0] && s.d > KEEP[0] && s.want > 0) drop(s, 0);
        if (s.mesh[1] && s.d > KEEP[1] && s.want > 1) drop(s, 1);
      }
      for (const lod of [0, 1]) {
        if (stats.resident[lod] <= BUDGET['lod' + lod] && stats.geometryBytes <= BUDGET.bytes) continue;
        const list = sectors.filter(s => s.mesh[lod] && s !== here && s !== boatHere && s.want > lod).sort((a, b) => b.d - a.d);
        for (const s of list) { if (stats.resident[lod] <= BUDGET['lod' + lod] && stats.geometryBytes <= BUDGET.bytes) break; drop(s, lod); }
      }
      for (const s of sectors) present(s);
    }

    // ---------------------------------------------------------------- boat control
    let boardHandle = null;
    function nearestDeck(x, z) {
      let best = null, bd = Infinity;
      for (const m of PLAN.landmarks.moorings) {
        const [u, v] = toBox(m.b, x, z), du = Math.max(0, Math.abs(u) - m.b.hx), dv = Math.max(0, Math.abs(v) - m.b.hz);
        const d = Math.hypot(du, dv);
        if (d < bd) { bd = d; best = m; }
      }
      return { m: best, d: bd };
    }
    function preloadBoat() {
      if (motionRequest || performance.now() < motionRetryAt) return;
      const name = 'assets/irkalla/boat-motion.glb';
      motionRequest = new T.GLTFLoader().loadAsync(root.__sinAsset ? root.__sinAsset(name) : name)
        .then(gltf => { if (readyState === 'ready' && !retired) motion = gltf; })
        .catch(err => { console.warn('[Hubur boat animation]', err); motionRequest = null; motionRetryAt = performance.now() + 5000; });
    }

    function deckPoint(m, boatX, boatZ, out) {
      // The pier edge is beside the standing position, including a reverse berth.
      const [u, v] = toBox(m.b, boatX + Math.sin(boat.yaw) * STAND_Z, boatZ + Math.cos(boat.yaw) * STAND_Z);
      const [ox, oz] = rot(m.yaw, Math.sign(u) * (m.b.hx - .35), clamp(v, -m.b.hz + 1.5, m.b.hz - 1.5));
      const [x, y, z] = toStage(m.b.cx + ox, .5, m.b.cz + oz);
      return out.set(stageOrigin.x + x, stageOrigin.y + y, stageOrigin.z + z);
    }

    function boardable(hero) {
      if (!boat.docked || driveBoat.active || !motion) return false;
      const m = PLAN.landmarks.moorings.find(q => q.id === boat.docked);
      const [x, z] = toLocal(hero.x - stageOrigin.x, hero.z - stageOrigin.z);
      if (!inBox(m.b, x, z, .05) || Math.abs(hero.y - (stageOrigin.y + oy() + .5)) > .35) return false;
      return hero.distanceTo(deckPoint(m, boat.x, boat.z, footTarget)) < 1.25;
    }

    function board(ctx) {
      const { fighter, hero } = ctx;
      if (!fighter || !boardable(hero.position)) return false;
      if (fighter.weapon.state() !== 'Holstered') {
        if (fighter.weapon.state() === 'Equipped') fighter.weapon.unequip();
        pendingBoard = true;
        return false;
      }
      pendingBoard = false;
      pose ||= Boat.poseLayer(T, fighter, motion);
      pose.captureBoard();
      from.copy(hero.position);
      fromYaw = hero.rotation.y;
      boat.node.localToWorld(standWorld.set(0, .55, STAND_Z));
      const dock = PLAN.landmarks.moorings.find(m => m.id === boat.docked);
      deckPoint(dock, boat.x, boat.z, shore);
      boardYaw = Math.atan2(standWorld.x - shore.x, standWorld.z - shore.z);
      boat.docked = null;
      driveBoat.enter('board');
      return true;
    }

    function findBerth() {
      if (driveBoat.state !== 'idle' || Math.abs(boat.speed) > 2.1) return null;
      const { m, d } = nearestDeck(boat.x, boat.z);
      if (!m || d > 5.8) return null;
      const [u, v] = toBox(m.b, boat.x, boat.z);
      const bowClearance = BOAT.length / 2 + .6;
      const { x, z } = berthPosition(m, u >= 0 ? 1 : -1, clamp(v, -m.b.hz + bowClearance, m.b.hz - bowClearance));
      const yaw = m.yaw + (Math.abs(Boat.angle(m.yaw - boat.yaw)) > Math.PI / 2 ? Math.PI : 0);
      if (!boatClear(grid, x, z, yaw) || Math.hypot(x - boat.x, z - boat.z) > 6.9) return null;
      return { x, z, yaw, m };
    }

    function dock(dt) {
      const dx = berth.x - boat.x, dz = berth.z - boat.z;
      const step = Math.min(Boat.blend(dt, 3.3), 2.1 * dt / (Math.hypot(dx, dz) || 1));
      const nx = boat.x + dx * step, nz = boat.z + dz * step;
      const nyaw = boat.yaw + clamp(Boat.angle(berth.yaw - boat.yaw) * Boat.blend(dt, 3), -.8 * dt, .8 * dt);
      if (boatClear(grid, nx, nz, nyaw)) Object.assign(boat, { x: nx, z: nz, yaw: nyaw });
      else {
        // Resolve a tight approach a component at a time while keeping the tested hull afloat.
        if (boatClear(grid, nx, nz, boat.yaw)) Object.assign(boat, { x: nx, z: nz });
        if (boatClear(grid, boat.x, boat.z, nyaw)) boat.yaw = nyaw;
      }
      if (driveBoat.time > 1.1 && Math.hypot(berth.x - boat.x, berth.z - boat.z) < .02 &&
          Math.abs(Boat.angle(berth.yaw - boat.yaw)) < .01) {
        Object.assign(boat, { x: berth.x, z: berth.z, yaw: berth.yaw });
        mooring = berth.m;
        deckPoint(mooring, boat.x, boat.z, shore);
        driveBoat.enter('stow');
      } else if (driveBoat.time > 6.5) driveBoat.enter('idle');
    }

    const waterY = (x, z) => water ? water.heightAt(x, z) : 0;
    function ripplesAt(dt, rowing, reverse) {
      contact.load = 0;
      contact.wet = false;
      if (rowing) {
        const handle = boat.handle;
        bladeLocal.copy(bladeAnchors[0]).applyMatrix4(handle.matrix);
        bladeTip.copy(bladeLocal).applyMatrix4(boat.node.matrix);
        bladeHeel.copy(bladeAnchors[1]).applyMatrix4(handle.matrix).applyMatrix4(boat.node.matrix);
        let tipDepth = waterY(bladeTip.x, bladeTip.z) - bladeTip.y;
        const heelDepth = waterY(bladeHeel.x, bladeHeel.z) - bladeHeel.y;
        for (let i = 2; i < bladeAnchors.length; i++) {
          bladeEdge.copy(bladeAnchors[i]).applyMatrix4(handle.matrix).applyMatrix4(boat.node.matrix);
          const edgeDepth = waterY(bladeEdge.x, bladeEdge.z) - bladeEdge.y;
          if (edgeDepth > tipDepth) { tipDepth = edgeDepth; bladeTip.copy(bladeEdge); }
        }
        const depth = Math.max(tipDepth, heelDepth);
        const wet = depth > (bladeIn ? -.012 : .006) && Math.abs(bladeLocal.x) > BOAT.beam / 2;
        const sweep = bladeTracked ? (previousBladeZ - bladeLocal.z) / dt : 0;
        previousBladeZ = bladeLocal.z;
        bladeTracked = true;
        contact.wet = wet;
        const load = clamp(depth / .11, 0, 1) * clamp(sweep * reverse / .65, 0, 1);
        if (wet || bladeIn) {
          waterPoint.copy(bladeTip).lerp(bladeHeel, clamp(tipDepth / (tipDepth - heelDepth || 1), 0, 1));
          if (wet !== bladeIn) {
            const energy = clamp(.45 + Math.abs(sweep) * .36, .45, 1);
            water?.addRing(waterPoint.x, waterPoint.z, wet ? 1.1 + energy * .35 : .65 + energy * .22);
            dragClock = 0;
            splashAge = 0;
            splashEnergy = energy * (wet ? 1 : .58);
            splashTravel.set(-Math.sin(boat.yaw) * sweep, 0, -Math.cos(boat.yaw) * sweep).clampLength(0, 2.8);
            droplets.position.set(waterPoint.x, waterY(waterPoint.x, waterPoint.z) + .018, waterPoint.z);
          } else if ((dragClock += dt) > .145 && load > .12) {
            dragClock = 0;
            water?.addRing(waterPoint.x, waterPoint.z, .36 + .62 * load);
          }
        }
        bladeIn = wet;
        if (wet) contact.load = load;
      } else bladeIn = bladeTracked = false;
      splashAge += dt;
      droplets.visible = splashAge < .36;
      if (droplets.visible) {
        const at = droplets.geometry.attributes.position, k = splashAge;
        for (let i = 0; i < at.count; i++) {
          const a = i * 2.39996, r = (.5 + .45 * ((i * 7) % 5) / 4) * k * splashEnergy;
          const y = Math.max(0, k * (1.2 + .14 * (i % 6)) * splashEnergy - 4.9 * k * k);
          at.setXYZ(i, Math.cos(a) * r * 1.5 + splashTravel.x * k * .48, y, Math.sin(a) * r + splashTravel.z * k * .48);
        }
        at.needsUpdate = true;
        droplets.material.opacity = .85 * splashEnergy * (1 - k / .36);
      }
    }

    function tickBoat(dt, ctx) {
      const { hero } = ctx;
      if (!driveBoat.active && pendingBoard) board(ctx);
      if (!driveBoat.active && pendingBoard && !boardable(hero.position)) pendingBoard = false;
      const stick = stage.testStick ? stage.testStick(boat) : ctx.boatStick;
      const manual = Math.hypot(stick?.st || 0, stick?.fw || 0) > .29;
      if (driveBoat.state === 'dock' && manual) driveBoat.enter('idle');
      if (driveBoat.steering && dockRequest && !manual) {
        berth = findBerth();
        if (berth) driveBoat.enter('dock');
      }
      dockRequest = false;
      driveBoat.tick(dt, stick);
      driveBoat.propel(dt, contact);
      if (driveBoat.state === 'dock') dock(dt);
      dockCheck -= dt;
      if (!driveBoat.steering) { dockOffer = false; dockCheck = 0; }
      else if (dockCheck <= 0) { dockOffer = !!findBerth(); dockCheck = .16; }
      const view = driveBoat.view(), state = driveBoat.state, time = driveBoat.time;
      const wave = performance.now() * .001;
      // buoyancy: the hull rides the drawn surface (the water's own swell, same clock): heave from the mean
      // of four hull points, pitch from bow and stern, roll from the two sides; a light breathing on top
      const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw), hl = BOAT.length * .4, hb = BOAT.beam * .45;
      const yBow = waterY(boat.x + fx * hl, boat.z + fz * hl), yStern = waterY(boat.x - fx * hl, boat.z - fz * hl);
      const yRight = waterY(boat.x + fz * hb, boat.z - fx * hb), yLeft = waterY(boat.x - fz * hb, boat.z + fx * hb);
      const k = Boat.blend(dt, 8);
      const underway = state === 'idle' || state === 'row';
      float.free += ((underway ? 1 : .16) - float.free) * k;
      float.heave += ((yBow + yStern + yRight + yLeft) / 4 - float.heave) * k;
      const strokeLoad = state === 'row' ? contact.load : 0;
      float.pitch += (-Math.atan2(yBow - yStern, 2 * hl) - .014 * strokeLoad * view.reverse - float.pitch) * k;
      float.roll += (Math.atan2(yRight - yLeft, 2 * hb) - .024 * strokeLoad * view.side - float.roll) * k;
      boat.node.position.set(boat.x, -.10 + (float.heave + Math.sin(wave * 1.6) * .012) * float.free, boat.z);
      boat.node.rotation.set((float.pitch + Math.sin(wave * 1.3) * .008) * float.free, boat.yaw,
        (float.roll + Math.sin(wave * 1.75) * .016) * float.free - view.turn * .048, 'YXZ');
      boat.node.updateWorldMatrix(true, false);
      if (!driveBoat.active) { ripplesAt(dt, false); return; }

      const handleTime = state === 'pickup' ? time : state === 'stow' ? Boat.HANDLE_SECONDS - time
        : state === 'idle' || state === 'row' || state === 'dock' ? Boat.HANDLE_SECONDS : 0;
      const carry = Boat.ease((handleTime - .1) / (Boat.HANDLE_SECONDS - .1));
      const hold = Boat.ease(handleTime / .20);
      const seated = state === 'sit' ? Boat.ease(time / Boat.SIT_SECONDS)
        : state === 'stand' ? 1 - Boat.ease(time / Boat.STAND_SECONDS)
        : state === 'board' || state === 'exit' ? 0 : 1;
      boat.node.localToWorld(seatWorld.set(0, .55, seat.z));
      boat.node.localToWorld(standWorld.set(0, .55, STAND_Z));
      const facing = boat.yaw + yaw0;
      let bodyYaw = facing;
      cameraFocus.copy(seatWorld);
      pins.l.weight = pins.r.weight = 0;
      if (state === 'board') {
        const t = time / Boat.BOARD_SECONDS;
        const { cross, lift } = Boat.transfer(t, true);
        hero.position.copy(from).lerp(shore, Boat.smoothStep(t / .25)).lerp(standWorld, cross);
        hero.position.y += lift;
        bodyYaw = fromYaw + Boat.angle(boardYaw - fromYaw) * Boat.smoothStep(t / .36);
        bodyYaw += Boat.angle(facing - boardYaw) * Boat.smoothStep((t - .56) / .44);
        transitionDirection.set(Math.sin(boardYaw), 0, Math.cos(boardYaw));
        pins.r.point.copy(shore).addScaledVector(transitionDirection, -.15).y += .145;
        pins.r.heading.copy(transitionDirection);
        pins.r.weight = Boat.ease((t - .18) / .16) * (1 - Boat.ease((t - .42) / .19));
        cameraFocus.lerp(hero.position, 1 - Boat.smoothStep(t));
      } else if (state === 'exit') {
        const t = clamp(time / Boat.EXIT_SECONDS, 0, 1);
        const { cross, lift } = Boat.transfer(t, false);
        hero.position.copy(standWorld).lerp(shore, cross);
        hero.position.y += lift;
        const away = Math.atan2(shore.x - standWorld.x, shore.z - standWorld.z);
        bodyYaw = facing + Boat.angle(away - facing) * Boat.smoothStep(t / .31);
        transitionDirection.set(Math.sin(away), 0, Math.cos(away));
        pins.l.point.copy(shore).addScaledVector(transitionDirection, .13).y += .145;
        pins.l.heading.copy(transitionDirection);
        pins.l.weight = Boat.ease((t - .68) / .20) * (1 - Boat.ease((t - .89) / .11));
        cameraFocus.lerp(hero.position, Boat.smoothStep(t));
        if (t >= 1) {
          boat.docked = mooring.id;
          ripplesAt(dt, false);
          ctx.setBoatFacing?.(bodyYaw, facing);
          driveBoat.reset();
          return;
        }
      } else {
        hero.position.copy(standWorld).lerp(seatWorld, seated);
        if (state === 'sit' || state === 'stand') {
          boat.node.getWorldDirection(vesselForward);
          for (const [side, sign] of [['l', 1], ['r', -1]]) {
            const pin = pins[side];
            boat.node.localToWorld(pin.point.set(.22 * sign, .68, seat.z + .44));
            pin.heading.copy(vesselForward);
            pin.weight = 1 - seated;
          }
        }
      }

      (ctx.setBoatFacing || ctx.setFacing)(bodyYaw, facing);
      hero.rotation.y = bodyYaw;
      hero.updateWorldMatrix(true, true);
      pose?.apply({ state, time, vessel: boat.node, oar: boat.handle, rest: oarRest, restRotation: oarRestRotation,
        view, seated, pins, carry, hold, seat, bladeSurface: waterY(boat.x + fx * seat.z, boat.z + fz * seat.z) - boat.node.position.y });
      ripplesAt(dt, state === 'row', view.reverse);
    }

    // ---------------------------------------------------------------- water field (bed + flow, 4 m)
    // The bed is the ground the sectors show (a district's sculpted surface where there is one), so the
    // water's depth, shoreline and absorption agree with the drawn banks; the flow follows the nearest channel
    // (downstream along the course), faster in the narrows, still at the banks and in the basins' margins.
    function flowAt(x, z, out) {
      const r = riverAt(x, z);
      out[0] = out[1] = 0;
      if (r.seg < 0 || r.sd > 0) return out;
      const [a, b] = SEG[r.seg], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      const speed = clamp(30 / Math.max(r.hw, 1), 0.2, 0.85) * sstep(0, Math.max(6, r.hw * 0.45), -r.sd);
      out[0] = dx / l * speed; out[1] = dz / l * speed;
      return out;
    }
    async function bakeWaterField() {
      const n = NX * NZ, bed = new Float32Array(n), fx = new Float32Array(n), fz = new Float32Array(n), f = [0, 0];
      for (let j = 0; j < NZ; j++) {
        const z = -j * WORLD.cell;
        for (let i = 0; i < NX; i++) {
          const x = WORLD.minX + i * WORLD.cell, k = j * NX + i;
          let h = visGrid.h[k];
          if (detail) { const d = detailY(x, z); if (d !== null) h = d; }
          bed[k] = h;
          if (h < 1.5) { flowAt(x, z, f); fx[k] = f[0]; fz[k] = f[1]; }
        }
        if (j % 60 === 59) await new Promise(r => setTimeout(r, 0));
      }
      // the rock and the ruins standing in the water (districts): their contact with the surface
      const contact = new Float32Array(n);
      for (const d of districts) for (const c of (d.waterContacts ? d.waterContacts() : [])) {
        const reach = c.r + 6, i0 = Math.max(0, Math.floor((c.x - reach - WORLD.minX) / WORLD.cell)), i1 = Math.min(NX - 1, Math.ceil((c.x + reach - WORLD.minX) / WORLD.cell));
        const j0 = Math.max(0, Math.floor(-(c.z + reach) / WORLD.cell)), j1 = Math.min(NZ - 1, Math.ceil(-(c.z - reach) / WORLD.cell));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const v = 1 - sstep(c.r * 0.75, c.r + 5, Math.hypot(WORLD.minX + i * WORLD.cell - c.x, -j * WORLD.cell - c.z)), k = j * NX + i;
          if (v > contact[k]) contact[k] = v;
        }
      }
      water.setField(bed, fx, fz, { minX: WORLD.minX, cell: WORLD.cell, nx: NX, nz: NZ }, contact);
    }

    // ---------------------------------------------------------------- stage interface (stage space)
    const local = { x: 0, y: 0, z: 0 };
    function loc(x, z, y) { const [lx, lz] = toLocal(x, z); local.x = lx; local.z = lz; local.y = y - oy(); return local; }
    let readyState = 'idle', renderer = null, envScene = null, sky = null, shadowCtl = null, valleyLook = null, u4Look = null;
    let retired = !!opts.sealed, outsideReleased = false, loadGanzir = null, ganzirRetry = 0;
    const [sillX,sillY,sillZ] = PLAN.landmarks.palace.entrance;
    let revealOpen = false, transitActive = false;
    if (retired && !opts.developer) {
      try { const saved=JSON.parse(root.localStorage.getItem(Ganzir.SAVE)); revealOpen=saved?.throneOpen===true; transitActive=saved?.transitActive===true; }
      catch (_) { /* Older or unavailable saves keep the partition closed. */ }
    }
    const palace = Ganzir.create(T,{ x:sillX,y:sillY,z:sillZ,yaw:PLAN.landmarks.palace.yaw },{
      parent:rootNode,developer:opts.developer,sealed:retired,revealOpen,transitActive,retired:()=>retired,
      onTransitActive() {
        // U8: the machine stays awake on the real save; developer sessions do not write it.
        if (opts.developer || !retired) return;
        try {
          const saved=JSON.parse(root.localStorage.getItem(Ganzir.SAVE)||'{}')||{};
          root.localStorage.setItem(Ganzir.SAVE,JSON.stringify({ ...saved, sealed:true, throneOpen:true, transitActive:true }));
        } catch (error) { console.warn('[Ganzir] Unable to save the transit machine',error); }
      },
      onReveal() {
        if (!retired) return;
        try { root.localStorage.setItem(Ganzir.SAVE,JSON.stringify({ sealed:true, throneOpen:true })); }
        catch (error) { console.warn('[Ganzir] Unable to save the throne passage',error); }
      },
      enablePortalClipping() { if (renderer) renderer.localClippingEnabled=true; },
      onSeal() {
        // Developer traversal must leave other test areas available.
        if (opts.developer) return;
        try { root.localStorage.setItem(Ganzir.SAVE,JSON.stringify({ sealed:true })); }
        catch (error) { console.warn('[Ganzir] Unable to persist the palace checkpoint',error); }
        retired=true;
        releaseOutside();
      },
      loadHall: () => root.SinGanzirHall.load(T,renderer),
      loadTransit: () => root.SinGanzirTransit.load(T,renderer),
      async loadExterior() {
        const decoder = await root.SinIrkallaAssets.decoder();
        const path = 'assets/irkalla/u7/ganzir.glb';
        const { scene } = await new T.GLTFLoader().setMeshoptDecoder(decoder).loadAsync(root.__sinAsset ? root.__sinAsset(path) : path);
        return { scene };
      },
      releaseExterior(asset) {
        const resources = root.SinR3SealedZone;
        resources.release(resources.resources([asset.scene]),resources.resources([]));
      }
    });
    function readyGanzir() {
      if (!loadGanzir) loadGanzir = palace.ready().catch(error => {
        loadGanzir = null;
        ganzirRetry = performance.now()+4000;
        throw error;
      });
      return loadGanzir;
    }
    function palaceNear(x,z) { return Math.hypot(x-sillX,z-sillZ)<260; }
    function stepFloor(x,z,y) {
      const p = palace.floorAt(x,z);
      if (p) return { ...p,platform:true };
      if (retired) return { y,platform:true };
      return surfaceAt(grid,x,z,y);
    }
    const palaceCeiling = (x,z) => palace.ceilingAt(x,z) + oy();
    function updateDistricts(x, z) {
      for (const d of districts) d.update(x, z);
      const dusk = u4Look?.district.lightWeight(x,z) || 0;
      materials.terrain.userData.uniforms?.irkU4View && (materials.terrain.userData.uniforms.irkU4View.value = dusk);
      if (dusk) {
        valleyLook?.set(0);
        u4Look.set(dusk);
      } else {
        u4Look?.set(0);
        if (valleyLook) valleyLook.set(valleyLook.district.valleyLight(x,z));
      }
    }
    let outsideLight = null;
    const hiddenOutside = new Map();
    function viewGanzir(x,z,camera) {
      const look = palace.view(x,z,camera);
      // The authored ziggurat is shallower than the interior. The opaque
      // entrance, then the vestibule, separate the render sets at the sill.
      if (look.occlude && !retired) {
        for (const child of rootNode.children) if (child !== palace.node) {
          if (!hiddenOutside.has(child)) hiddenOutside.set(child,child.visible);
          child.visible = false;
        }
      } else if (hiddenOutside.size) {
        for (const [child,visible] of hiddenOutside) if (child.parent===rootNode) child.visible=visible;
        hiddenOutside.clear();
      }
      if (!envScene) return look;
      if (look.inside) {
        const lights = (rootNode.parent?.children || []).filter(l=>l.isHemisphereLight||l.isDirectionalLight);
        if (!outsideLight) outsideLight = { env:envScene.environmentIntensity, lights:lights.map(l=>[l,l.intensity]) };
        envScene.environmentIntensity=.08;
        for (const l of lights) l.intensity=l.isHemisphereLight?.64:.16;
      } else if (outsideLight) {
        envScene.environmentIntensity=outsideLight.env;
        for (const [light,intensity] of outsideLight.lights) light.intensity=intensity;
        outsideLight=null;
      }
      return look;
    }
    const focusV = new T.Vector3();
    const districts = [];
    let districtCameraBoxes=[], cameraBoundsCount=-1, cameraBounds;
    const cameraWorldIndex = root.SinCamera?.boxIndex(14);
    function makeCameraBounds() {
      // Keep the oriented shape for contact. Rotating an intermediate AABB
      // expands a narrow oblique wall into the spaces next to it.
      const c = cosY, s = sinY;
      return b=>{
        const bc = c*b.c-s*b.s, bs = s*b.c+c*b.s;
        const [sx,sy,sz]=toStage(b.cx,b.y0,b.cz);
        const cx=stageOrigin.x+sx, cz=stageOrigin.z+sz;
        const wx=Math.abs(bc)*b.hx+Math.abs(bs)*b.hz, wz=Math.abs(bs)*b.hx+Math.abs(bc)*b.hz;
        return {cameraOBB:true,cx,cz,c:bc,s:bs,hx:b.hx,hz:b.hz,tag:b.tag,
          minx:cx-wx,maxx:cx+wx,miny:stageOrigin.y+sy,maxy:stageOrigin.y+sy+b.y1-b.y0,minz:cz-wz,maxz:cz+wz};
      };
    }
    const stage = {
      root: rootNode, world: WORLD, plan: PLAN, stats, boat, grid, chapter: 'irkalla',
      budget: Object.freeze({ geometryBytes: BUDGET.bytes, lod0: BUDGET.lod0, lod1: BUDGET.lod1, memoryCapMB: 650 }),
      cost: stats,
      spawn: null, palace, outsideReleased: () => outsideReleased,
      toStage, toLocal,
      local: (x, y, z) => { const l = loc(x, z, y); return [l.x, l.y, l.z]; },
      nearFloor(x, z, y) {
        const l = loc(x, z, y);
        if (boat.sailing) {
          const d = Math.hypot(l.x - boat.x, l.z - boat.z);
          if (d < 2) return { y: 0.55 + oy(), ceiling: Infinity };
        }
        if (readyState !== 'ready' && grid.rows < NZ) return { y: l.y + oy(), ceiling: Infinity };
        const s = stepFloor(l.x,l.z,l.y);
        return { y:s.y+oy(),ceiling:palaceCeiling(l.x,l.z),steps:!!s.steps };
      },
      blocks(x, z, y, px, pz, radius) {
        if (boat.sailing) return true;
        const [lx, lz] = toLocal(x, z), [qx, qz] = toLocal(px, pz);
        const from = palace.floorAt(qx,qz), dest = palace.floorAt(lx,lz);
        let why;
        if (retired || from || dest) {
          const floor = stepFloor(lx,lz,y-oy()).y;
          const old = stepFloor(qx,qz,y-oy()).y;
          why = Math.abs(floor-old)>MAX_STEP ? 'step' : palace.blocks(lx,floor,lz,radius,y-oy()) ? 'solid' : null;
        } else {
          why = blocked(grid,lx,lz,qx,qz,y-oy(),radius) || (palace.blocks(lx,y-oy(),lz,radius) ? 'solid' : null);
        }
        stage.lastBlock = why;
        return !!why;
      },
      approachFraming(x,z) {
        const U4 = root.SinIrkallaU4;
        if (!U4) return 0;
        const [lx,lz] = toLocal(x-stageOrigin.x,z-stageOrigin.z);
        const [u,v] = U4.local(ANCHOR.U4,lx,lz);
        return (1-sstep(4,13,Math.abs(u))) * sstep(-68,-51,v) * (1-sstep(-22,-6,v));
      },
      transitFraming(x,z,yaw) {
        const [lx,lz]=toLocal(x-stageOrigin.x,z-stageOrigin.z);
        return palace.transitFraming(lx,lz,yaw-yaw0);
      },
      cameraSurfaceAt(x, z) {
        const [lx, lz] = toLocal(x, z);
        const p = palace.floorAt(lx,lz);
        if (p || retired) return { y:(p?.y ?? sillY)+oy(),ceiling:palaceCeiling(lx,lz) };
        const dy = detail ? detailY(lx, lz) : null;
        return { y: Math.max(sampleGrid(grid, lx, lz), dy !== null ? dy : sampleGrid(visGrid, lx, lz), grid.u4Floor?.(lx,lz) ?? -Infinity) + oy(), ceiling: palaceCeiling(lx,lz) };   // the camera stays out of the visible rock
      },
      cameraBoxesAt(x, z, feet, reach = 9, out = []) {
        if (!cameraBounds) cameraBounds = makeCameraBounds();
        const [lx, lz] = toLocal(x, z);
        if (!retired) {
          const count = SOLID_SETS.reduce((n,set)=>n+set.length,DISTRICT_SOLIDS.length);
          if (cameraBoundsCount !== count) {
            districtCameraBoxes = SOLID_SETS.flatMap(set=>set.map(cameraBounds));
            for (const c of DISTRICT_SOLIDS) {
              // The ledges and shoreline rocks are solid; small debris and
              // vegetation should never pull the lens off the player.
              if(c.r >= .68 && c.y1-c.y0 >= .95)
                districtCameraBoxes.push(cameraBounds(obb(c.x,c.z,c.r,c.r,0,c.y0,c.y1,'shore rock')));
            }
            cameraBoundsCount=count;
          }
          if (cameraWorldIndex) cameraWorldIndex(districtCameraBoxes,x+stageOrigin.x,z+stageOrigin.z,reach,out);
          else out.push(...districtCameraBoxes);
        } else if(districtCameraBoxes.length) {
          districtCameraBoxes=[];
          cameraBoundsCount=-1;
        }
        for(const b of palace.worldBoxes(lx,lz)){
          if(Math.abs(b.cx-lx)<=b.hx+b.hz+reach && Math.abs(b.cz-lz)<=b.hx+b.hz+reach)out.push(cameraBounds(b));
        }
        return out;
      },
      update(x, y, z, dt = 1 / 60) {
        if (readyState !== 'ready' || retired) return;
        const [lx, lz] = toLocal(x, z);
        if (!loadGanzir && palaceNear(lx,lz) && performance.now()>=ganzirRetry) readyGanzir().catch(console.error);
        const fx = boat.sailing ? boat.x : lx, fz = boat.sailing ? boat.z : lz;
        stream(fx, fz, dt, false);
        updateDistricts(fx, fz);
      },
      // per-frame chapter tick (boat), called by the sealed-chapter loop with the game context
      tickGate(dt, ctx) {
        if (readyState !== 'ready') return;
        const p = ctx.hero.position;
        const [lx,lz] = toLocal(p.x-stageOrigin.x,p.z-stageOrigin.z);
        if (retired || palaceNear(lx,lz)) {
          palace.nextFrame(dt,lx,p.y-stageOrigin.y-oy(),lz,.38,ctx);
        }
        const cam = ctx.camera.position;
        const [vx,vz] = toLocal(cam.x-stageOrigin.x,cam.z-stageOrigin.z);
        const look = viewGanzir(vx,vz,cam);
        if (retired || look.occlude) return;
        for (const d of districts) d.frame(dt, ctx.camera);
        if (shadowCtl && ctx.hero && rootNode.parent) { rootNode.parent.worldToLocal(focusV.copy(ctx.hero.position)); shadowCtl.follow(focusV.x, focusV.y, focusV.z); }
        if (!boardHandle && ctx.fighter?.interact) {
          boardHandle = ctx.fighter.interact.register({
            kind: 'boat',
            available: boardable,
            activate: () => { pendingBoard = true; }
          });
        }
        if (ctx.hero && !motionRequest && boat.docked) {
          if (Math.hypot(lx - boat.x, lz - boat.z) < 18) preloadBoat();
        }
        water?.frame(dt, ctx.camera, ctx.hero);
        if (water) materials.terrain.userData.setTime?.(water.uniforms.uTime.value);
        tickBoat(dt, ctx);
        water?.setBoat(boat.x, boat.z, boat.yaw, boat.speed, dt, driveBoat.active);
        water?.render();                                   // the shared mirror, before the frame is drawn
      },
      boatState: () => driveBoat.state,
      boatCameraFocus: () => cameraFocus,
      boatSteering: () => driveBoat.steering,
      boatCanDock: () => dockOffer,
      requestBoatDock: () => { dockRequest = true; },
      restoreBoatPose: () => { pose?.restore(); palace.restorePose(); },
      ganzirTransit: () => palace.transitScene(),
      gateActive: () => boat.sailing,                     // Sîn's own movement is locked while sailing
      gateApproach: () => false,
      chapterCinematic: palace.revealActive,
      gateCamera: palace.frameReveal,
      preview({ show,camera }) {
        show(rootNode,true);
        if (camera) {
          const p = camera.position, [x,z] = toLocal(p.x-stageOrigin.x,p.z-stageOrigin.z);
          if (!loadGanzir && palaceNear(x,z) && performance.now()>=ganzirRetry) readyGanzir().catch(console.error);
          viewGanzir(x,z,p);
          for (const d of districts) d.preview?.(camera);
        }
      },
      // test lighting only: the cavern sky of Irkalla, distance fog to the horizon ring
      // until the kingdom sky has loaded (ready()), a neutral dusk; the sky then replaces it
      applyEnvironment(scene) {
        envScene = scene;
        scene.background = new T.Color(0x4a4640);
        scene.fog = new T.Fog(0x4a4640, 260, 1150);
      },
      // async: grid (sliced, while the transition is black), horizon, water, structures, first sectors
      async ready(r) {
        renderer = r || null;
        readyState = 'loading';
        const sp = opts.spawnLocal || (retired ? ganzirSpawn(0,12).irk : [0,40,-4]);
        if (retired) {
          const spawn = ganzirSpawn(0,12);
          stage.spawn = toStage(...spawn.irk);
          stage.spawnFacing = spawn.yaw + yaw0;
          await readyGanzir();
          await palace.readyHall().catch(error=>console.warn('[Ganzir hall]',error));
          releaseOutside();
          palace.view(spawn.irk[0],spawn.irk[2]);
          readyState = 'ready';
          return stats;
        }
        if (palaceNear(sp[0],sp[2])) await readyGanzir();
        const palaceDepth=palace.toLocal(sp[0],sp[2])[1];
        if(palaceDepth>=0 && palaceDepth<Ganzir.layout.PARTITION+Ganzir.layout.TRANSIT_D &&
           Math.abs(palace.toLocal(sp[0],sp[2])[0])<Ganzir.layout.HALL_W/2)
          await palace.readyHall().catch(error=>console.warn('[Ganzir hall]',error));
        if (palaceDepth >= Ganzir.layout.PARTITION) await palace.readyTransit();
        palace.view(sp[0],sp[2]);
        const t0 = performance.now();
        for (let j = 0; j < NZ; j += 25) {
          fillRows(grid, j, Math.min(NZ, j + 25));
          await new Promise(r => setTimeout(r, 0));
        }
        stats.gridMs = Math.round(performance.now() - t0);
        const Terrain = root.SinIrkallaTerrain, U4 = root.SinIrkallaU4;
        if (U4 && Terrain) U4.terrain(ANCHOR.U4,grid,root.SinIrkalla);
        // districts: their sculpted visual heights and colliders now (data), their dressing streamed by distance
        if (root.SinIrkallaU2 && Terrain) {
          districts.push(root.SinIrkallaU2.create(T, { grid, material: () => materials.terrain, root: rootNode, renderer: () => renderer }));
        }
        for (const d of districts) if (d.visual) visGrid = Object.assign({}, grid, { h: d.visual });
        // U3 Hubur River: the corridor's ground layers, rock rows, ruins and mist, on the shown surface
        if (root.SinIrkallaU3 && Terrain) {
          const u2 = districts.find(d => d.id === 'U2');
          const keepGatesClear = SevenGates?.exclusions(root.SinIrkalla);
          districts.push(root.SinIrkallaU3.create(T, { grid: visGrid, material: () => materials.terrain, root: rootNode, renderer: () => renderer,
            water: () => water, surface: riverSurface, avoid: u2 ? u2.comp.photo : [],
            excludes: (x,z,pad) => U4?.exclusion(ANCHOR.U4,x,z,pad) || keepGatesClear?.(x,z,pad),
            scanRange: U4 && ((x,z) => lerp(2400,110,U4.lightWeight(ANCHOR.U4,x,z))) }));
        }
        if (U4 && visGrid.h !== grid.h) for (let j=0;j<NZ;j++) for (let i=0;i<NX;i++) {
          const x = WORLD.minX + i * WORLD.cell, z = -j * WORLD.cell;
          if (U4.exclusion(ANCHOR.U4,x,z)) visGrid.h[j*NX+i] = grid.h[j*NX+i];
        }
        // the shared terrain material: one kingdom normal texture from the shown surface (all LODs lit alike)
        if (Terrain) {
          materials.terrain.dispose();
          materials.terrain = Terrain.createMaterial(T, { normals: Terrain.normalTexture(T, visGrid, WORLD.cell, WORLD.minX), rootRotation: yaw0 });
          // a sculpted district: its surface at 2 m, cached heights (sectors) and normals (all LODs)
          const sculpted = districts.find(d => d.visualHeight);
          if (sculpted) {
            const t1 = performance.now(), r = sculpted.visualRect, cell = 2;
            const dn = Terrain.detailNormalTexture(T, sculpted.visualHeight, [r.x0, r.z0, r.x1 - r.x0, r.z0 - r.z1], cell);
            detail = { hs: dn.heights, cell, x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1,
              nx: Math.round((r.x1 - r.x0) / cell) + 1, nz: Math.round((r.z0 - r.z1) / cell) + 1 };
            materials.terrain.userData.setDetailNormals(dn.texture, dn.rect);
            stats.detailMs = Math.round(performance.now() - t1);
            await new Promise(res => setTimeout(res, 0));
          }
        }
        let u4 = null;
        if (U4 && Terrain) {
          u4 = U4.create(T,{ grid,material:()=>materials.terrain,root:rootNode,renderer:()=>renderer });
          U4_BOXES.push(...u4.boxes);
          grid.u4Floor = u4.floorAt;
          districts.push(u4);
        }
        const u5 = SevenGates?.create(T,{grid,material:()=>materials.terrain,root:rootNode,renderer:()=>renderer});
        if (u5) {
          U5_BOXES.push(...u5.boxes);
          grid.u5LeafHit = u5.hits;
          districts.push(u5);
        }
        // U6 Judgment Dais: its colliders are in the plan; the dressing streams by distance
        const u6 = Judgment?.create(T,{grid,visual:()=>visGrid,root:rootNode,renderer:()=>renderer,material:()=>materials.terrain});
        if (u6) { U6_BOXES.push(...u6.boxes); districts.push(u6); }
        // the kingdom sky (shared by every Irkalla area) and the light it implies
        const Atmos = root.SinIrkallaAtmosphere;
        if (Atmos && renderer && envScene) {
          try {
            sky = await Atmos.load(T, renderer);
            if (readyState === 'disposed') { Atmos.dispose(sky); sky = null; return stats; }
            stats.atmosphere = Atmos.apply(T, envScene, rootNode.parent || rootNode, sky);
            if (materials.terrain.userData.uniforms) materials.terrain.userData.uniforms.irkGreybox.value = Atmos.GREYBOX_EXPOSURE;
            // the greybox structures and the water keep their test-light exposure too (colour only)
            for (const [k, m] of Object.entries(materials)) if (k !== 'terrain' && m.color) m.color.multiplyScalar(Atmos.GREYBOX_EXPOSURE);
            shadowCtl = Atmos.shadows(T, renderer, rootNode.parent || rootNode, sky);
            stats.shadowMap = shadowCtl ? shadowCtl.size : 0;
            if (u4) {
              const [x,z] = u4.viewDirection;
              const heading = new T.Vector3(x,0,z).applyQuaternion(rootNode.getWorldQuaternion(new T.Quaternion()));
              u4Look = { district:u4,...Atmos.valleyLook(T,envScene,rootNode.parent || rootNode,sky,heading,shadowCtl,'u4') };
            }
            const valley = districts.find(d => d.valleyLight);
            if (valley) {
              const [dx, dz] = valley.viewDirection;
              const heading = new T.Vector3(dx, 0, dz).applyQuaternion(rootNode.getWorldQuaternion(new T.Quaternion()));
              valleyLook = { district: valley, ...Atmos.valleyLook(T, envScene, rootNode.parent || rootNode, sky, heading, shadowCtl) };
            }
          } catch (err) { stats.atmosphereError = String(err && err.message || err); console.error('[Irkalla sky]', err); }
        }
        const ring = buildRing(); ring.receiveShadow = true; groups.terrain.add(ring);
        // the Hubur: the custom river surface (irkalla-water.js); the flat plane only if the module is absent
        let waterMaps = null;
        if (root.SinIrkallaWater && renderer) {
          water = root.SinIrkallaWater.create(T, { renderer, rootNode });
          stage.water = water;
          waterMaps = water.ready();
          const t1 = performance.now();
          await bakeWaterField();
          stats.waterFieldMs = Math.round(performance.now() - t1);
          if (readyState === 'disposed') return stats;
          water.setEnvironment(envScene, sky);
          groups.water.add(water.mesh);
        } else groups.water.add(buildWater());
        const asset = name => root.__sinAsset ? root.__sinAsset(name) : encodeURI(name);
        const [boatModel, dockMap] = await Promise.all([
          new T.GLTFLoader().loadAsync(asset('assets/irkalla/boat.glb')),
          new T.TextureLoader().loadAsync(asset('assets/خامات المرسى.JPG')),
          waterMaps
        ]);
        // the terrain under and along the water: the ripple map for the refraction and the caustics, the wet shore
        if (water && materials.terrain.userData.setWater) {
          const wet = new T.Color(water.colours.shore);
          materials.terrain.userData.setWater({ map: water.uniforms.uRipple.value, wet: [wet.r, wet.g, wet.b].map(c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)) });
        }
        if (readyState === 'disposed') {
          const textures = new Set();
          boatModel.scene.traverse(o => { if (!o.isMesh) return; o.geometry.dispose();
            for (const texture of Object.values(o.material)) if (texture?.isTexture) textures.add(texture);
            o.material.dispose(); });
          textures.forEach(t => t.dispose()); dockMap.dispose();
          return stats;
        }
        dockMap.colorSpace = T.SRGBColorSpace;
        dockMap.anisotropy = 4;
        materials.dock.map = dockMap;
        buildStructures(); buildBoat(boatModel.scene);
        // the coarse level of every sector (HLOD horizon), then the occupied surroundings at full detail
        for (const s of sectors) ensure(s, 2);
        readyState = 'ready';
        // arrival: the area's own spawn (direct entry) or the threshold (the crossing keeps Sîn's own place)
        stage.spawn = toStage(sp[0],stepFloor(sp[0],sp[2],sp[1]+.3).y,sp[2]);
        stage.spawnFacing = (opts.spawnYaw ?? Math.PI) + yaw0;
        stream(sp[0], sp[2], 0, true);
        updateDistricts(sp[0], sp[2]);
        if (u4 && U4.within(ANCHOR.U4,sp[0],sp[2])) await u4.ready();
        if (u5 && u5.distance(sp[0],sp[2]) < 130) await u5.ready();
        shadowCtl?.follow(...stage.spawn);                // stage space = the envelope's local space
        rootNode.updateMatrixWorld(true);
        return stats;
      },
      // place Sîn at a local point (developer entry / tests)
      place(hero, setFacing, irk, yaw = 0) {
        if (driveBoat.active) {
          pose?.restore();
          resetBoatAtStart();
          driveBoat.reset();
        }
        pendingBoard = false;
        const [wx, wy, wz] = toStage(irk[0], irk[1], irk[2]);
        const s = stepFloor(irk[0],irk[2],irk[1]+.3);
        if (opts.developer && !palace.floorAt(irk[0],irk[2])) palace.resetEntrance();
        hero.position.set(stageOrigin.x + wx, stageOrigin.y + s.y + oy(), stageOrigin.z + wz);
        setFacing(yaw + yaw0);
        if (!retired) {
          stream(irk[0],irk[2],0,true);
          updateDistricts(irk[0],irk[2]);
        }
        palace.view(irk[0],irk[2]);
        shadowCtl?.follow(wx, s.y + oy(), wz);
      },
      setBoat(x, z, yaw) { boat.x = x; boat.z = z; boat.yaw = yaw; boat.node.position.set(x, 0, z); boat.node.rotation.y = yaw; },
      dispose() {
        readyState = 'disposed';
        releaseOutside();
        palace.dispose();
        if (root.SinIrkalla.active === stage) root.SinIrkalla.active = null;
      },
      settled: () => Promise.all(districts.map(d => d.ready())).then(() => 'ready'),
      state: () => readyState,
      testStick: null,                                   // test drivers only: () => boat-local { fw, st }
      districts: () => districts,
      visualGrid: () => visGrid,
      sky: () => sky && { meta: sky.meta, sun: sky.sun.toArray(), applied: stats.atmosphere },
      sectorsInfo: () => sectors.map(s => ({ si: s.si, sj: s.sj, show: s.show, want: s.want, built: s.mesh.map(Boolean) }))
    };
    function releaseOutside() {
      if (outsideReleased) return;
      outsideReleased=true;
      hiddenOutside.clear();
      outsideLight=null;
      palace.releaseShell();
      boardHandle?.(); boardHandle = null;
      pose?.restore(); pose = null; motion = null;
      water?.dispose(); water = null; stage.water = null;
      materials.terrain.userData.setWater?.(null);
      valleyLook?.dispose(); valleyLook = null;
      u4Look?.dispose(); u4Look = null;
      for (const d of districts) d.dispose();
      districts.length = 0; clearSolids();
      const resourceOwner = root.SinR3SealedZone;
      const discarded = resourceOwner.resources(Object.values(groups));
      resourceOwner.release(discarded,resourceOwner.resources([palace.node]));
      for (const g of Object.values(groups)) { g.removeFromParent(); g.clear(); }
      for (const sector of sectors) { sector.mesh.fill(null); sector.show=-1; }
      stats.resident={0:0,1:0,2:0};
      stats.geometryBytes=0;
      boat.node=boat.handle=droplets=null;
      motionRequest=null;
      grid.u4Floor=grid.u5LeafHit=null;
      materials.terrain.userData.disposeOwn?.();
      materials.dock.map=null;
      boatMaterial=null;
      for (const m of Object.values(materials)) m.dispose();
      shadowCtl?.restore(); shadowCtl = null;
      if (sky) {
        if (envScene) {
          if (envScene.background === sky.texture) { envScene.background = null; envScene.backgroundRotation.set(0, 0, 0); }
          if (envScene.environment === sky.env.texture) { envScene.environment = null; envScene.environmentRotation.set(0, 0, 0); }
        }
        root.SinIrkallaAtmosphere.dispose(sky); sky = null;
      }
      root.SinIrkallaAtmosphere?.disposeLoader();
      grid.h = new Float32Array(0); visGrid = grid; detail = null;

      if (envScene && retired) {
        envScene.background = new T.Color(0x15111a);
        envScene.fog = null;
        const envelope = rootNode.parent;
        for (const light of envelope?.children || []) {
          if (light.isHemisphereLight) {
            light.color.setHex(0xe6cfc8); light.groundColor.setHex(0x48425b); light.intensity=1.2;
          }
          if (light.isDirectionalLight) {
            light.color.setHex(0xffe1b6); light.intensity=.49; light.castShadow=false;
          }
        }
        renderer?.renderLists?.dispose();
        root.SinProcessMemory?.purgeOrphanTextures(renderer,envScene);
        T.Cache.clear();
      }
    }
    root.SinIrkalla.active = stage;
    return stage;
  }

  // ============================================================================ measurements (plan report)
  function measure() {
    const width = s => s.hw * 2;
    const last = GUIDE0 + RIVER_GUIDE.length - 1;
    const widths = arr => arr.map(width);
    // the sailing distance between the main moorings: along the route, from the route point nearest each deck tip
    const along = m => ROUTE.reduce((best, p) => Math.hypot(p.x - m.tip[0], p.z - m.tip[1]) < best.d ? { d: Math.hypot(p.x - m.tip[0], p.z - m.tip[1]), s: p.s } : best, { d: Infinity, s: 0 }).s;
    const [A, E] = ['A', 'E'].map(id => PLAN.landmarks.moorings.find(m => m.id === id));
    const outlet = MAIN.filter(p => p.u >= last + 1 && p.x > WORLD.minX && p.z > WORLD.minZ);
    return {
      routeLength: +routeLength.toFixed(1),
      sailingAE: +(along(E) - along(A)).toFixed(1),
      mainCourseLength: +(MAIN[MAIN.length - 1].s).toFixed(1),
      widths: {
        main: [Math.min(...widths(ROUTE)), Math.max(...widths(ROUTE))],
        outlet: [Math.min(...widths(outlet)), Math.max(...widths(outlet))],
        basins: BASINS.map(b => [b.id, 2 * Math.min(...b.r), 2 * Math.max(...b.r)])
      },
      depth: [Math.min(...MAIN.map(p => p.d)), Math.max(...MAIN.map(p => p.d))]
    };
  }

  root.SinIrkalla = { WORLD, AUTHORED, KURNUGI, ANCHOR, AUTHORED_ANCHOR, GATE, DAIS, PALACE, BOAT, MOORING_MAIN, MOORING_SUB, PATHS, ZONES,
    AUTHORED_PATHS, AUTHORED_ZONES, MASSES, BASINS, ISLANDS, TRIBS, kurnugiWeight,
    RIVER_GUIDE, MAIN, ROUTE, TRIB_COURSES, PLAN, AREAS, areaSpawn, ganzirSpawn, heightAt, landAt, waterAt, riverAt, createGrid, fillRows,
    sampleGrid, slopeGrid, surfaceAt, blocked, boatClear, solidHit, addSolids, clearSolids, opennessAt, measure, mount, MAX_SLOPE, MAX_STEP, WADE, active: null };
  if (typeof module === 'object' && module.exports) module.exports = root.SinIrkalla;
})(typeof window !== 'undefined' ? window : globalThis);
