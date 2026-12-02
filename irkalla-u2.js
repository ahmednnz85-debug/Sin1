/* Irkalla — U2 Returnless Road: environment (district of Irkalla_World).
   ---------------------------------------------------------------------------------------------
   The plan (routes, plaza, heights for walking, the Hubur and its moorings) is irkalla-world.js' and is not
   changed. This district builds what U2 looks like, after the approved reference plate:
     • mountains and cliffs: the shown surface itself is sculpted (irkalla-u2-geology.js): massifs, beds,
       fractures and serrated crests on the mountain mass only; walking keeps the plan's grid;
     • ground: six seamless PBR layers (dry cracked earth first; trodden soil on the road and the trail across
       the plaza; scree at the cliff feet and road edges; sand only in hollows and on the shores; dark strata
       and eroded sandstone on the rock), blended by slope, height, road distance and hollows through a splat
       pair over the district (irkalla-terrain.js), contact shading under every object;
     • a composed tableau, placed by hand in the frame of the reference view (REF): the half-buried colossal
       head, the inscribed tablet, the fallen jar and the bronze disc in the foreground, the lamassu relief
       against the rock on the right, a low ruined wall, a ruined arch, broken columns and a broken pier down
       the valley, rubble and fallen blocks at the feet of the cliffs; a second relief farther down the
       descent. Every entry is fixed data: no random scatter;
       relics: assets/irkalla/u2/u2-relics.glb (the uploaded pack, eight named elements, LOD0-2);
       ruins: assets/irkalla/u2/u2-ruins.glb (arch, columns, masonry rubble, stone fragments, from the
       repository's Babylonian stone sets, their own KTX2 textures untouched);
     • simplified colliders (cylinders, two per arch) registered as data at creation;
     • wind: dust specks around the camera, a few dust veils along the cliff feet;
     • streaming: everything loads within LOAD m of the district and is released past UNLOAD m (textures,
       geometry, materials disposed); the sculpted surface and the colliders are data and stay.
   Classic script; reads window.THREE / SinIrkalla when called. */
(function (root) {
  'use strict';
  const BASE = 'assets/irkalla/u2/';
  const LOAD = 1100, UNLOAD = 1450, CENTRE = [-420, -290];
  // the district rectangle (local metres): sculpting, splat and mask cover it, faded over its last 90 m
  const RECT = { x0: -930, x1: 200, z0: 80, z1: -640, cell: 4, fade: 90 };   // past the gate side: the corridor is fully inside
  // the ground layers reach on to the world's west edge (the far shore of the Hubur seen down the valley);
  // only the ground is dressed there, the sculpting stays within RECT
  const SPLAT = { x0: -1196, x1: 200, z0: 80, z1: -640, cell: 4, fade: 60 };
  const U2_PATHS = ['U2-corridor', 'U2-ridge', 'U2-descent', 'U2-spur'];
  // the lookout plaza (irkalla-world ZONES 'U2-lookout')
  const PLAZA = { c: [-322, -184], r: [70, 50], rot: -0.35 };
  // the reference view: an eye above the south-east rim of the plaza, looking down the valley of the descent
  // toward the Hubur (the valley mouth on the view axis, the ridge arriving on the right). Placements below
  // are (s: metres along the view, t: metres to its right) in this frame; the check tool renders the
  // comparison from the same eye.
  const REF = { eye: [-266, -156], eyeHeight: 6.5, look: [-604, -338], lookY: 9, fov: 53 };
  const REF_D = (() => { const l = Math.hypot(REF.look[0] - REF.eye[0], REF.look[1] - REF.eye[1]); return [(REF.look[0] - REF.eye[0]) / l, (REF.look[1] - REF.eye[1]) / l]; })();
  const refAt = (s, t) => [REF.eye[0] + REF_D[0] * s - REF_D[1] * t, REF.eye[1] + REF_D[1] * s + REF_D[0] * t];
  // Crest profiles in the lookout frame: [distance, offset, rise, flank span].
  // Separate buttress lines leave the open descent and the river notch between
  // them. The larger forms sit behind the lower headlands beside the relics.
  const CRESTS = [
    [[26,-62,5,21],[64,-71,13,32],[108,-87,24,45],[150,-101,38,48],[199,-116,17,36]],
    [[62,67,7,27],[97,77,23,37],[141,73,37,48],[181,83,30,43],[224,97,12,29]],
    [[100,-140,23,47],[142,-159,56,58],[201,-156,63,49],[273,-149,58,51],[346,-132,26,43]],
    [[183,131,33,49],[240,117,58,57],[293,105,59,52],[356,97,46,50],[407,86,19,38]],
    [[325,-102,23,37],[373,-89,55,40],[417,-78,47,40],[464,-69,53,38],[505,-65,17,29]],
    [[444,-169,30,44],[498,-142,69,50],[553,-116,61,40],[607,-95,25,36]]
  ];
  const ridges = CRESTS.map(crest => crest.map(([s, t, h, width]) => [...refAt(s, t), h, width]));
  function valleyLight(x, z) {
    const dx = x - REF.eye[0], dz = z - REF.eye[1];
    const s = dx * REF_D[0] + dz * REF_D[1], t = -dx * REF_D[1] + dz * REF_D[0];
    return sstep(-150, -35, s) * (1 - sstep(280, 465, s)) * (1 - sstep(75, 210, Math.abs(t)));
  }
  // the trodden trail across the plaza: from the ridge's arrival (right) to the valley mouth, curving right of
  // the foreground relics (ground layer only: the plaza is open ground). [x, z, -, half width]
  const TRAIL = [[-260, -172], refAt(24, 9), refAt(50, 2.5), refAt(76, -5), refAt(100, -8), [-370, -205]].map(p => [p[0], p[1], 0, 5]);

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function noise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const rnd = (k, salt) => hash(k * 7919 + 13, salt * 104729 + 7);

  // ---------------------------------------------------------------- the tableau (fixed data)
  // relics: [element, s, t, sink m, face (s, t direction the asset's front turns to), lean, roll, collider r]
  const RELICS = [
    // the foreground as in the plate: tablet at the left edge, the head behind it, jar and disc before the
    // trail, the relief at the right against the rock
    ['AssyrianHead', 13.8, -8.4, 2.35, [-0.45, 1], 0.24, -0.17, 3.0],
    ['CuneiformTablet', 10.7, -7.6, 0.58, [-1, 0.35], 0.48, 0.15, 1.3],
    ['InscribedJar', 13.5, -4.2, 0.16, [-0.55, 1], 0.12, 1.49, 1.0],
    ['BronzeDisc', 14.4, -1.2, 0.15, [-1, -0.15], 1.03, .10, 0.9],
    ['LamassuReliefA', 21, 14.5, 0.95, [-0.8, -0.65], -0.12, .08, 2.2],
    ['LamassuReliefB', 0, 0, 0.7, null, -0.05, 0, 2.0]          // down the descent: placed by DESCENT below
  ];
  // ruins: [piece, s, t, scale, sink m, face, lean, collider]
  const RUINS = [
    ['MasonryRubble', 26, 5.5, 2.1, 0.25, [-0.3, -1], 0, 2.0],     // the low wall beyond the relief
    ['DrumRubble', 34, 12, 1.15, 0.2, [-1, 0.4], 0, 2.2],
    ['ColumnShort', 57, -6, 1.35, 1.1, [1, 0], 0.03, 0.6],          // a lone stump left of the trail
    ['Arch', 61, -23, 1.95, 0.45, [-1, 0.25], 0.025, 'arch'],
    ['MasonryRubble', 80, -14, 1.3, 0.2, [-1, 1], 0, 1.3],
    ['ColumnTall', 95, -18, 1.8, 0.7, [1, 0], 0.035, 0.75],
    ['ColumnTall', 101, -14, 1.5, 2.3, [1, 0.5], -0.04, 0.65],
    ['DrumRubble', 91, -23, 1.0, 0.2, [1, -0.4], 0, 1.8],
    ['ColumnTall', 117, 7, 2.25, 3.1, [1, 0.2], 0.02, 1.0],         // the broken pier right of the road
    ['MasonryRubble', 120, 4, 1.5, 0.2, [-1, -0.5], 0, 1.5]
  ];
  // fallen blocks and rubble (instanced): [kind, s, t, scale, yaw°]
  const BLOCKS = [
    // foreground, round the head and the tablet
    ['StoneFragment', 4.2, -5.2, 1.6, 20], ['StoneFragment', 7.8, -4.4, 1.4, 75], ['StoneFragment', 14.5, -8.5, 2.0, 140], ['StoneFragment', 6.5, 4.6, 1.2, 200],
    ['StoneFragment', 12.5, 1.6, 0.6, 310], ['StoneFragment', 17.5, 4.2, 1.8, 45], ['StoneFragment', 21, 20, 1.5, 100], ['StoneFragment', 9.5, -2.6, 0.7, 260],
    ['StoneFragment', 20, -3, 0.8, 30], ['StoneFragment', 27, 1.5, 1.1, 120], ['StoneFragment', 3.5, 2.8, 0.8, 330],
    // down the plaza toward the valley
    ['StoneFragment', 46, -12, 1.4, 170], ['StoneFragment', 62, 9, 1.2, 15], ['StoneFragment', 66, -25, 2.0, 230], ['StoneFragment', 82, 13, 1.6, 300],
    ['StoneFragment', 87, -15, 1.3, 85], ['StoneFragment', 106, 3, 1.1, 130], ['StoneFragment', 112, 10, 1.8, 210], ['StoneFragment', 121, -18, 2.2, 340],
    ['StoneFragment', 33, -14, 1.6, 15], ['StoneFragment', 38, 6, 0.9, 95], ['StoneFragment', 52, 15, 1.7, 175], ['StoneFragment', 56, -16, 1.1, 255],
    ['StoneFragment', 69, 2, 0.8, 335], ['StoneFragment', 73, 17, 1.4, 55], ['StoneFragment', 84, -4, 0.9, 135], ['StoneFragment', 92, 8, 1.5, 215],
    ['StoneFragment', 99, -24, 1.8, 295], ['StoneFragment', 110, -6, 1.0, 25], ['MasonryRubble', 64, 12, 1.1, 60], ['StoneFragment', 128, 6, 1.3, 140],
    // at the feet of the cliffs, both sides (snapped onto reachable ground)
    ['Rubble', 28, -30, 2.6, 0], ['Rubble', 31, 30, 3.0, 60], ['Rubble', 50, -32, 3.2, 120], ['Rubble', 58, 30, 2.8, 200], ['Rubble', 82, -32, 3.4, 260],
    ['Rubble', 97, 28, 3.0, 320], ['Rubble', 114, -28, 2.6, 30], ['Rubble', 126, 14, 2.9, 150],
    ['Rubble', 56, -28, 2.4, 26], ['StoneFragment', 71, -29, 3.1, 120], ['Rubble', 106, 21, 2.8, 82],
    ['StoneFragment', 124, 26, 2.5, 205], ['Rubble', 141, -27, 3.0, 277]
  ];
  // farther down the descent and along the ridge: [kind, path id, vertex index, fraction to next, side (±1), extra offset m, scale]
  const ALONG = [
    ['Rubble', 'U2-corridor', 1, 0.4, 1, 2.5, 2.4], ['Rubble', 'U2-corridor', 0, 0.6, -1, 2.0, 2.0],
    ['Rubble', 'U2-ridge', 0, 0.5, 1, 3, 2.6], ['StoneFragment', 'U2-ridge', 1, 0.4, -1, 2, 1.6], ['Rubble', 'U2-ridge', 2, 0.3, -1, 3, 3.0],
    ['StoneFragment', 'U2-ridge', 2, 0.8, 1, 2, 1.4], ['Rubble', 'U2-ridge', 3, 0.5, 1, 3, 2.8],
    ['Rubble', 'U2-descent', 1, 0.5, 1, 3, 3.0], ['StoneFragment', 'U2-descent', 2, 0.3, -1, 2, 1.8], ['Rubble', 'U2-descent', 3, 0.6, -1, 3, 2.6],
    ['StoneFragment', 'U2-descent', 4, 0.2, 1, 2, 1.5], ['Rubble', 'U2-descent', 4, 0.7, 1, 3, 3.2], ['Rubble', 'U2-descent', 5, 0.5, -1, 3, 2.8],
    ['StoneFragment', 'U2-descent', 6, 0.4, 1, 2, 1.7], ['Rubble', 'U2-spur', 1, 0.5, 1, 3, 2.6], ['StoneFragment', 'U2-spur', 2, 0.5, -1, 2, 1.5]
  ];
  // the second relief: at the clearing half way down the descent, against the rock, facing up the road
  const DESCENT_RELIEF = { path: 'U2-descent', at: 3, frac: 0.15, side: 1, offset: 1.5, face: -1 };
  // The vertical slice (the quality model for the rest of U2): from the gate through the rock corridor to the
  // opening of the ridge, ≈ 115 m. Its walls are built from the rock scan kit, its
  // hero props below. The corridor's guardian relief takes the second lamassu (replacing its descent place).
  const SLICE = { line: [[0, 8], [0, -25], [-26, -48], [-70, -84]], radius: 42 };
  // [piece, x, z, scale, sink m, face (x, z), lean, roll, collider]
  const SLICE_PROPS = [
    ['MasonryRubble', -6.2, -4.5, 1.7, 0.3, [0.9, -0.4], 0, 0, 1.6],      // a fallen course at the gate's left foot
    ['ColumnTall', -27.5, -61.5, 1.55, 0.55, [0.77, 0.63], 1.5, 0.15, 'lying'],    // a fallen column beside the corridor exit
    ['DrumRubble', -22.5, -64, 0.9, 0.15, [-0.5, 0.86], 0, 0, 1.6]
  ];
  const SLICE_RELIEF = { x: 8.2, z: -15, face: [-0.86, 0.5], sink: 1.0 };
  function sliceDist(x, z) {
    let b = Infinity;
    for (let i = 0; i < SLICE.line.length - 1; i++) {
      const a = SLICE.line[i], c = SLICE.line[i + 1], dx = c[0] - a[0], dz = c[1] - a[1], l = dx * dx + dz * dz;
      const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l, 0, 1);
      b = Math.min(b, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
    }
    return b;
  }
  const inSlice = (x, z) => sliceDist(x, z) < SLICE.radius;
  // dust veils along the cliff feet (s, t, width, height)
  const VEILS = [[37, -35, 38, 7], [43, 43, 42, 8], [85, -49, 49, 9], [106, 49, 54, 10],
    [164, -60, 64, 11], [226, 50, 69, 12], [307, -54, 78, 13], [364, 52, 78, 13]];

  function compose(I, grid, reachAt) {
    const H = (x, z) => I.sampleGrid(grid, x, z);
    const paths = I.PATHS.filter(p => U2_PATHS.includes(p.id));
    const lines = [...paths.map(p => p.pts), TRAIL];
    function road(x, z) {             // distance to the nearest U2 road / trail centre line, and its half width there
      let best = Infinity, hw = 8;
      for (const pts of lines) for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
        if (d < best) { best = d; hw = a[3] + (b[3] - a[3]) * t; }
      }
      return [best, hw];
    }
    // the reference frame
    const d = REF_D, r = [-d[1], d[0]], at = refAt;
    // onto reachable ground: step the lateral offset back toward the view axis until the point is walkable
    const snap = (s, t) => { let p = at(s, t); for (let k = 0; k < 40 && !reachAt(p[0], p[1]); k++) { t -= Math.sign(t) * 0.75; p = at(s, t); } return p; };
    const dir = f => [d[0] * f[0] + r[0] * f[1], d[1] * f[0] + r[1] * f[1]];
    const yawTo = v => Math.atan2(-v[1], v[0]);          // local +X of an asset toward v
    const seat = (x, z, rad) => Math.min(H(x, z), H(x + rad, z), H(x - rad, z), H(x, z + rad), H(x, z - rad));
    const relics = [], ruins = [], blocks = [], colliders = [];
    for (const [name, s, t, sink, face, lean, roll, col] of RELICS) {
      let x, z, yaw;
      if (face) { [x, z] = snap(s, t); yaw = yawTo(dir(face)); }
      else if (name === 'LamassuReliefB') {           // the corridor's guardian, set into its east wall
        x = SLICE_RELIEF.x; z = SLICE_RELIEF.z; yaw = yawTo(SLICE_RELIEF.face);
        const y = seat(x, z, 1.2) - SLICE_RELIEF.sink;
        relics.push({ name, x, z, y, yaw, tilt: lean, roll, scale: 1, collide: col, ao: col * 2.1 });
        colliders.push({ x, z, r: col, y0: y - 2, y1: y + 8, tag: 'u2-' + name });
        continue;
      } else {
        const p = I.PATHS.find(q => q.id === DESCENT_RELIEF.path).pts, a = p[DESCENT_RELIEF.at], b = p[DESCENT_RELIEF.at + 1];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, w = a[3] + (b[3] - a[3]) * DESCENT_RELIEF.frac;
        const off = (w + DESCENT_RELIEF.offset) * DESCENT_RELIEF.side;
        x = a[0] + ux * len * DESCENT_RELIEF.frac - uz * off; z = a[1] + uz * len * DESCENT_RELIEF.frac + ux * off;
        yaw = yawTo([-ux * 0.5 + uz * DESCENT_RELIEF.side * 0.85, -uz * 0.5 - ux * DESCENT_RELIEF.side * 0.85]);
      }
      const y = seat(x, z, col * 0.8) - sink;
      relics.push({ name, x, z, y, yaw, tilt: lean, roll, scale: 1, collide: col, ao: col * 2.1 });
      colliders.push({ x, z, r: col, y0: y - 2, y1: y + 8, tag: 'u2-' + name });
    }
    for (const [name, s, t, scale, sink, face, lean, col] of RUINS) {
      const [x, z] = snap(s, t), yaw = yawTo(dir(face)), rad = (name === 'Arch' ? 3.4 : 1) * scale * 0.5;
      const y = seat(x, z, rad) - sink;
      ruins.push({ name, x, z, y, yaw, tilt: lean, scale });
      if (col === 'arch') {                            // two piers, the opening stays free
        const half = 1.42 * scale, ax = Math.cos(yaw) * half, az = -Math.sin(yaw) * half;
        for (const sg of [-1, 1]) colliders.push({ x: x + ax * sg, z: z + az * sg, r: 0.48 * scale, y0: y - 2, y1: y + 3.6 * scale, tag: 'u2-arch' });
      } else colliders.push({ x, z, r: col, y0: y - 2, y1: y + 6 * scale, tag: 'u2-ruin' });
    }
    for (const [name, x, z, scale, sink, face, lean, roll, col] of SLICE_PROPS) {
      const yaw = yawTo(face), y = seat(x, z, scale) - sink;
      ruins.push({ name, x, z, y, yaw, tilt: lean, roll, scale });
      if (col === 'lying') {                           // a lying column: three short colliders along it
        const L = 3.34 * scale, ax = Math.cos(yaw), az = -Math.sin(yaw);
        for (const f of [-0.35, 0, 0.35]) colliders.push({ x: x + ax * L * f, z: z + az * L * f, r: 0.75 * scale, y0: y - 1, y1: y + 1.4 * scale, tag: 'u2-ruin' });
      } else colliders.push({ x, z, r: col, y0: y - 2, y1: y + 4 * scale, tag: 'u2-ruin' });
    }
    const block = (kind, x, z, scale, yaw) => {
      const y = seat(x, z, scale * 0.5) - scale * (kind === 'Rubble' ? 0.2 : 0.25);
      blocks.push({ kind, x, z, y, s: scale, yaw, tint: 0.92 + rnd(blocks.length, 3) * 0.16 });
      if (scale > 1.25) colliders.push({ x, z, r: scale * (kind === 'Rubble' ? 0.5 : 0.38), y0: y - 1, y1: y + scale, tag: 'u2-rubble' });
    };
    for (const [kind, s, t, scale, yawDeg] of BLOCKS) { const [x, z] = snap(s, t); block(kind, x, z, scale, yawDeg * Math.PI / 180); }
    for (const [kind, id, i, f, side, extra, scale] of ALONG) {
      const p = I.PATHS.find(q => q.id === id).pts, a = p[i], b = p[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len, w = a[3] + (b[3] - a[3]) * f;
      const off = (w + extra) * side;
      block(kind, a[0] + ux * len * f - uz * off, a[1] + uz * len * f + ux * off, scale, (i * 97 + f * 360 + side * 40) * Math.PI / 180);
    }
    const veils = VEILS.map(([s, t, w, h]) => [...at(s, t), w, h]);
    // stones (visual only, no collider): a directed field, not a scatter. Densest at the feet of the cliffs
    // (steep visual ground within 6 m), along the road edges, in the scree patches of the open ground;
    // never on the road, never under the tableau. Fixed by position (hash), sizes 0.15–0.6 m.
    const pebbles = [], keepOff = [...relics.map(q => [q.x, q.z, q.collide + 1.5]), ...ruins.map(q => [q.x, q.z, 2.5 * q.scale]), ...blocks.map(q => [q.x, q.z, q.s])];
    const S = (x, z) => I.slopeGrid(grid, x, z);
    let bx0 = Infinity, bx1 = -Infinity, bz0 = Infinity, bz1 = -Infinity;
    for (const p of paths) for (const q of p.pts) { bx0 = Math.min(bx0, q[0]); bx1 = Math.max(bx1, q[0]); bz0 = Math.min(bz0, q[1]); bz1 = Math.max(bz1, q[1]); }
    {
      for (let z = Math.floor((bz0 - 60) / 2.5) * 2.5; z < bz1 + 40; z += 2.5) for (let x = Math.floor((bx0 - 40) / 2.5) * 2.5; x < bx1 + 40; x += 2.5) {
        const hsh = hash(Math.round(x * 4), Math.round(z * 4)), px = x + (hash(Math.round(x * 4) + 7, Math.round(z * 4)) - 0.5) * 2.4, pz = z + (hash(Math.round(x * 4), Math.round(z * 4) + 9) - 0.5) * 2.4;
        if (hsh > 0.75 || !reachAt(px, pz)) continue;
        const [dr, hw] = road(px, pz), pd = dr / hw;
        if (pd < 0.85 || dr > 70) continue;
        const foot = Math.max(S(px + 5, pz), S(px - 5, pz), S(px, pz + 5), S(px, pz - 5)) > 0.45 ? 1 : 0;
        const edge = pd < 1.7 ? 1 : 0, patch = noise(px / 9 + 2, pz / 9 - 4) > 0.62 ? 1 : 0;
        const dens = Math.max(foot * 0.75, edge * 0.45, patch * 0.35, 0.05);
        if (hsh > dens) continue;
        if (keepOff.some(([ox, oz, rr]) => Math.hypot(px - ox, pz - oz) < rr)) continue;
        const sz = 0.15 + Math.pow(hash(Math.round(px * 9), Math.round(pz * 9)), 2) * (foot ? 0.55 : 0.35);
        pebbles.push({ x: px, z: pz, y: H(px, pz) - sz * 0.3, s: sz, yaw: hsh * 40, tint: 0.75 + hash(Math.round(pz * 7), Math.round(px * 7)) * 0.4 });
      }
    }
    return { relics, ruins, blocks, pebbles, colliders, veils, road, H, frame: { eye: REF.eye, d, r } };
  }

  // ---------------------------------------------------------------- splat (CPU, once per load)
  function splat(T, I, grid, comp) {
    const nx = Math.round((SPLAT.x1 - SPLAT.x0) / SPLAT.cell) + 1, nz = Math.round((SPLAT.z0 - SPLAT.z1) / SPLAT.cell) + 1;
    const A = new Uint8Array(nx * nz * 4), B = new Uint8Array(nx * nz * 4);
    const H = (x, z) => I.sampleGrid(grid, x, z);
    const occ = [...comp.relics.map(r => [r.x, r.z, r.ao, 0.55]), ...comp.ruins.map(r => [r.x, r.z, 2.2 * r.scale, 0.4]),
      ...comp.blocks.map(b => [b.x, b.z, b.s * 1.1, 0.3])];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = SPLAT.x0 + i * SPLAT.cell, z = SPLAT.z0 - j * SPLAT.cell, h = H(x, z), sl = I.slopeGrid(grid, x, z);
      const ring = (H(x + 12, z) + H(x - 12, z) + H(x, z + 12) + H(x, z - 12)) / 4, hollow = ring - h;
      const n1 = noise(x / 23, z / 23), n2 = noise(x / 7 + 11, z / 7 - 5), n3 = noise(x / 31 - 3, z / 31 + 9);
      const [dr, hw] = comp.road(x, z), pd = dr / hw;
      // rock where it is steep (its six layers are chosen in the shader by geology); the ground shares the rest
      const rock = sstep(0.32, 0.62, sl + (n1 - 0.5) * 0.17), ground = 1 - rock;
      // the road and the trail: compact dry soil, its edges broken
      const road = ground * (1 - sstep(0.42, 1.25, pd + (n1 - 0.5) * 0.48 + (n2 - 0.5) * 0.29));
      // fine gravel along the road edges
      const edge = ground * sstep(0.85, 1.1, pd) * (1 - sstep(1.5, 2.1, pd + (n1 - 0.5) * 0.4)) * 0.8 * (1 - road);
      // rock rubble at the feet of the slopes (steep ground within 8 m)
      const footSl = Math.max(I.slopeGrid(grid, x + 8, z), I.slopeGrid(grid, x - 8, z), I.slopeGrid(grid, x, z + 8), I.slopeGrid(grid, x, z - 8));
      const rubble = ground * sstep(0.35, 0.6, footSl) * (0.55 + 0.45 * n2) * (1 - road) * (1 - edge);
      // exposed bedrock on the firmer, sloping ground, in patches
      const bedrock = ground * sstep(0.1, 0.24, sl) * sstep(0.45, 0.7, n3) * (1 - road) * (1 - rubble);
      // sand and dust: the hollows and the low shores only
      let sand = ground * Math.max(sstep(0.8, 2.0, hollow) * (1 - sstep(0.06, 0.16, sl) * 0.5), sstep(3.2, 0.9, h)) * (1 - road) * (1 - rubble * 0.6);
      sand = sand < 0.3 ? 0 : sand;
      // what is left, the open dry ground: cracked earth in patches, compact soil and fine gravel between them
      const rest = Math.max(0, ground - road - edge - rubble - bedrock - sand);
      const cr = sstep(0.38, 0.66, n3 * 0.7 + noise(x / 11 + 5, z / 11 - 3) * 0.3);
      // open ground: cracked patches, gravel and scattered rubble between them, a little soil (never one layer)
      const n4 = noise(x / 17 - 7, z / 17 + 3);
      const cracked = rest * (0.1 + 0.75 * cr), gravel = rest * (1 - cr) * (0.35 + 0.3 * n4) + edge;
      const soil = rest * (1 - cr) * (0.45 - 0.3 * n4) + road, rubbleOpen = rest * (1 - cr) * 0.2 * sstep(0.55, 0.8, n4);
      const o = 4 * (j * nx + i), q = v => clamp(Math.round(v * 255), 0, 255);
      // A: cracked earth, compact soil, rubble, bedrock; B: sand & dust, fine gravel (rock = 1 − their sum)
      A[o] = q(cracked); A[o + 1] = q(soil); A[o + 2] = q(rubble + rubbleOpen); A[o + 3] = q(bedrock);
      B[o] = q(sand); B[o + 1] = q(gravel);
      const fade = Math.min(x - SPLAT.x0, SPLAT.x1 - x, SPLAT.z0 - z, z - SPLAT.z1);
      B[o + 2] = sstep(0, SPLAT.fade, fade) * 255;
      // contact shading: soft occlusion under every object, and in the deepest creases
      let ao = 1 - clamp(-hollow * 0.03, 0, 0.12);
      for (const [ox, oz, rr, k] of occ) { const q = Math.hypot(x - ox, z - oz) / rr; if (q < 2) ao -= k * Math.exp(-q * q * 2.2); }
      B[o + 3] = clamp(ao, 0.35, 1) * 255;
    }
    const mk = data => { const t = new T.DataTexture(data, nx, nz, T.RGBAFormat, T.UnsignedByteType);
      t.magFilter = t.minFilter = T.LinearFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
    return { splatA: mk(A), splatB: mk(B), rect: [SPLAT.x0, SPLAT.z0, SPLAT.x1 - SPLAT.x0, SPLAT.z0 - SPLAT.z1], texels: nx * nz };
  }

  // ---------------------------------------------------------------- far ranges (HLOD backdrop, one draw)
  // Ridged mountain ranges beyond the kingdom's edge in the arc seen down the U2 valley (the plate's receding
  // ranges behind the Hubur). Polar mesh centred on the plaza, 1–3.4 km; inside the world rectangle it sinks
  // under the existing ground (nothing of the kingdom's map is covered); rising with distance so each range
  // shows above the nearer one; hazed by the fog into grey-blue.
  function backdrop(T, I) {
    const Geo = root.SinIrkallaGeology, W = I.WORLD;
    const cx = PLAZA.c[0], cz = PLAZA.c[1], dirA = Math.atan2(REF_D[1], REF_D[0]), span = 1.35;
    const NA = 150, NR = 44, R0 = 800, R1 = 3400;
    const pos = new Float32Array(NA * NR * 3), colr = new Float32Array(NA * NR * 3);
    for (let ia = 0; ia < NA; ia++) for (let ir = 0; ir < NR; ir++) {
      const a = dirA - span + 2 * span * ia / (NA - 1), rr = R0 * Math.pow(R1 / R0, ir / (NR - 1));
      const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr, k = (ia * NR + ir) * 3;
      const out = Math.max(W.minX - x, x - W.maxX, z - W.maxZ, W.minZ - z);           // metres outside the world
      const base = I.heightAt(x, z);
      const edgeA = Math.min(ia, NA - 1 - ia) / (NA * 0.12);
      const R = Geo.ridgedMF(x / 350 + 3, z / 350 - 7, 5), m = Geo.fbm(x / 800, z / 900);
      const ridge = Math.pow(.5 + .5 * Math.cos(rr * .009 + m * 4), 1.8);
      const rise = (24 + 320 * Math.pow(R, 1.2) * (.4 + .65 * ridge)) * (.5 + .5 * ir / (NR - 1));
      const apron = sstep(120, 390, out) * sstep(0, 5, ir) * sstep(0, 1, edgeA);
      const y = base - 22 * (1 - apron) + rise * apron;
      pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      // its own aerial perspective (the scene fog would erase it): rock brown toward a grey-blue haze
      const tone = .46 + .37 * R, haze = .37 + .42 * ir / (NR - 1);
      colr[k] = .28 * tone * (1 - haze) + .26 * haze;
      colr[k + 1] = .24 * tone * (1 - haze) + .29 * haze;
      colr[k + 2] = .21 * tone * (1 - haze) + .34 * haze;
    }
    const idx = [];
    for (let ia = 0; ia < NA - 1; ia++) for (let ir = 0; ir < NR - 1; ir++) {
      const p = ia * NR + ir, q = p + NR;
      idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(colr, 3));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: T.FrontSide, name: 'U2_FarRanges', fog: false });
    const mesh = new T.Mesh(g, m);
    mesh.name = 'U2_FarRanges_HLOD'; mesh.receiveShadow = false; mesh.castShadow = false;
    return mesh;
  }

  // ---------------------------------------------------------------- dust (GPU points, wind)
  function dust(T) {
    const N = 1500, seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) { seed[4 * i] = rnd(i, 21); seed[4 * i + 1] = rnd(i, 22); seed[4 * i + 2] = rnd(i, 23); seed[4 * i + 3] = rnd(i, 24); }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('seed', new T.BufferAttribute(seed, 4));
    g.boundingSphere = new T.Sphere(new T.Vector3(), 1e6);
    const uniforms = { uTime: { value: 0 }, uCam: { value: new T.Vector3() }, uWind: { value: new T.Vector3(2.6, 0.15, 1.1) }, uColor: { value: new T.Color(0.62, 0.48, 0.34) }, uFog: { value: 0 } };
    const m = new T.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute vec4 seed; uniform float uTime; uniform vec3 uCam; uniform vec3 uWind; varying float vA;
        void main() {
          vec3 box = vec3(80.0, 7.0, 80.0);
          vec3 p = seed.xyz * box + uWind * uTime * (0.6 + seed.w) + vec3(sin(uTime * 0.7 + seed.w * 20.0) * 1.5, 0.0, cos(uTime * 0.5 + seed.x * 30.0) * 1.5);
          p = mod(p - uCam + box * 0.5, box) - box * 0.5 + uCam;
          p.y = uCam.y - 2.5 + seed.y * 7.0;          // the air Sîn walks through, not the sky
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = (0.18 + 0.32 * seed.w) * smoothstep(0.8, 3.0, d) * (1.0 - smoothstep(18.0, 40.0, d)) * (1.0 - smoothstep(0.0, 1.0, seed.y));
          gl_PointSize = clamp((0.035 + seed.w * 0.09) * 420.0 / d, 1.0, 9.0);   // specks: a few centimetres
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vA;
        void main() { vec2 q = gl_PointCoord - 0.5; float r = dot(q, q) * 4.0; float a = vA * (1.0 - r) * (1.0 - r); if (a < 0.004) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`
    });
    const p = new T.Points(g, m);
    p.name = 'U2_WindDust'; p.frustumCulled = false; p.renderOrder = 3;
    return { points: p, uniforms };
  }

  // ---------------------------------------------------------------- dust veils (wind-blown sheets, one draw)
  // Soft vertical sheets of dust lifted off the rims and the cliff feet, drifting with the wind: camera-facing
  // around their vertical axis, animated fbm noise, faded at their edges, near the camera and in the distance.
  function veils(T, comp) {
    const spots = comp.veils;
    const N = spots.length, pos = new Float32Array(N * 12), corner = new Float32Array(N * 8), size = new Float32Array(N * 8), seed = new Float32Array(N * 4);
    const index = [];
    spots.forEach(([x, z, w, h], i) => {
      const y = comp.H(x, z) - 1.5;
      [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].forEach((c, k) => {
        pos.set([x, y, z], i * 12 + k * 3); corner.set(c, i * 8 + k * 2); size.set([w, h], i * 8 + k * 2); seed[i * 4 + k] = rnd(i, 46);
      });
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('corner', new T.BufferAttribute(corner, 2));
    g.setAttribute('size', new T.BufferAttribute(size, 2));
    g.setAttribute('seed', new T.BufferAttribute(seed, 1));
    g.setIndex(index);
    g.boundingSphere = new T.Sphere(new T.Vector3(CENTRE[0], 40, CENTRE[1]), 900);
    const uniforms = { uTime: { value: 0 }, uColor: { value: new T.Color(0.70, 0.55, 0.40) }, uWind: { value: new T.Vector2(0.9, 0.35) } };
    const m = new T.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute vec2 corner; attribute vec2 size; attribute float seed; varying vec2 vC; varying float vS; varying float vFade;
        void main() {
          vec4 c = modelMatrix * vec4(position, 1.0);
          vec3 toCam = cameraPosition - c.xyz; toCam.y = 0.0;
          vec3 side = normalize(vec3(-toCam.z, 0.0, toCam.x) + 1e-5);
          vec4 w = vec4(c.xyz + side * corner.x * size.x + vec3(0.0, corner.y * size.y, 0.0), 1.0);
          float d = length(cameraPosition - w.xyz);
          vFade = smoothstep(10.0, 40.0, d) * (1.0 - smoothstep(380.0, 700.0, d));
          vC = corner; vS = seed;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform vec2 uWind; varying vec2 vC; varying float vS; varying float vFade;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 p = vec2(vC.x * 3.0, vC.y * 1.6) + vS * 17.0;
          vec2 flow = uWind * uTime * vec2(0.35, 0.08);
          float f = n(p * 2.0 - flow * 4.0) * 0.5 + n(p * 4.3 - flow * 7.0) * 0.3 + n(p * 9.0 - flow * 11.0) * 0.2;
          float edge = smoothstep(0.5, 0.18, abs(vC.x)) * smoothstep(1.0, 0.35, vC.y) * smoothstep(0.0, 0.12, vC.y);
          float a = smoothstep(0.38, 0.85, f) * edge * vFade * 0.32;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor * (0.85 + 0.3 * vC.y), a);
          #include <colorspace_fragment>
        }`
    });
    const mesh = new T.Mesh(g, m);
    mesh.name = 'U2_DustVeils'; mesh.renderOrder = 4; mesh.frustumCulled = true;
    return { mesh, uniforms, count: N };
  }

  // ---------------------------------------------------------------- the photogrammetry cliffs (data)
  // Kit sizes in metres (assets/irkalla/u2/kit/kit.json; the scans are shells, their scanned face is +Z).
  const PHOTO_KIT = { namaqualand_cliff_02: [20.23, 7.18, 6.59], mountainside: [10.21, 10.52, 5.25] };
  // Modular rock composition along every cliff foot of the slice, from fixed rules (no random draws):
  //   • base wall: namaqualand_cliff_02, scaled to the face, its scanned face turned to the walkable ground, its
  //     front 0.3 m behind the edge, sunk 0.8 m, consecutive pieces overlapping by a third;
  //   • upper mass: mountainside above it where the face is taller than the wall, set back on the face profile;
  //   • slope masses: mountainside embedded half-deep in the rocky slopes of the ridge opening (fixed 16 m lattice
  //     with a hashed offset), facing down the slope.
  // Each entry: { asset, x, y, z, s (uniform scale), yaw, lean, h (height m), cx, cz (centre), collide }.
  function photoCompose(I, geo, chains, keep) {
    const out = [], Geo = root.SinIrkallaGeology, VH = geo.visualHeight;
    const lines = [...I.PATHS.filter(p => U2_PATHS.includes(p.id)).map(p => p.pts), TRAIL];
    function roadNearest(x, z) {
      let best = { d: Infinity, x, z, hw: 8 };
      for (const pts of lines) for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1), qx = a[0] + dx * t, qz = a[1] + dz * t, d = Math.hypot(x - qx, z - qz);
        if (d < best.d) best = { d, x: qx, z: qz, hw: a[3] + (b[3] - a[3]) * t };
      }
      return best;
    }
    for (const chain of chains) {
      let acc = 0, next = 0;
      for (let k = 0; k < chain.length; k++) {
        const c = chain[k];
        if (k) acc += Math.hypot(c.x - chain[k - 1].x, c.z - chain[k - 1].z);
        if (!keep(c.x, c.z) || acc < next) continue;
        const r = i => hash(Math.round(c.x * 7) + i * 131, Math.round(c.z * 7) - i * 71), rise = c.top - c.foot;
        const yaw = Math.atan2(c.nx, c.nz) + (r(1) - 0.5) * 0.35;           // the scanned face (+Z) toward the road
        // base wall
        const [bw, bh, bd] = PHOTO_KIT.namaqualand_cliff_02, s0 = clamp(rise * 0.62 / bh, 1.4, 3.2) * (0.92 + r(2) * 0.16);
        const back0 = bd * s0 * 0.5 + 0.3;
        out.push({ kind: 'wall', asset: 'namaqualand_cliff_02', x: c.x - c.nx * back0, z: c.z - c.nz * back0, y: c.foot - 0.8, s: s0, yaw, lean: -0.06 - r(3) * 0.06,
          h: bh * s0, cx: c.x - c.nx * back0, cz: c.z - c.nz * back0, collide: 0 });
        next = acc + bw * s0 * (0.5 + r(4) * 0.08);
        // a second wall row on tall faces, set back on the face at the first row's shoulder
        if (rise > 20) {
          const yb = c.foot - 0.8 + bh * s0 * 0.75, s0b = s0 * (0.85 + r(12) * 0.25);
          let t = 0; while (t < c.prof.length - 1 && c.prof[t] < yb) t++;
          const backb = t + bd * s0b * 0.5;
          out.push({ kind: 'wall', asset: 'namaqualand_cliff_02', x: c.x - c.nx * backb + c.nz * (r(13) - 0.5) * 8, z: c.z - c.nz * backb - c.nx * (r(13) - 0.5) * 8,
            y: yb, s: s0b, yaw: yaw + (r(14) - 0.5) * 0.4, lean: -0.1, h: bh * s0b, cx: c.x - c.nx * backb, cz: c.z - c.nz * backb, collide: 0, row: 2 });
        }
        // summit: a large mass on the crest line behind (every other column), the skyline made of rock
        const top = c.prof[c.prof.length - 1];
        if (r(8) < 0.6 && top - c.foot > 12) {
          const [mw, mh, md] = PHOTO_KIT.mountainside, s2 = clamp((top - c.foot) * 0.32 / mh + 1.6, 2.2, 5) * (0.9 + r(9) * 0.2);
          let t = 0; while (t < c.prof.length - 1 && c.prof[t] < top - 4) t++;
          const back2 = t + md * s2 * 0.4;
          out.push({ kind: 'upper', asset: 'mountainside', x: c.x - c.nx * back2 + c.nz * (r(10) - 0.5) * 10, z: c.z - c.nz * back2 - c.nx * (r(10) - 0.5) * 10,
            y: top - mh * s2 * 0.55, s: s2, yaw: yaw + (r(11) - 0.5) * 0.9, lean: -0.05, h: mh * s2, cx: c.x - c.nx * back2, cz: c.z - c.nz * back2, collide: 0 });
        }
        // upper mass
        const wallTop = c.foot - 0.8 + bh * s0;
        if (c.top - wallTop > 4) {
          const [mw, mh, md] = PHOTO_KIT.mountainside, s1 = clamp((c.top - wallTop + 6) / mh, 1.2, 4.5) * (0.9 + r(5) * 0.2);
          let t = 0; while (t < c.prof.length - 1 && c.prof[t] < wallTop - 2) t++;
          const back1 = t + md * s1 * 0.5;
          out.push({ kind: 'upper', asset: 'mountainside', x: c.x - c.nx * back1 + c.nz * (r(6) - 0.5) * 6, z: c.z - c.nz * back1 - c.nx * (r(6) - 0.5) * 6, y: wallTop - 3,
            s: s1, yaw: yaw + (r(7) - 0.5) * 0.5, lean: -0.08, h: mh * s1, cx: c.x - c.nx * back1, cz: c.z - c.nz * back1, collide: 0 });
        }
      }
    }
    // foreground: rock masses on the walkable side slopes (the corridor's flanks), clear of the road by 2.5 m, sunk
    // 35 %, faced to the road; they get colliders (three along a long wall piece), so the walkable area follows them
    const R0 = geo.rect;
    for (let z = R0.z0; z > R0.z1; z -= 9) for (let x = R0.x0; x < R0.x1; x += 9) {
      const hx = hash(Math.round(x) + 41, Math.round(z) - 17), hz = hash(Math.round(x) - 23, Math.round(z) + 29);
      const px = x + (hx - 0.5) * 7, pz = z + (hz - 0.5) * 7;
      if (!keep(px, pz) || Geo.distAt(geo, I, px, pz) !== 0) continue;
      const gx = (VH(px + 2, pz) - VH(px - 2, pz)) / 4, gz = (VH(px, pz + 2) - VH(px, pz - 2)) / 4, sl = Math.hypot(gx, gz);
      if (sl < 0.2 || sl > 0.62) continue;
      const near = roadNearest(px, pz);
      const long = hx < 0.55, asset = long ? 'namaqualand_cliff_02' : 'mountainside', [w, h, d] = PHOTO_KIT[asset];
      const sc = long ? 0.45 + hz * 0.4 : 0.5 + hz * 0.4, half = Math.max(w, d) * sc * 0.5;
      if (near.d - half * 0.55 < near.hw + 2.5) continue;
      if (out.some(o => Math.hypot(o.cx - px, o.cz - pz) < 7 + half * 0.5)) continue;
      const yaw = Math.atan2(near.x - px, near.z - pz) + (hz - 0.5) * 0.5;   // the scanned face (+Z) toward the road
      let lo = Infinity;
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) lo = Math.min(lo, VH(px + a * w * sc * 0.4, pz + b * d * sc * 0.4));
      const piece = { kind: 'fg', asset, x: px, z: pz, y: lo - h * sc * 0.35, s: sc, yaw, lean: -0.05, h: h * sc, cx: px, cz: pz, collide: 0, colliders: [] };
      // colliders: along the piece's width (its local X), radius from its depth
      const ax = Math.cos(yaw), az = -Math.sin(yaw), n = long ? 3 : 1;
      for (let k = 0; k < n; k++) {
        const f = n === 1 ? 0 : (k / (n - 1) - 0.5) * w * sc * 0.7;
        piece.colliders.push({ x: px + ax * f, z: pz + az * f, r: Math.min(w, d) * sc * 0.38, y0: piece.y - 1, y1: piece.y + h * sc });
      }
      out.push(piece);
      if (out.filter(o => o.kind === 'fg').length >= 16) break;
    }
    // seat the upper, summit and slope masses on the lowest shown ground under their footprint, sunk 15 % of their
    // height (nothing floats where the crest falls away)
    for (const o of out) {
      if (o.kind === 'wall') continue;
      const [w, h, d] = PHOTO_KIT[o.asset], fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), hw = w * o.s * 0.42, hd = d * o.s * 0.42;
      let lo = Infinity;
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]])
        lo = Math.min(lo, VH(o.x + fz * a * hw + fx * b * hd, o.z - fx * a * hw + fz * b * hd));
      o.y = Math.min(o.y, lo - h * o.s * 0.15);
    }
    // slope masses in the rocky slopes (5–40 m from the walkable ground, not where a wall already stands)
    const R = geo.rect;
    for (let z = R.z0; z > R.z1; z -= 16) for (let x = R.x0; x < R.x1; x += 16) {
      const hx = hash(Math.round(x) + 5, Math.round(z) - 9), hz = hash(Math.round(x) - 3, Math.round(z) + 11);
      const px = x + (hx - 0.5) * 12, pz = z + (hz - 0.5) * 12;
      if (!keep(px, pz)) continue;
      const d = Geo.distAt(geo, I, px, pz);
      if (d < 6 || d > 40) continue;
      const gx = (VH(px + 3, pz) - VH(px - 3, pz)) / 6, gz = (VH(px, pz + 3) - VH(px, pz - 3)) / 6, sl = Math.hypot(gx, gz);
      if (sl < 0.25 || sl > 1.4) continue;
      if (out.some(o => Math.hypot(o.cx - px, o.cz - pz) < o.s * 6)) continue;
      const [mw, mh, md] = PHOTO_KIT.mountainside, s = 0.9 + hx * 1.3;
      // the scanned face down the slope (toward the walkable ground below)
      out.push({ kind: 'slope', asset: 'mountainside', x: px, z: pz, y: Math.min(VH(px, pz), VH(px + 3, pz), VH(px - 3, pz), VH(px, pz + 3), VH(px, pz - 3)) - mh * s * 0.45, s, yaw: Math.atan2(-gx, -gz) + (hz - 0.5) * 0.6, lean: -0.1,
        h: mh * s, cx: px, cz: pz, collide: 0 });
    }
    return out;
  }

  // Scanned buttresses along selected flanks, with separate base and crest
  // placements. The other peaks are the sector geometry, which is already
  // streamed at three resolutions. Scans outside the slice stay off the road.
  function lookoutScans(I, geo, road) {
    const placements = [
      [30,-42,2.2,1.2, 0.24],[46,-53,2.6,1.45,-0.35],[61,-48,2.25,1.65,0.14],[78,-65,2.6,1.4,0.38],
      [109,-75,3.05,1.7,-0.27],[126,-82,2.2,1.8,0.28],[148,-75,2.5,1.6,-0.24],[171,-87,2.3,1.3,-0.3],
      [171,-119,3.1,1.5,0.46],[206,-103,3.8,1.5,0.35],[239,-95,3.1,1.7,-0.15],[283,-78,3.5,1.8,-0.34],
      [45,62,2.3,1.65,-0.18],[62,65,2.55,1.85,0.24],[86,68,3.3,1.8,-0.4],[104,64,2.8,1.7,-0.15],
      [121,60,2.4,1.75,0.43],[144,69,3.3,1.6,-0.21],[177,77,2.7,1.6,0.39],[204,94,2.9,1.4,-0.14],
      [238,102,3.6,1.65,0.3],[261,83,3.1,1.75,-0.26],[303,92,3.45,1.6,0.26],[336,85,3.2,1.7,-0.32]
    ];
    const result = [], Geo = root.SinIrkallaGeology;
    for (let i = 0; i < placements.length; i++) {
      const [s, t, scale, stretch, dip] = placements[i], [x, z] = refAt(s, t);
      const [clearance, halfWidth] = road(x, z);
      if (Geo.distAt(geo, I, x, z) < 10 || clearance < halfWidth + 13 * scale) continue;
      const asset = i % 3 === 0 ? 'namaqualand_cliff_02' : 'mountainside';
      const [width, height, depth] = PHOTO_KIT[asset];
      const aim = refAt(s - 10, t * .24);
      const yaw = Math.atan2(aim[0] - x, aim[1] - z) + (rnd(i, 15) - .5) * .56;
      const forwardX = Math.sin(yaw), forwardZ = Math.cos(yaw);
      const sx = scale * (.76 + rnd(i, 11) * .42), sy = scale * stretch, sz = scale * (1.12 + rnd(i, 17) * .34);
      const sampleX = forwardX * depth * sz * .32, sampleZ = forwardZ * depth * sz * .32;
      const shoulderX = forwardZ * width * sx * .27, shoulderZ = -forwardX * width * sx * .27;
      const heightAt = geo.visualHeight;
      const bed = Math.min(heightAt(x, z), heightAt(x + sampleX, z + sampleZ),
        heightAt(x + shoulderX, z + shoulderZ), heightAt(x - shoulderX, z - shoulderZ));
      result.push({ kind: 'slope', lookout: true, asset, x, z, y: bed - height * sy * .23,
        s: scale, sx, sy, sz, yaw, lean: dip * .20, roll: dip * .28, h: height * sy, cx: x, cz: z, collide: 0 });
    }
    // Lower rock fans break up the exposed slope beneath the taller scans.
    // Their fronts follow a cross-valley fall line, at the first steep bank
    // beyond the protected reach, instead of sitting on top of the crest.
    const feet = [[58,-1,1.3],[89,-1,1.65],[125,-1,1.82],[160,-1,1.62],
      [67,1,1.48],[107,1,1.65],[145,1,1.52],[191,1,1.85]];
    for (const [s, side, scale] of feet) {
      for (let t = 43; t <= 100; t += 4) {
        const [x, z] = refAt(s, t * side), [clearance, halfWidth] = road(x, z);
        if (clearance < halfWidth + 13 * scale || Geo.distAt(geo, I, x, z) < 10) continue;
        if (result.some(p => Math.hypot(x - p.x, z - p.z) < 22)) continue;
        const [fx, fz] = refAt(s - 2, (t - 7) * side);
        const base = geo.visualHeight(fx, fz), surface = geo.visualHeight(x, z), slope = surface - base;
        if (slope < 2.2 || slope > 13) continue;
        const asset = 'namaqualand_cliff_02', sx = scale * 1.02, sy = scale * 1.6, sz = scale * 1.26;
        result.push({ kind: 'slope', lookout: true, asset, x, z, y: base - 0.9, s: scale, sx, sy, sz,
          yaw: Math.atan2(fx - x, fz - z), lean: -.12, roll: side * .19,
          h: PHOTO_KIT[asset][1] * sy, cx: x, cz: z, collide: 0 });
        break;
      }
    }
    return result;
  }

  // distance to the U2 roads and the plaza trail (for the ground relief, before any composition)
  function roadOnly(I) {
    const lines = [...I.PATHS.filter(p => U2_PATHS.includes(p.id)).map(p => p.pts), TRAIL];
    return (x, z) => {
      let best = Infinity, hw = 8;
      for (const pts of lines) for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
        if (d < best) { best = d; hw = a[3] + (b[3] - a[3]) * t; }
      }
      return [best, hw];
    };
  }

  // ---------------------------------------------------------------- the district
  // the data of the district: the sculpted surface, the tableau, colliders
  function plan(I, grid) {
    const Geo = root.SinIrkallaGeology;
    const seeds = [];
    // every route and open ground inside the rectangle seeds the reachable field (U2's and any other's):
    // walkable ground is never sculpted, whoever owns it
    for (const p of I.PATHS) for (let i = 0; i < p.pts.length - 1; i++)
      for (let t = 0; t <= 1; t += 0.1) seeds.push([p.pts[i][0] + (p.pts[i + 1][0] - p.pts[i][0]) * t, p.pts[i][1] + (p.pts[i + 1][1] - p.pts[i][1]) * t]);
    for (const z of I.ZONES || []) if (z.c) seeds.push(z.c);
    seeds.push(PLAZA.c);
    // the U2 ground itself first (the plan grid: walking and collision follow), then the mountains' shown surface
    const relief = Geo && !grid.u2Relief ? Geo.groundRelief(I, grid, RECT, roadOnly(I)) : null;
    if (relief) grid.u2Relief = relief;
    const geo = Geo ? Geo.sculpt(I, grid, RECT, seeds, { ridges, calm: (x, z) => 0.3 + 0.7 * sstep(SLICE.radius, SLICE.radius + 30, sliceDist(x, z)) }) : null;
    if (geo) geo.stats.groundRelief = grid.u2Relief;
    const vgrid = geo ? Object.assign({}, grid, { h: geo.vis }) : grid;
    const reachAt = geo ? (x, z) => Geo.distAt(geo, I, x, z) === 0 : (x, z) => I.slopeGrid(grid, x, z) <= I.MAX_SLOPE;
    const comp = compose(I, vgrid, reachAt);
    // the slice's rock faces: block columns along its cliff feet (data; colliders for the foot blocks)
    comp.chains = geo ? Geo.cliffChains(I, geo) : [];
    // the slice's scree at the cliff feet (small fallen fragments); its cliffs are the photogrammetry kit below
    comp.kit = geo ? Geo.kitbash(comp.chains, inSlice).filter(b => b.tier === -1) : [];
    comp.photo = geo ? photoCompose(I, geo, comp.chains, inSlice) : [];
    if (geo) comp.photo.push(...lookoutScans(I, geo, comp.road));

    // the scans are the visible cliff: behind each wall / upper mass, the shown terrain sinks under a steep plane
    // starting at the scan's front (walking and collision keep the plan's grid)
    if (geo && comp.photo.length) {
      // foreground pieces stand on walkable ground (sunk into it): the shown ground there stays the plan's
      const carves = comp.photo.filter(p => p.kind !== 'fg' && !p.lookout).map(p => {
        const [w, h, d] = PHOTO_KIT[p.asset], fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
        return { front: p.kind === 'wall' || p.kind === 'upper', fx, fz, px: p.x, pz: p.z, ox: p.x + fx * d * p.s * 0.5, oz: p.z + fz * d * p.s * 0.5,
          hw: w * p.s * 0.5, hd: d * p.s * 0.5, depth: d * p.s, foot: p.y + 0.6, cap: p.y + h * p.s * 0.5, h: h * p.s, r: Math.hypot(w * p.s, d * p.s) };
      });
      const vh0 = geo.visualHeight;
      geo.visualHeight = (x, z) => {
        let v = vh0(x, z);
        for (const c of carves) {
          const dx = x - c.px, dz = z - c.pz;
          if (dx * dx + dz * dz > c.r * c.r) continue;
          // in the piece's frame: u across its width, a along its depth (both −1 … 1 inside its footprint)
          const u = Math.abs(dx * c.fz - dz * c.fx) / c.hw, a = (dx * c.fx + dz * c.fz) / c.hd;
          if (u > 1.05 || Math.abs(a) > 1.05) continue;
          const rr = Math.max(u, Math.abs(a));
          // the scan emerges: the terrain stays under half its height inside the footprint, rising toward its rim
          let lim = c.cap + c.h * 0.6 * sstep(0.75, 1.05, rr);
          // walls and upper masses: below a steep plane from the scanned front (the scan is the visible face)
          if (c.front) { const b = (c.hd - (dx * c.fx + dz * c.fz)); lim = Math.min(lim, c.foot + Math.max(0, b) * 2.5 + Math.pow(Math.min(u, 1), 4) * 40); }
          if (lim < v) v = lim;
        }
        return Math.max(I.sampleGrid(grid, x, z), v);
      };
      comp.carves = carves.length;
    }
    for (const p of comp.photo) for (const c of p.colliders || []) comp.colliders.push({ ...c, tag: 'u2-rock' });
    for (const b of comp.kit) if (b.collide) comp.colliders.push({ x: b.x, z: b.z, r: b.collide, y0: b.y - 1, y1: b.y + b.h, tag: 'u2-rock' });
    return { geo, vgrid, comp };
  }

  function create(T, ctx) {
    const I = root.SinIrkalla, grid = ctx.grid;
    const { geo, vgrid, comp } = plan(I, grid);
    I.addSolids(comp.colliders);                                // collision first, independent of loading
    const group = new T.Group(); group.name = 'U2_ReturnlessRoad_Dressing';
    const state = { phase: 'idle', loads: 0, unloads: 0, ms: {}, error: null, counts: {} };
    let res = null, pending = null, dustFx = null, veilFx = null;
    const tmp = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), sc = new T.Vector3();
    const camLocal = new T.Vector3(), col = new T.Color();

    async function decoder() {
      if (root.MeshoptDecoder) return root.MeshoptDecoder;
      await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/meshopt_decoder.js'; s.onload = ok; s.onerror = () => bad(new Error('meshopt decoder')); document.head.appendChild(s); });
      return root.MeshoptDecoder;
    }
    const url = p => root.__sinAsset ? root.__sinAsset(p) : p;
    const frame = () => new Promise(r => requestAnimationFrame(() => r()));
    // every mesh of a pack with its node transform (KHR_mesh_quantization: the node matrix dequantises),
    // keyed by the named node above it (<prefix><Piece>_LOD<k>)
    function collect(scene, prefix, into) {
      scene.updateMatrixWorld(true);
      const re = new RegExp('^' + prefix + '(.+)_LOD(\\d)$');
      scene.traverse(o => {
        if (!o.isMesh) return;
        let n = o; while (n && !re.test(n.name)) n = n.parent;
        if (!n) return;
        const key = n.name.replace(re, '$1_$2');
        (into[key] = into[key] || []).push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() });
        res.geometries.add(o.geometry);
        if (o.material && !res.materials.includes(o.material)) res.materials.push(o.material);
      });
    }

    async function load() {
      const t0 = performance.now(), renderer = ctx.renderer();
      state.phase = 'loading';
      const K = await root.SinIrkallaAtmosphere.ktx2(T, renderer);
      const M = await decoder(); await M.ready;
      const gltfLoader = new T.GLTFLoader().setMeshoptDecoder(M).setKTX2Loader(K);
      // terrain layers first (what the ground needs), then the objects
      const [layerMeta, gAlb, gNrh, rAlb, rNrh] = await Promise.all([fetch(url(BASE + 'terrain-layers.json')).then(r => r.json()),
        ...['ground-albedo', 'ground-nrh', 'rock-albedo', 'rock-nrh'].map(n => K.loadAsync(url(BASE + 'terrain-' + n + '.ktx2')))]);
      const alb = gAlb, nrh = gNrh;      // (released with the rock pair below)
      // world-space tiling, trilinear mips; 8× anisotropy on the grazing ground (measured: removes the moiré)
      for (const t of [gAlb, gNrh, rAlb, rNrh]) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; }
      gAlb.colorSpace = rAlb.colorSpace = T.SRGBColorSpace; gNrh.colorSpace = rNrh.colorSpace = T.NoColorSpace;
      await frame();
      const sp = splat(T, I, vgrid, comp);
      state.ms.terrain = Math.round(performance.now() - t0);
      if (state.phase !== 'loading') { for (const t of [gAlb, gNrh, rAlb, rNrh, sp.splatA, sp.splatB]) t.dispose(); return; }
      // physical tile sizes (metres per repeat, by the size of the stones / cracks against Sîn's 1.9 m)
      const GROUND_TILE = [3.0, 2.2, 2.4, 4.5, 3.4, 2.0], ROCK_TILE = [10, 18, 9, 10, 7, 4.5];
      ctx.material().userData.setLayers({ groundAlbedo: gAlb, groundNrh: gNrh, rockAlbedo: rAlb, rockNrh: rNrh, splatA: sp.splatA, splatB: sp.splatB, rect: sp.rect,
        groundTile: GROUND_TILE, rockTile: ROCK_TILE, groundMean: layerMeta.ground.map(l => l.meanLinear), rockMean: layerMeta.rock.map(l => l.meanLinear) });
      res = { alb, nrh, splatA: sp.splatA, splatB: sp.splatB, textures: [rAlb, rNrh], materials: [], geometries: new Set(), sets: [] };
      await frame();
      const [relicsGl, ruinsGl, base, normal] = await Promise.all([gltfLoader.loadAsync(url(BASE + 'u2-relics.glb')), gltfLoader.loadAsync(url(BASE + 'u2-ruins.glb')),
        K.loadAsync(url(BASE + 'props-basecolor.ktx2')), K.loadAsync(url(BASE + 'props-normal.ktx2'))]);
      if (state.phase !== 'loading') {
        for (const g of [relicsGl, ruinsGl]) g.scene.traverse(o => { o.geometry?.dispose(); if (o.material) { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) o.material[k]?.dispose(); o.material.dispose(); } });
        base.dispose(); normal.dispose(); release(); return;
      }
      base.colorSpace = T.SRGBColorSpace; normal.colorSpace = T.NoColorSpace;
      base.flipY = normal.flipY = false;
      // the relic pack's own material, as authored: double-sided, glTF normal map (green up, derivative tangents:
      // the same y flip three's GLTFLoader applies), roughness from its flat metal-roughness map (0.72, metal 0)
      const mat = new T.MeshStandardMaterial({ name: 'U2_Relics', map: base, normalMap: normal, normalScale: new T.Vector2(1, -1),
        roughness: 0.72, metalness: 0, side: T.DoubleSide, envMapIntensity: 1.0 });
      res.textures.push(base, normal); res.materials.push(mat);
      const parts = {};
      collect(relicsGl.scene, 'U2_', parts);
      collect(ruinsGl.scene, 'U2R_', parts);
      // the ruins' own materials (their KTX2 maps): textures registered for release
      for (const m of res.materials) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k] && !res.textures.includes(m[k])) res.textures.push(m[k]);
      const lodOf = (name, k) => {
        const g = parts[name + '_' + k];
        if (!g) throw new Error('U2 packs: missing ' + name + ' LOD' + k);
        return g;
      };
      // unit frames for the ruins: base centre at the origin (the packs keep the authored pivots)
      const box = new T.Box3(), tb = new T.Box3();
      const pivot = name => {
        box.makeEmpty();
        for (const p of lodOf(name, 0)) { p.geometry.computeBoundingBox(); tb.copy(p.geometry.boundingBox).applyMatrix4(p.matrix); box.union(tb); }
        return new T.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
      };
      const lodObject = (name, levels, place, fix, material) => {
        const lod = new T.LOD(); lod.name = 'U2_' + name;
        levels.forEach(([k, dist], level) => {
          const g = new T.Group();
          for (const p of lodOf(name, k)) {
            const m = new T.Mesh(p.geometry, material || p.material);
            m.matrixAutoUpdate = false; m.matrix.copy(fix ? fix.clone().multiply(p.matrix) : p.matrix);
            m.castShadow = level === 0; m.receiveShadow = true; g.add(m);   // the near level casts (the shadow map covers ±75 m)
          }
          lod.addLevel(g, dist);
        });
        lod.position.set(place.x, place.y, place.z);
        lod.rotation.set(place.roll || 0, place.yaw, place.tilt || 0, 'YXZ');
        lod.scale.setScalar(place.scale || 1);
        group.add(lod);
      };
      // switch distances by screen size (measured at the iPhone viewport): the near level only while it reads
      for (const r of comp.relics) lodObject(r.name, [[0, 0], [1, 20], [2, 70]], r, null, mat);
      const fixes = {};
      for (const r of comp.ruins) lodObject(r.name, [[0, 0], [1, 12]], r, fixes[r.name] = fixes[r.name] || pivot(r.name));   // LOD0 is 13–30 k triangles: near only
      // the slice's rock faces: block columns, instanced per piece and level, the terrain's tri-planar rock material
      if (comp.kit.length) {
        const rockMat = root.SinIrkallaTerrain.createCliffMaterial(T, ctx.material());
        res.materials.push(rockMat);
        res.kit = [];
        for (const kind of ['StoneFragment', 'Rubble', 'JaggedOutcrop']) {
          const list = comp.kit.filter(b => b.kind === kind);
          if (!list.length) continue;
          const fix = kind === 'StoneFragment' ? pivot(kind) : new T.Matrix4();
          // raw size of the piece (after its pivot): instances are scaled to their own width / height / depth
          box.makeEmpty();
          for (const p of lodOf(kind, 0)) { p.geometry.computeBoundingBox(); tb.copy(p.geometry.boundingBox).applyMatrix4(fix.clone().multiply(p.matrix)); box.union(tb); }
          const raw = box.getSize(new T.Vector3());
          const levels = [0, 1, 2].map(k => lodOf(kind, k).map(p => {
            const m = new T.InstancedMesh(p.geometry, rockMat, list.length);
            m.name = 'U2_Kit_' + kind + '_I' + k; m.count = 0;      // culled by its instances' bounds (computed per update)
            m.userData.local = fix.clone().multiply(p.matrix);
            m.castShadow = false; m.receiveShadow = true; group.add(m); return m;   // scree: contact shading, no shadow pass
          }));
          res.kit.push({ kind, list, raw, levels });
        }
      }
      // the photogrammetry cliffs: the scans' own materials (their maps and UVs), instanced per 64 m cell, per
      // asset and per level, so a visible rock never draws the far ones; LOD by apparent size (see photoLod)
      if (comp.photo.length) {
        const names = [...new Set(comp.photo.map(p => p.asset))];
        const gls = await Promise.all(names.map(n => gltfLoader.loadAsync(url(BASE + 'kit/' + n + '.glb'))));
        if (state.phase !== 'loading') { for (const g of gls) g.scene.traverse(o => o.geometry?.dispose()); release(); return; }
        res.photo = { cells: new Map(), assets: {}, list: comp.photo.map(p => ({ ...p, lod: -1, px: 0 })), dirty: true };
        names.forEach((n, ni) => {
          const sc = gls[ni].scene; sc.updateMatrixWorld(true);
          const levels = [];
          sc.traverse(o => {
            if (!o.isMesh) return;
            const m = /_LOD(\d)$/.exec(o.name) || /_LOD(\d)$/.exec(o.parent?.name || '');
            if (!m) return;
            levels[+m[1]] = { geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone() };
            res.geometries.add(o.geometry);
            if (!res.materials.includes(o.material)) res.materials.push(o.material);
            for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (o.material[k] && !res.textures.includes(o.material[k])) res.textures.push(o.material[k]);
          });
          const size = PHOTO_KIT[n];
          res.photo.assets[n] = { levels: levels.filter(Boolean), radius: Math.max(...size) / 2,
            tint: n === 'namaqualand_cliff_02' ? [0.97, 0.94, 0.91] : [1.0, 0.97, 0.94] };
        });
        // the cells: one instanced mesh per (cell, asset, level), sized to the instances it may hold
        for (const it of res.photo.list) {
          const key = Math.floor(it.cx / 96) + ',' + Math.floor(it.cz / 96) + ',' + it.asset;
          if (!res.photo.cells.has(key)) res.photo.cells.set(key, { asset: it.asset, items: [], meshes: [] });
          res.photo.cells.get(key).items.push(it);
        }
        for (const cell of res.photo.cells.values()) {
          const A = res.photo.assets[cell.asset];
          cell.meshes = A.levels.map((L, k) => {
            const m = new T.InstancedMesh(L.geometry, L.material, cell.items.length);
            m.name = 'U2_Photo_' + cell.asset + '_L' + k; m.count = 0;
            m.castShadow = k === 0 && cell.items.some(item => !item.lookout); m.receiveShadow = true;     // only the near level casts (the shadow map covers ±75 m)
            m.setColorAt(0, col.setRGB(1, 1, 1)); m.userData.local = L.matrix;
            group.add(m); return m;
          });
        }
        state.counts.photo = { pieces: res.photo.list.length, cells: res.photo.cells.size };
      }
      // fallen blocks and rubble: instanced per kind, LOD buckets by distance
      const inst = (name, list, material, fix, levels) => levels.map(k => {
        const parts0 = lodOf(name, k);
        return parts0.map(p => {
          const m = new T.InstancedMesh(p.geometry, material || p.material, Math.max(1, list.length));
          m.name = 'U2_' + name + '_I' + k; m.count = 0;
          m.userData.local = fix ? fix.clone().multiply(p.matrix) : p.matrix;
          m.castShadow = k === 0; m.receiveShadow = true;
          m.setColorAt(0, col.setRGB(1, 1, 1));
          group.add(m); return m;                               // culled by its instances' bounds (computed per update)
        });
      });
      // stones: one low-poly rock (displaced icosahedron, flattened), one instanced draw within 70 m
      {
        const pg = new T.IcosahedronGeometry(1, 1), pp = pg.attributes.position;
        for (let i = 0; i < pp.count; i++) {
          const x = pp.getX(i), y = pp.getY(i), z = pp.getZ(i), k = 0.75 + 0.5 * hash(Math.round(x * 50 + 99), Math.round((y + z * 3) * 50 + 99));
          pp.setXYZ(i, x * k, Math.max(y * k * 0.62, -0.2), z * k);
        }
        pg.computeVertexNormals(); res.geometries.add(pg);
        const pm = new T.MeshStandardMaterial({ color: new T.Color(0.29, 0.245, 0.205), roughness: 0.95, metalness: 0, name: 'U2_Stones', flatShading: true });
        res.materials.push(pm);
        const im = new T.InstancedMesh(pg, pm, Math.max(1, comp.pebbles.length));
        im.name = 'U2_Stones_I0'; im.count = 0; im.userData.local = new T.Matrix4(); im.castShadow = false; im.receiveShadow = true;
        im.setColorAt(0, col.setRGB(1, 1, 1)); group.add(im);
        res.sets.push({ kind: 'Stones', list: comp.pebbles, levels: [[im]] });
      }
      for (const kind of ['StoneFragment', 'MasonryRubble', 'Rubble']) {
        const list = comp.blocks.filter(b => b.kind === kind);
        if (!list.length) continue;
        const ruin = kind !== 'Rubble';
        res.sets.push({ kind, list, levels: inst(kind, list, ruin ? null : mat, ruin ? pivot(kind) : null, ruin ? [0, 1] : [0, 1, 2]) });
      }
      dustFx = dust(T); group.add(dustFx.points);
      veilFx = veils(T, comp); group.add(veilFx.mesh);
      const far = backdrop(T, I); group.add(far);
      res.geometries.add(far.geometry); res.materials.push(far.material);
      ctx.root.add(group);
      // upload the textures now, spread over frames (no first-sight hitch)
      for (const t of [alb, nrh, ...res.textures]) { renderer.initTexture?.(t); await frame(); }
      state.ms.total = Math.round(performance.now() - t0);
      state.counts = { ...state.counts, relics: comp.relics.length, ruins: comp.ruins.length, blocks: comp.blocks.length, stones: comp.pebbles.length, colliders: comp.colliders.length,
        splatTexels: sp.texels, sculpt: geo && geo.stats };
      state.phase = 'ready'; state.loads++;
      lastBucket = null;
    }
    function release() {
      ctx.material().userData.setLayers(null);
      if (!res) return;
      group.removeFromParent();
      group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
      for (const g of res.geometries) g.dispose();
      for (const t of [res.alb, res.nrh, res.splatA, res.splatB, ...res.textures]) t.dispose();
      for (const m of res.materials) m.dispose();
      if (dustFx) { dustFx.points.geometry.dispose(); dustFx.points.material.dispose(); }
      if (veilFx) { veilFx.mesh.geometry.dispose(); veilFx.mesh.material.dispose(); }
      group.clear();
      res = null; dustFx = null; veilFx = null;
    }
    function unload() { state.phase = 'idle'; release(); state.unloads++; }

    // distance buckets for the instanced blocks (recomputed when the camera moved 6 m)
    let lastBucket = null;
    function bucket(set, cx, cz, edges) {
      const n = set.levels.length, counts = new Array(n).fill(0);
      for (const it of set.list) {
        const dd = Math.hypot(it.x - cx, it.z - cz);
        let k = 0; while (k < n && dd >= edges[k]) k++;
        if (k >= n) continue;
        q.setFromEuler(e.set(0, it.yaw, 0, 'YXZ'));
        for (const m of set.levels[k]) {
          tmp.compose(v.set(it.x, it.y, it.z), q, sc.setScalar(it.s)).multiply(m.userData.local);
          m.setColorAt(counts[k], col.setRGB(it.tint, it.tint, it.tint));
          m.setMatrixAt(counts[k], tmp);
        }
        counts[k]++;
      }
      set.levels.forEach((ms, k) => ms.forEach(m => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; if (counts[k]) m.computeBoundingSphere(); }));
      return counts;
    }

    // Photogrammetry LOD by apparent size (pixels of the piece's height on screen), with hysteresis: a piece moves
    // to a finer level above 1.15 × the threshold, back to a coarser one below 0.87 ×, so it never flickers.
    const PHOTO_PX = [360, 140, 50];
    const LOOKOUT_PX = [640, 180, 68]; // long flank pieces use their next LOD earlier
    function photoLod(cam, cx, cy, cz) {
      const P = res.photo, K = (innerHeight || 720) / (2 * Math.tan((cam.fov || 50) * Math.PI / 360));
      let changed = P.dirty;
      const counts = [0, 0, 0, 0];
      for (const it of P.list) {
        const A = P.assets[it.asset], n = A.levels.length;
        const d = Math.max(1, Math.hypot(it.cx - cx, it.y + it.h * 0.5 - cy, it.cz - cz)), px = it.h / d * K;
        const threshold = it.lookout ? LOOKOUT_PX : PHOTO_PX;
        let k = it.lod < 0 ? 0 : it.lod;
        if (it.lod < 0) { k = 0; while (k < n - 1 && px < threshold[k]) k++; }
        else {
          while (k > 0 && px > threshold[k - 1] * 1.15) k--;
          while (k < n - 1 && px < threshold[k] * 0.87) k++;
        }
        if (k !== it.lod) { it.lod = k; changed = true; }
        counts[k]++;
      }
      if (changed) {
        for (const cell of P.cells.values()) {
          const A = P.assets[cell.asset], cnt = cell.meshes.map(() => 0);
          for (const it of cell.items) {
            const m = cell.meshes[it.lod];
            q.setFromEuler(e.set(it.lean, it.yaw, it.roll || 0, 'YXZ'));
            tmp.compose(v.set(it.x, it.y, it.z), q, sc.set(it.sx ?? it.s, it.sy ?? it.s, it.sz ?? it.s)).multiply(m.userData.local);
            const tv = 0.96 + hash(Math.round(it.x * 13), Math.round(it.z * 13)) * 0.08;
            m.setColorAt(cnt[it.lod], col.setRGB(A.tint[0] * tv, A.tint[1] * tv, A.tint[2] * tv));
            m.setMatrixAt(cnt[it.lod]++, tmp);
          }
          cell.meshes.forEach((m, k) => { m.count = cnt[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; if (cnt[k]) m.computeBoundingSphere(); });
        }
        P.dirty = false;
      }
      return counts;
    }

    // the kit: per instance size, dip, yaw, roll; LOD by distance (near / mid / far)
    function kitBucket(set, cx, cz) {
      const counts = [0, 0, 0];
      for (const it of set.list) {
        // scree: small pieces, the light levels suffice (measured: LOD0 cost 106 k triangles for 84 stones)
        const dd = Math.hypot(it.x - cx, it.z - cz), k = dd < 20 ? 1 : dd < 220 ? 2 : -1;
        if (k < 0) continue;
        q.setFromEuler(e.set(it.dip, it.yaw, it.roll, 'YXZ'));
        sc.set(it.w / set.raw.x, it.h / set.raw.y, it.d / set.raw.z);
        for (const m of set.levels[k]) { tmp.compose(v.set(it.x, it.y, it.z), q, sc).multiply(m.userData.local); m.setMatrixAt(counts[k], tmp); }
        counts[k]++;
      }
      set.levels.forEach((ms, k) => ms.forEach(m => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; if (counts[k]) m.computeBoundingSphere(); }));
      return counts;
    }

    return {
      id: 'U2', state, comp, group,
      valleyLight, viewDirection: REF_D,
      // the sculpted surface (the world builds its sectors, normals and camera surface from it)
      visual: geo ? geo.vis : null,
      visualHeight: geo ? geo.visualHeight : null,
      visualRect: geo ? geo.rect : null,
      // streaming decision from Sîn's (or the boat's) local position
      update(x, z) {
        const dd = Math.hypot(x - CENTRE[0], z - CENTRE[1]);
        if (dd < LOAD && state.phase === 'idle') {
          pending = load().catch(err => { state.error = String(err && err.message || err); state.phase = 'failed'; console.error('[U2]', err); release(); });
        } else if (dd > UNLOAD && (state.phase === 'ready' || state.phase === 'loading')) unload();
      },
      // per frame: dust and instanced LOD from the camera
      frame(dt, camera) {
        if (state.phase !== 'ready' || !camera) return;
        ctx.root.worldToLocal(camLocal.copy(camera.position));
        dustFx.uniforms.uTime.value += dt;
        veilFx.uniforms.uTime.value += dt;
        dustFx.uniforms.uCam.value.copy(camLocal);
        if (!lastBucket || Math.hypot(camLocal.x - lastBucket[0], camLocal.z - lastBucket[1]) > 3) {
          lastBucket = [camLocal.x, camLocal.z];
          if (res.kit) state.counts.kitLod = res.kit.map(sk => kitBucket(sk, camLocal.x, camLocal.z));
          if (res.photo) state.counts.photoLod = photoLod(camera, camLocal.x, camLocal.y, camLocal.z);
          state.counts.blockLod = res.sets.map(s => bucket(s, camLocal.x, camLocal.z, s.kind === 'Stones' ? [55] : s.levels.length === 3 ? [30, 110, 250] : [22, 250]));
        }
      },
      ready: () => pending || Promise.resolve(),
      dispose() { state.phase = 'disposed'; release(); }
    };
  }

  root.SinIrkallaU2 = { create, plan, PHOTO_KIT, SLICE, sliceDist, RECT, SPLAT, PLAZA, REF, TRAIL, LOAD, UNLOAD, CENTRE, compose, splat };
})(typeof window !== 'undefined' ? window : globalThis);
