/* ABZU — the kingdom of the sweet waters, the chapter after Irkalla and Ganzir (phase 01: architectural blockout).
   ---------------------------------------------------------------------------------------------------------------
   Frame: 1 unit = 1 m, X east, Z south (north = −Z), Y up; the lake surface is Y = 0. The world is 600 m (E–W)
   by 800 m (N–S): X −300 … 300, Z −400 … 400. Stage space (the sealed-chapter envelope's local space) IS this
   frame: the world root sits at the envelope origin, unrotated.

     A1 Arrival gate and mooring   60×70   (0, 230)      A5 Sunken city            140×160  (200, −100)
     A2 Sacred lake               260×340  (0, 0)        A6 Waterfall valley       120×180  (−195, −115)
     A3 Palm beach                120×150  (−195, 100)   A7 Great Temple of Enki   120×140  (0, −255)
     A4 Sacred island              70×80   (0, −10)

   Six moorings (deck tops .5 m above the water, the boat system's height): M1 arrival, M2 palm beach, M3 island,
   M4 east bank (the land road to the sunken city), M5 waterfall valley, M6 temple.

   Blockout only: procedural terrain (one height field, streamed in 100 m sectors at two levels of detail), box and
   cylinder architecture in temporary colours, instanced placeholder vegetation, plane waterfalls. The Ganzir
   transit machine (assets/irkalla/u7/transit-machine.glb) stands at the arrival plaza at its original scale; the
   boat (assets/irkalla/boat.glb, irkalla-boat-runtime.js) and the water (irkalla-water.js) are the shared systems.
   Puzzles, guardians, combat and final materials are later phases: their rooms are prepared, nothing is scripted.

   Mounted by the sealed-chapter loader (palaceInterior.js → r3-sealed-zone.js) after the Ganzir crossing, by the
   Abzu checkpoint ("continue") and by the developer entry. Nothing of an earlier chapter is required. Classic
   script: reads window.THREE only inside mount(). */
(function (root) {
  'use strict';
  const SAVE = 'sin:abzu-world:v1';
  const WORLD = Object.freeze({ name: 'Abzu_World', minX: -300, maxX: 300, minZ: -400, maxZ: 400, cell: 2, sector: 100 });
  const NX = (WORLD.maxX - WORLD.minX) / WORLD.cell + 1, NZ = (WORLD.maxZ - WORLD.minZ) / WORLD.cell + 1;
  const MAX_SLOPE = 0.62, MAX_STEP = 0.6, WADE = -0.65, LEDGE = 2.6, DECK = 0.5, HEAD = 1.75;
  const BOAT_SCALE = .8, OAR_SCALE = .90;
  const BOAT = Object.freeze({ length: 8 * BOAT_SCALE, beam: 2.4 * BOAT_SCALE, speed: 16, reverse: 2.5 });
  const AREA = Object.freeze({
    A1: { c: [0, 230], size: [60, 70] }, A2: { c: [0, 0], size: [260, 340] }, A3: { c: [-195, 100], size: [120, 150] },
    A4: { c: [0, -10], size: [70, 80] }, A5: { c: [200, -100], size: [140, 160] }, A6: { c: [-195, -115], size: [120, 180] },
    A7: { c: [0, -255], size: [120, 140] }
  });
  // the gate frame (the Ganzir transit room's local frame, unrotated: its +Z runs into the ring, here to the south)
  const GATE_FRAME = Object.freeze([0, 4.0, 238]);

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
  function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // oriented box: centre, half extents, yaw (local +z → world (sin yaw, cos yaw)), vertical span
  function obb(cx, cz, hx, hz, yaw, y0, y1, tag) { return { cx, cz, hx, hz, yaw, c: Math.cos(yaw), s: Math.sin(yaw), y0, y1, tag }; }
  function toBox(b, x, z) { const dx = x - b.cx, dz = z - b.cz; return [dx * b.c - dz * b.s, dx * b.s + dz * b.c]; }
  const rot = (yaw, u, v) => [u * Math.cos(yaw) + v * Math.sin(yaw), -u * Math.sin(yaw) + v * Math.cos(yaw)];
  function inBox(b, x, z, pad = 0) { const [u, v] = toBox(b, x, z); return Math.abs(u) <= b.hx + pad && Math.abs(v) <= b.hz + pad; }
  function boxSD(b, x, z) { const [u, v] = toBox(b, x, z), qx = Math.abs(u) - b.hx, qz = Math.abs(v) - b.hz; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0); }

  // ============================================================================ the lake (A2)
  // A heart-shaped basin: narrow to the south (the arrival), two broad lobes, the temple bay to the north.
  const SHORE_POINTS = [[0, 174], [32, 166], [70, 144], [104, 116], [126, 84], [134, 48], [132, 6], [128, -40], [120, -88],
    [104, -126], [70, -156], [34, -170], [0, -178], [-34, -170], [-70, -158], [-110, -140], [-132, -104], [-136, -60],
    [-132, -14], [-130, 34], [-134, 84], [-120, 118], [-88, 146], [-46, 166]];
  const SHORE = (() => {                       // closed Catmull–Rom, ~4 m segments
    const out = [], n = SHORE_POINTS.length;
    for (let i = 0; i < n; i++) {
      const p0 = SHORE_POINTS[(i - 1 + n) % n], p1 = SHORE_POINTS[i], p2 = SHORE_POINTS[(i + 1) % n], p3 = SHORE_POINTS[(i + 2) % n];
      const steps = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 4));
      for (let k = 0; k < steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        out.push([0, 1].map(a => .5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3)));
      }
    }
    return out;
  })();
  const SHORE_BOX = SHORE.reduce((b, [x, z]) => [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z)], [Infinity, -Infinity, Infinity, -Infinity]);
  function shoreSD(x, z) {                     // signed distance to the shoreline, negative inside the lake
    let d = Infinity, inside = false;
    for (let i = 0, j = SHORE.length - 1; i < SHORE.length; j = i++) {
      const [ax, az] = SHORE[j], [bx, bz] = SHORE[i], ex = bx - ax, ez = bz - az;
      const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1);
      const dd = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (dd < d) d = dd;
      if ((az > z) !== (bz > z) && x < ax + (z - az) / (bz - az) * ex) inside = !inside;
    }
    return inside ? -d : d;
  }
  // A4: the sacred island, and two small rock islets clear of every sailing line between the moorings
  const ISLAND = Object.freeze({ cx: 0, cz: -10, rx: 34, rz: 39 });
  const ISLETS = [[-70, 30, 8], [75, -80, 7]];
  const islandSD = (x, z) => (Math.hypot((x - ISLAND.cx) / ISLAND.rx, (z - ISLAND.cz) / ISLAND.rz) - 1) * Math.min(ISLAND.rx, ISLAND.rz);
  const lakeBed = d => -(0.9 + 1.4 * sstep(0, 5, -d) + 9.5 * sstep(5, 75, -d));        // 1 m at the shore, 12 m offshore

  // ============================================================================ the plan
  // boxes      architecture (visual), each with a material key; solid ones are also colliders
  // colliders  { obb / disc, y0, y1, top(x, z), cam, tag } — walkable tops (pads, decks, ramps) and solids alike
  // zones      terrain shaping: { box | disc, target(x, z), blend, paint, stage } applied in stage order
  // paths      polylines [x, z, y] with a width: terrain flattened along them, painted
  const PAINT = { natural: 0, dirt: 1, paving: 2, sand: 3, lush: 4, mud: 5, rock: 6 };
  function buildPlan() {
    const boxes = [], colliders = [], zones = [], paths = [], discs = [], columns = [], moorings = [], falls = [], pools = [];
    const steps = [], markers = [];
    const box = (cx, cz, w, d, y0, y1, mat, opt = {}) => {
      const b = { cx, cz, w, d, y0, y1, yaw: opt.yaw || 0, mat };
      boxes.push(b);
      if (opt.solid !== false) {
        const c = obb(cx, cz, w / 2, d / 2, b.yaw, y0, y1, opt.tag || mat);
        c.cam = opt.cam !== false && y1 - y0 > .9 && Math.max(w, d) > 1.5;
        c.ceiling = !!opt.ceiling;
        colliders.push(c);
      }
      return b;
    };
    const zone = (z) => { zones.push(Object.assign({ blend: 6, stage: 1, paint: null }, z)); };
    // a walkable stone pad: visual slab, collider, the terrain just below its top
    function pad(cx, cz, w, d, top, mat = 'paving', opt = {}) {
      const base = opt.base ?? top - Math.max(1.2, opt.depth || 0);
      box(cx, cz, w, d, base, top, mat, { yaw: opt.yaw, tag: opt.tag || 'pad', cam: opt.cam });
      zone({ b: obb(cx, cz, w / 2 + .6, d / 2 + .6, opt.yaw || 0), target: top - .1, blend: opt.blend ?? 6, stage: opt.stage ?? 2, paint: opt.paint ?? PAINT.paving });
    }
    function disc(cx, cz, r, top, mat = 'paving', opt = {}) {
      const base = opt.base ?? top - 1.2;
      discs.push({ cx, cz, r, y0: base, y1: top, mat });
      colliders.push({ disc: true, cx, cz, r, y0: base, y1: top, tag: opt.tag || 'disc', cam: false });
      zone({ disc: [cx, cz, r + .6], target: top - .1, blend: opt.blend ?? 6, stage: opt.stage ?? 2, paint: PAINT.paving });
    }
    // stairs from the low end (lx, lz) upward along yaw: risers ≈ .2 m, treads .36 m; one ramp collider, cheek walls
    function stairs(lx, lz, yaw, width, yLow, yHigh, opt = {}) {
      const n = Math.max(1, Math.round((yHigh - yLow) / .2)), riser = (yHigh - yLow) / n, tread = opt.tread || .36, run = n * tread;
      const [dx, dz] = rot(yaw, 0, 1), cx = lx + dx * run / 2, cz = lz + dz * run / 2;
      for (let i = 0; i < n; i++) {
        const v = -run / 2 + (i + .5) * tread, [ox, oz] = rot(yaw, 0, v);
        steps.push({ cx: cx + ox, cz: cz + oz, w: width, d: tread + .02, y0: yLow - 1, y1: yLow + riser * (i + 1), yaw, mat: opt.mat || 'stone' });
      }
      const ramp = obb(cx, cz, width / 2, run / 2, yaw, yLow - 1, yHigh, 'stairs');
      ramp.ramp = [yLow, yHigh]; ramp.cam = false;
      colliders.push(ramp);
      zone({ b: obb(cx, cz, width / 2 + .8, run / 2 + .2, yaw), target: (x, z) => { const [, v] = toBox(ramp, x, z); return lerp(yLow, yHigh, clamp((v + run / 2) / run, 0, 1)) - .3; }, blend: 1.5, stage: 4, paint: PAINT.paving });
      if (opt.cheeks !== false) for (const s of [-1, 1]) {
        const [ox, oz] = rot(yaw, s * (width / 2 + .35), 0);
        const cheek = obb(cx + ox, cz + oz, .35, run / 2, yaw, yLow - 1, yHigh + .8, 'stair cheek');
        cheek.ramp = [yLow + .8, yHigh + .8]; cheek.cam = false;
        colliders.push(cheek);
        boxes.push({ cx: cx + ox, cz: cz + oz, w: .7, d: run, y0: yLow - 1, y1: yHigh + .8, yaw, mat: 'stoneDark', slope: [yLow + .8, yHigh + .8] });
      }
      return { end: [lx + dx * run, lz + dz * run], run };
    }
    // a hollow building: four walls (an opening per door), a roof slab; interior floor = the pad under it
    function building(cx, cz, w, d, base, h, opt = {}) {
      const t = opt.wall || 1.2, mat = opt.mat || 'brick', top = base + h;
      if (!opt.interior) { box(cx, cz, w, d, base - 1, top, mat, { tag: 'building' }); return; }
      const door = opt.door || { side: 'S', width: 4, height: Math.min(6, h - 1.5) };
      const sides = { N: [cx, cz - d / 2 + t / 2, w, t], S: [cx, cz + d / 2 - t / 2, w, t], W: [cx - w / 2 + t / 2, cz, t, d - 2 * t], E: [cx + w / 2 - t / 2, cz, t, d - 2 * t] };
      for (const [side, [x, z, ww, dd]] of Object.entries(sides)) {
        if (side !== door.side) { box(x, z, ww, dd, base - 1, top, mat, { tag: 'wall' }); continue; }
        const along = ww > dd, len = along ? ww : dd, half = (len - door.width) / 2;
        for (const s of [-1, 1]) {
          const off = s * (door.width / 2 + half / 2);
          box(along ? x + off : x, along ? z : z + off, along ? half : ww, along ? dd : half, base - 1, top, mat, { tag: 'wall' });
        }
        box(x, z, along ? door.width : ww, along ? dd : door.width, base + door.height, top, mat, { tag: 'lintel', solid: true, cam: true });
      }
      box(cx, cz, w, d, top - .6, top + .2, opt.roof || 'stoneDark', { tag: 'roof', ceiling: true });
      if (opt.trim) box(cx, cz, w + .4, d + .4, top - 1.3, top - .9, 'lapis', { solid: false });
    }
    function column(x, z, r, base, h, mat = 'stone') {
      columns.push({ x, z, r, y0: base, y1: base + h, mat });
      const c = obb(x, z, r * .92, r * .92, 0, base, base + h, 'column'); c.cam = r > .7; colliders.push(c);
    }
    // a mooring: the deck (18×6 unless given) from the quay root (rx, rz) out over the water along yaw;
    // its basin keeps a berth and manoeuvring water at every side; the landing behind it is the area's own pad
    function mooring(id, rx, rz, yaw, length = 18, width = 6) {
      const [dx, dz] = rot(yaw, 0, 1), cx = rx + dx * length / 2, cz = rz + dz * length / 2;
      const b = obb(cx, cz, width / 2, length / 2, yaw, -2.5, DECK, 'mooring');
      const [bx, bz] = rot(yaw, 0, 5.2);
      const basin = obb(cx + bx, cz + bz, 16, length / 2 + 5.4, yaw);
      const [tx, tz] = rot(yaw, 0, length / 2);
      moorings.push({ id, b, yaw, basin, root: [rx, rz], tip: [cx + tx, cz + tz], length, width });
      b.cam = false;
      colliders.push(b);
      return moorings[moorings.length - 1];
    }
    const wall = (x0, z0, x1, z1, base, h, thick = .8, mat = 'brick', opt = {}) => {
      const len = Math.hypot(x1 - x0, z1 - z0), yaw = Math.atan2(x1 - x0, z1 - z0);
      return box((x0 + x1) / 2, (z0 + z1) / 2, thick, len, base, base + h, mat, { yaw, tag: opt.tag || 'wall' });
    };
    const path = (pts, width, paint = PAINT.dirt, blend = 5) => paths.push({ pts, width, paint, blend });

    // ------------------------------------------------------------------ A1: arrival gate and mooring
    // The plaza rises 4 m over the water; the transit gate stands on its round platform at the south end, its
    // ring facing north over the lake; one stair and the paved road lead down to the shore and the arrival deck.
    zone({ b: obb(0, 226, 34, 44, 0), target: 3.2, blend: 18, stage: 1, paint: null });
    pad(0, 238, 35, 35, 4.0, 'paving', { blend: 9 });
    disc(0, 249, 6, 4.4, 'gateStone', { tag: 'gate platform', blend: 3 });
    const gateHit = obb(0, GATE_FRAME[2] + 10.58, 4.28, 1.48, 0, 4.4, 12.4, 'transit gate'); gateHit.cam = true; colliders.push(gateHit);
    for (const s of [-1, 1]) {                          // parapets, the north edge open for the stair
      wall(s * 17.2, 220.8, s * 17.2, 255.2, 4.0, 1.0, .6, 'stone', { tag: 'parapet' });
      wall(s * 4.6, 220.8, s * 17.2, 220.8, 4.0, 1.0, .6, 'stone', { tag: 'parapet' });
      box(s * 6.6, 222.6, 3, 3, 3.5, 12.5, 'stoneDark', { tag: 'pylon' });           // pylons over the stair head
      box(s * 6.6, 222.6, 3.4, 3.4, 12.5, 13.1, 'lapis', { solid: false });
      box(s * 14.6, 252.6, 2, 2, 4.0, 10.0, 'stoneDark', { tag: 'obelisk' });
    }
    wall(-17.2, 255.2, 17.2, 255.2, 4.0, 1.0, .6, 'stone', { tag: 'parapet' });
    stairs(0, 215.1, 0, 8, 1.0, 4.0);
    pad(0, 205.55, 8, 19.1, 1.0, 'paving', { blend: 5 });
    pad(0, 187, 35, 18, 1.0, 'paving', { base: -3, blend: 7, tag: 'quay' });
    for (const s of [-1, 1]) box(s * 9, 203, 1.4, 1.4, 1.0, 4.2, 'stoneDark', { tag: 'post' });
    mooring('M1', 0, 178, Math.PI);

    // ------------------------------------------------------------------ A3: palm beach
    mooring('M2', -133, 100, Math.PI / 2);
    zone({ b: obb(-143, 100, 11, 21, 0), target: 1.0, blend: 9, stage: 1, paint: PAINT.sand });          // the beach 40×20
    pad(-137, 100, 8, 10, 1.0, 'paving', { base: -3, blend: 3, tag: 'quay' });
    zone({ b: obb(-240, 110, 22, 30, .3), target: 12, blend: 22, stage: 1, paint: PAINT.lush });          // the natural rise to the west
    zone({ disc: [-205, 38, 24], target: 7.0, blend: 12, stage: 1, paint: PAINT.dirt });                  // ruins hill
    pad(-192.5, 99.5, 45, 55, 3.0, 'paving', { blend: 9 });                                               // main plaza 45×55
    pad(-205, 152, 30, 35, 6.0, 'paving', { blend: 8 });                                                  // secondary 30×35
    path([[-148, 100, 1.0], [-160, 100, 2.0], [-170, 100, 3.0]], 8, PAINT.dirt);
    path([[-180, 127, 3.0], [-184, 140, 4.8], [-192, 150, 6.0]], 5, PAINT.dirt);
    path([[-186, 72, 3.0], [-180, 62, 5.0], [-192, 52, 7.0]], 5, PAINT.dirt);
    zone({ b: obb(-205, 38, 18.5, 20.5, 0), target: 7.0, blend: 6, stage: 2, paint: PAINT.dirt });         // ruins area 35×40
    const r3 = rng(31);
    for (const [x0, z0, x1, z1, h] of [[-221, 22, -221, 40, 3.2], [-221, 46, -221, 56, 2.4], [-219, 57, -205, 57, 3.6], [-200, 57, -196, 57, 2.0],
      [-212, 30, -200, 30, 2.6], [-200, 30, -200, 42, 3.8], [-190, 22, -190, 36, 2.2], [-214, 47, -207, 47, 2.0]]) wall(x0, z0, x1, z1, 7.0, h, 1.0, 'ruin');
    for (let i = 0; i < 6; i++) column(-214 + i * 3.6 + r3(), 20 + r3() * 3, .55, 7.0, 1.6 + r3() * 3.4, 'ruin');
    for (const [x0, z0, x1, z1] of [[-214.6, 73, -214.6, 92], [-214.6, 107, -214.6, 126], [-213, 126.6, -197, 126.6], [-213, 72.4, -200, 72.4]]) wall(x0, z0, x1, z1, 3.0, 2.2, .8, 'brick', { tag: 'plaza wall' });
    box(-205, 152, 8, 8, 6.0, 6.8, 'stoneDark', { tag: 'altar' });

    // ------------------------------------------------------------------ A4: the sacred island
    mooring('M3', 33, -10, Math.PI / 2, 14, 6);
    pad(29, -10, 8, 12, 1.0, 'paving', { base: -3, blend: 3, tag: 'quay' });
    disc(0, 2, 20.5, 3.98, 'path', { blend: 7 });                       // the ring path (r 15 … 20.5)
    disc(0, 2, 15, 4.0, 'paving', { blend: 1 });                        // the round plaza, 30 m
    stairs(25, -10, -Math.PI / 2, 5, 1.0, 4.0);
    pad(17.3, -10, 4.6, 5, 4.0, 'paving', { blend: 2 });
    pad(0, -28, 24, 28, 4.5, 'stone', { blend: 5 });                    // the platform 24×28
    building(0, -29, 18, 22, 4.5, 9, { interior: true, mat: 'shrine', door: { side: 'S', width: 4, height: 6 }, trim: true });
    for (const s of [-1, 1]) box(s * 6, -13.4, 1.2, 1.2, 4.5, 8.5, 'lapis', { tag: 'post' });

    // ------------------------------------------------------------------ A5: the sunken city, by land from the east bank
    mooring('M4', 128, 75, -Math.PI / 2);
    pad(134, 75, 12, 20, 1.0, 'paving', { base: -3, blend: 4, tag: 'quay' });
    zone({ b: obb(200, -100, 70, 85, 0), target: 2.0, blend: 16, stage: 1, paint: PAINT.dirt });
    zone({ b: obb(195, -100, 55, 60, 0), target: null, blend: 0, stage: 1, paint: null, reserve: true });   // the city's streets: no trees
    pad(195, -70, 45, 50, 2.1, 'paving', { blend: 4 });                 // central plaza 45×50
    pad(235, -140, 30, 40, 2.1, 'paving', { blend: 4 });                // secondary 30×40
    path([[140, 75, 1.0], [165, 58, 2.5], [182, 22, 2.6], [190, -5, 2.2], [195, -45, 2.1]], 7, PAINT.dirt);
    path([[182, 22, 2.6], [215, 32, 4.5], [238, 42, 7.2]], 5, PAINT.dirt);
    path([[190, -5, 2.2], [232, -22, 2.2], [240, -42, 2.1]], 4, PAINT.dirt);
    disc(245, 45, 11, 7.2, 'paving', { blend: 8 });                     // the grove terrace on the southeast hill
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; column(245 + Math.cos(a) * 9.5, 45 + Math.sin(a) * 9.5, .6, 7.2, 4.5, 'stone'); }
    // canals, a sunken court one can wade, a drowned quarter; a sill at the lake keeps the boat out
    const canal = (x0, z0, x1, z1, w, bed) => zones.push({ seg: [x0, z0, x1, z1, w / 2], target: bed, blend: 1.2, stage: 5, paint: PAINT.mud });
    canal(112, -106, 262, -106, 10, -1.8);
    canal(226, -101, 226, -38, 7, -1.4);
    zones.push({ b: obb(160, -125, 15, 11, 0), target: -1.6, blend: 1.5, stage: 5, paint: PAINT.mud });     // drowned quarter (≈ 3 m)
    zones.push({ b: obb(152, -86, 8, 8, 0), target: -0.45, blend: 2.5, stage: 5, paint: PAINT.mud });        // sunken court (wade)
    zones.push({ b: obb(119, -106, 8, 7, 0), target: -0.8, blend: 2, stage: 7, paint: PAINT.mud });          // the canal's sill
    for (const s of [-1, 1]) {                                          // canal edging
      wall(132, -106 + s * 5.4, 175, -106 + s * 5.4, -1.8, 3.9, .8, 'stoneDark', { tag: 'canal edge' });
      wall(190 + 2.5, -106 + s * 5.4, 232, -106 + s * 5.4, -1.8, 3.9, .8, 'stoneDark', { tag: 'canal edge' });
      wall(240, -106 + s * 5.4, 262, -106 + s * 5.4, -1.8, 3.9, .8, 'stoneDark', { tag: 'canal edge' });
      wall(226 + s * 3.9, -101, 226 + s * 3.9, -73.5, -1.4, 3.5, .8, 'stoneDark', { tag: 'canal edge' });
      wall(226 + s * 3.9, -66.5, 226 + s * 3.9, -38, -1.4, 3.5, .8, 'stoneDark', { tag: 'canal edge' });
    }
    const bridge = (cx, cz, w, d, yaw = 0) => {
      pad(cx, cz, w, d, 2.4, 'bridge', { base: 1.7, yaw, blend: 0, stage: 0, cam: false });
      for (const s of [-1, 1]) { const [ox, oz] = rot(yaw, s * (w / 2 - .25), 0); box(cx + ox, cz + oz, .5, d, 2.4, 3.4, 'stoneDark', { yaw, tag: 'rail', cam: false }); }
    };
    bridge(235, -106, 5, 16);                                           // secondary plaza ↔ east district
    bridge(181, -106, 4, 16);                                           // central plaza ↔ north quarter
    bridge(226, -70, 6, 12, Math.PI / 2);                               // central plaza ↔ east district
    building(160, -65, 18, 24, 2.0, 10, { interior: true, door: { side: 'E', width: 4, height: 6 }, trim: true });   // B1
    building(195, -140, 16, 20, 2.0, 8, { interior: true, door: { side: 'S', width: 4, height: 5.5 } });              // B2, roof stair
    stairs(204.6, -128.6, Math.PI, 3, 2.0, 10.0, { cheeks: false });
    pad(204.6, -144.4, 3, 2.8, 10.0, 'stone', { base: 9.4, blend: 0, stage: 0 });
    for (const z of [-130, -136, -142]) box(206.4, z, .4, .4, 10, 11, 'stoneDark', { tag: 'rail', cam: false });
    building(258, -140, 12, 15, 2.0, 6);                                // B3
    building(250, -70, 18, 22, 2.0, 12, { interior: true, door: { side: 'W', width: 5, height: 7 }, trim: true });   // B4
    building(250, -32, 14, 16, 2.0, 7);                                 // B5
    building(160, -125, 12, 15, -1.6, 5.2, { mat: 'ruin' });            // B6, standing in the drowned quarter
    building(165, -30, 15, 18, 2.0, 9);                                 // B7
    building(237, -172, 20, 18, 2.0, 11, { interior: true, door: { side: 'S', width: 5, height: 7 } });             // B8
    for (const [x, z, h] of [[176, -50, 6], [176, -92, 4.5], [214, -50, 5.5], [214, -92, 2.5], [198, -92, 3.5], [184, -50, 1.8]]) column(x, z, .9, 2.1, h, 'stone');
    for (const [x0, z0, x1, z1, h] of [[150, -18, 162, -18, 3], [178, -16, 186, -16, 2.2], [262, -20, 262, -52, 3.6], [140, -40, 140, -54, 2.4]]) wall(x0, z0, x1, z1, 2.0, h, 1.0, 'ruin');

    // ------------------------------------------------------------------ A6: the waterfall valley
    mooring('M5', -131, -115, Math.PI / 2);
    pad(-137, -115, 12, 20, 1.0, 'paving', { base: -3, blend: 4, tag: 'quay' });
    zone({ disc: [-228, -150, 45], target: (x, z) => 28 + 26 * fbm(x / 40, z / 40), blend: 30, stage: 1, paint: PAINT.rock });   // the valley's mountains (25–60 m)
    zone({ disc: [-150, -160, 16], target: 12, blend: 24, stage: 1, paint: PAINT.lush });              // the hillside the mountain path climbs
    zone({ disc: [-112, -214, 26], target: 12.5, blend: 30, stage: 1, paint: PAINT.lush });            // the ridge the temple road follows
    zone({ b: obb(-221, -95, 30, 30, 0), target: 14, blend: 6, stage: 1, paint: PAINT.rock });             // the ledge over fall A
    zone({ b: obb(-176, -138, 18, 18, 0), target: 1.0, blend: 5, stage: 2, paint: PAINT.lush });          // the valley floor under fall B
    pad(-170, -95, 40, 50, 2.0, 'paving', { blend: 4 });                // lower plaza 40×50
    pad(-175, -180, 35, 45, 20.0, 'paving', { blend: 6, depth: 3 });    // upper plaza 35×45
    path([[-143, -112, 1.0], [-150, -106, 2.0]], 6, PAINT.dirt);
    path([[-153, -121, 2.0], [-140, -136, 7.5], [-141, -154, 13.5], [-152, -166, 19.0], [-159, -170, 20.0]], 6, PAINT.dirt, 4);
    // the cave behind fall A: 18 wide, 25 deep, 8 high, cut into a rock mass
    zones.push({ b: obb(-204.5, -95, 12.5, 9, 0), target: 1.95, blend: .5, stage: 4, paint: PAINT.rock });
    box(-203.5, -112, 23, 16, 0, 14, 'rock', { tag: 'cliff' });
    box(-203.5, -78, 23, 16, 0, 14, 'rock', { tag: 'cliff' });
    box(-224, -95, 14, 50, 0, 14, 'rock', { tag: 'cliff' });
    box(-204.5, -95, 25, 18, 10, 14.2, 'rock', { tag: 'cave roof', ceiling: true });
    falls.push({ x: -191.2, z: -95, yaw: -Math.PI / 2, width: 6, top: 14, bottom: 2 });                  // A: 12 m, the cave behind
    pools.push({ x: -187.5, z: -95, w: 5, d: 12, y: 2.25 });
    box(-187.5, -88.7, 5.6, .6, 2.0, 2.4, 'stoneDark', { tag: 'pool rim', cam: false });
    box(-187.5, -101.3, 5.6, .6, 2.0, 2.4, 'stoneDark', { tag: 'pool rim', cam: false });
    box(-184.8, -95, .6, 13.2, 2.0, 2.4, 'stoneDark', { tag: 'pool rim', cam: false });
    box(-177.5, -158.6, 35, 4.2, 0, 20, 'rock', { tag: 'cliff' });                                         // the upper plaza's cliff
    falls.push({ x: -180, z: -156.2, yaw: 0, width: 8, top: 21.2, bottom: 1.0 });                        // B: 20 m
    pools.push({ x: -180, z: -151, w: 12, d: 9, y: 1.35, bed: 0.75 });
    zones.push({ b: obb(-180, -151, 6, 4.5, 0), target: 0.75, blend: 1, stage: 4, paint: PAINT.mud });
    box(-205, -180, 21, 50, 15, 50, 'rock', { tag: 'cliff' });                                             // the mountain wall west
    falls.push({ x: -194.2, z: -184, yaw: Math.PI / 2, width: 12, top: 50, bottom: 20 });               // C: 30 m
    pools.push({ x: -189.5, z: -184, w: 7, d: 14, y: 20.3 });
    box(-189.5, -191.3, 7.6, .6, 20, 20.45, 'stoneDark', { tag: 'pool rim', cam: false });
    box(-189.5, -176.7, 7.6, .6, 20, 20.45, 'stoneDark', { tag: 'pool rim', cam: false });
    box(-185.7, -184, .6, 15.2, 20, 20.45, 'stoneDark', { tag: 'pool rim', cam: false });
    stairs(-170, -186, Math.PI, 4, 20.0, 25.0);                         // the lookout (25 m)
    pad(-170, -199.5, 10, 8, 25.0, 'stone', { base: 19, blend: 2 });
    for (const [x, z, w, d, h] of [[-185, -74, 8, 1.2, 3], [-160, -74, 6, 1.2, 2.5], [-152, -88, 1.2, 6, 3.5]]) box(x, z, w, d, 2.0, 2.0 + h, 'rock', { tag: 'ledge' });   // climbing ledges, later
    // the land road to the temple (≈ 126 m), gateposts at its two ends
    path([[-160, -197, 20.0], [-120, -212, 16.5], [-80, -222, 11.0], [-34, -225, 6.0]], 6, PAINT.dirt, 6);
    for (const [x, z, y] of [[-158, -193.5, 20], [-158, -200.5, 20], [-37, -221.6, 6], [-37, -228.4, 6]]) box(x, z, 1.2, 1.2, y - .5, y + 4, 'stoneDark', { tag: 'gatepost' });

    // ------------------------------------------------------------------ A7: the Great Temple of Enki
    mooring('M6', 0, -178, 0, 22, 7);
    pad(0, -182, 30, 8, 1.0, 'paving', { base: -3, blend: 4, tag: 'quay' });
    zone({ b: obb(0, -330, 36, 66, 0), target: 14.9, blend: 14, stage: 1, paint: PAINT.rock });
    pad(0, -295.9, 80, 65, 15.0, 'temple', { base: 0, blend: 10, stage: 2 });                              // terrace 80×65
    pad(0, -217.5, 70, 45, 6.0, 'paving', { blend: 8, stage: 3 });                                        // forecourt 70×45
    stairs(0, -186, Math.PI, 10, 1.0, 6.0);                                                               // mooring → forecourt (10 m)
    stairs(0, -240, Math.PI, 14, 6.0, 9.0);                                                               // the main stair, 14 m, three flights
    pad(0, -247.2, 14, 3.6, 9.0, 'stone', { base: 5, blend: 1, stage: 4 });
    stairs(0, -249, Math.PI, 14, 9.0, 12.0);
    pad(0, -256.2, 14, 3.6, 12.0, 'stone', { base: 5, blend: 1, stage: 4 });
    stairs(0, -258, Math.PI, 14, 12.0, 15.0);
    for (const s of [-1, 1]) {                                                                            // terrace parapets
      wall(s * 8.2, -263.8, s * 39.6, -263.8, 15, 1.1, .6, 'temple', { tag: 'parapet' });
      wall(s * 39.6, -263.8, s * 39.6, -328, 15, 1.1, .6, 'temple', { tag: 'parapet' });
      for (const z of [-200, -235]) box(s * 34, z, 1.5, 1.5, 6, 10, 'lapis', { tag: 'post' });
    }
    pad(0, -361.5, 60, 67, 15.0, 'temple', { base: 8, blend: 6, stage: 2 });                          // the floor of the complex behind the terrace
    temple(box, column);

    // ------------------------------------------------------------------ the lake's islets
    for (const [x, z, r] of ISLETS) for (let i = 0; i < 4; i++) {
      const a = i * 1.9 + x, rr = r * (.35 + .2 * i / 4);
      box(x + Math.cos(a) * rr * .8, z + Math.sin(a) * rr * .8, rr * 1.2, rr, -2, 2.2 + i * .7, 'rock', { yaw: a, tag: 'islet rock' });
    }

    const spawns = {
      // A1: the ring 6 m behind Sîn, the follow camera's arm clear in front of the gate (no rise over it)
      A1: [0, 4.4, 242.6, Math.PI], A2: [0, DECK, 163, Math.PI], A3: [-146, 1.0, 100, -Math.PI / 2],
      A4: [28, 1.0, -10, -Math.PI / 2], A5: [195, 2.1, -50, Math.PI], A6: [-160, 2.0, -96, -Math.PI / 2], A7: [0, 6.0, -205, Math.PI]
    };
    // where Sîn stands when the boat waits at a mooring (the Abzu checkpoint)
    const landings = { M1: [0, 1.0, 184, Math.PI], M2: [-140, 1.0, 100, Math.PI / 2], M3: [27, 1.0, -10, Math.PI / 2],
      M4: [136, 1.0, 75, -Math.PI / 2], M5: [-139, 1.0, -115, Math.PI / 2], M6: [0, 1.0, -184, 0] };
    return { boxes, colliders, zones, paths, discs, columns, steps, moorings, falls, pools, spawns, landings, markers };
  }

  // The temple of Enki: a 55×65 block (its gatehouse 4 m proud of the front), rooms cut out of a 1 m occupancy
  // grid and the remaining solid merged into boxes; stepped tiers above (38 m over the terrace).
  function temple(box, column) {
    const X0 = -30, Z0 = -283, W = 60, D = 112, FLOOR = 15;
    const grid = new Float64Array(W * D).fill(-1);                       // top of solid per cell, −1 = outside
    const fill = (x0, z0, x1, z1, top) => { for (let j = Math.max(0, Math.floor(Z0 - z0)); j < Math.min(D, Math.ceil(Z0 - z1)); j++) for (let i = Math.max(0, Math.floor(x0 - X0)); i < Math.min(W, Math.ceil(x1 - X0)); i++) grid[j * W + i] = top; };
    const rooms = [];
    const room = (name, x0, z0, x1, z1, h) => { rooms.push({ name, x0, z0, x1, z1, h }); fill(x0, z0, x1, z1, 0); };
    const doorTops = new Set();
    const door = (x0, z0, x1, z1, h) => { doorTops.add(FLOOR + h + .001); fill(x0, z0, x1, z1, FLOOR + h + .001); };   // an opening under its lintel
    fill(-12, -283, 12, -287, FLOOR + 15);                                  // gatehouse
    fill(-27.5, -287, 27.5, -352, FLOOR + 22);                              // main block 55×65
    fill(-13, -334, 13, -358, FLOOR + 15);                                  // the back annex (puzzle room)
    fill(-17, -358, 17, -394, FLOOR + 17);                                  // the guardian arena's enclosure
    room('entrance hall', -8, -285.5, 8, -297.5, 13);                      // 16×12
    room('main hall', -17, -298.5, 17, -328.5, 18);                        // 34×30, 18 m
    room('west corridor', -23, -290, -18, -334, 7);
    room('east corridor', 18, -290, 23, -334, 7);
    room('west passage', -18, -290, -8, -294, 6);
    room('east passage', 8, -290, 18, -294, 6);
    room('back corridor', -23, -329.5, 23, -334, 7);
    room('puzzle room', -11, -335.5, 11, -355.5, 10);                      // 22×20
    room('guardian arena', -15, -360, 15, -392, 15);                       // 30×32, 15 m (behind the sealed wall)
    door(-4, -283, 4, -285.5, 12);                                          // entrance 8×12
    door(-4, -297.5, 4, -298.5, 12);
    door(-18, -310, -17, -314, 6); door(17, -310, 18, -314, 6);
    door(-3, -328.5, 3, -329.5, 10);
    door(-3, -334, 3, -335.5, 8);
    door(-4, -355.5, 4, -360, 10);                                          // the sealed passage to the arena
    // merge equal-top solid cells into boxes (rows, then runs down)
    const used = new Uint8Array(W * D);
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      const k = j * W + i, top = grid[k];
      if (top < 0 || used[k]) continue;
      let i1 = i; while (i1 + 1 < W && grid[j * W + i1 + 1] === top && !used[j * W + i1 + 1]) i1++;
      let j1 = j;
      outer: while (j1 + 1 < D) { for (let q = i; q <= i1; q++) if (grid[(j1 + 1) * W + q] !== top || used[(j1 + 1) * W + q]) break outer; j1++; }
      for (let jj = j; jj <= j1; jj++) for (let q = i; q <= i1; q++) used[jj * W + q] = 1;
      const x0 = X0 + i, x1 = X0 + i1 + 1, z0 = Z0 - j, z1 = Z0 - j1 - 1;
      if (top === 0) continue;
      if (doorTops.has(top)) { box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z0 - z1, top, blockTop((x0 + x1) / 2, (z0 + z1) / 2), 'temple', { tag: 'lintel' }); continue; }
      box((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z0 - z1, FLOOR - .5, top, 'temple', { tag: 'temple wall' });
    }
    function blockTop(x, z) { return z > -287 ? FLOOR + 15 : z > -334 || Math.abs(x) > 13 ? FLOOR + 22 : z > -358 ? FLOOR + 15 : FLOOR + 17; }
    for (const r of rooms) {                                                // the ceilings over each room
      const top = blockTop((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
      if (FLOOR + r.h < top) box((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, r.x1 - r.x0, r.z0 - r.z1, FLOOR + r.h, top, 'templeDark', { tag: 'ceiling', ceiling: true });
    }
    box(0, -357.75, 8, 4.5, FLOOR - .5, FLOOR + 10.001, 'secret', { tag: 'secret wall' });   // 8×10, sealed (opened by a later phase)
    for (const z of [-305, -313.5, -322]) for (const x of [-9, 9]) column(x, z, 1.1, FLOOR, 18, 'templeColumn');
    // tiers, towers, buttresses, the lapis band
    box(0, -317, 35, 40, FLOOR + 22, FLOOR + 31, 'temple', { tag: 'tier' });
    box(0, -317, 16, 16, FLOOR + 31, FLOOR + 38, 'lapis', { tag: 'shrine' });
    for (const s of [-1, 1]) {
      box(s * 15, -284, 6, 6, FLOOR - .5, FLOOR + 18, 'temple', { tag: 'tower' });
      for (let k = 0; k < 6; k++) box(s * (14 + k * 2.4), -286.6, 1, .8, FLOOR, FLOOR + 21, 'templeDark', { solid: false });
      for (let k = 0; k < 9; k++) box(s * 27.9, -292 - k * 6.6, .8, 1, FLOOR, FLOOR + 21, 'templeDark', { solid: false });
    }
    box(0, -286.95, 55.4, .3, FLOOR + 15.5, FLOOR + 17, 'lapis', { solid: false });
    box(0, -282.85, 24.4, .3, FLOOR + 13, FLOOR + 14.2, 'lapis', { solid: false });
  }

  const PLAN = buildPlan();

  // ============================================================================ the height field (2 m)
  // natural ground → shaping zones (areas, pads, paths, stairs, water features) → the lake → late zones
  const borderEdge = (x, z) => Math.min(x - WORLD.minX, WORLD.maxX - x, z - WORLD.minZ, WORLD.maxZ - z);
  function naturalAt(x, z, d) {
    let h;
    const isl = islandSD(x, z);
    if (isl < 0) h = 0.6 + 3.8 * sstep(0, 14, -isl) + .8 * fbm(x / 20, z / 20);
    else {
      const land = Math.max(d, 0);
      h = 0.7 + 3.4 * sstep(0, 45, land) + 4.5 * sstep(40, 160, land) + (fbm(x / 85, z / 85) - .45) * 7 * sstep(6, 40, land) + (fbm(x / 22, z / 22) - .5) * 1.4 * sstep(2, 12, land);
    }
    for (const [ix, iz, r] of ISLETS) { const q = Math.hypot(x - ix, z - iz); if (q < r) h = Math.max(h, 1.2 + 2.6 * sstep(r, r * .3, q) + fbm(x / 6, z / 6)); }
    // the border: mountains 40–85 m high, 25–50 m wide, around the whole kingdom
    const e = Math.min(x - WORLD.minX, WORLD.maxX - x, z - WORLD.minZ, WORLD.maxZ - z);
    const w = 28 + 20 * vnoise(x / 70 + 11, z / 70 - 4), m = sstep(w, 0, e);
    if (m > 0) h += Math.pow(m, 1.35) * (40 + 45 * ridged(x / 60, z / 60));
    return h;
  }
  // the nearest point of a polyline [[x, z, y] …]: its distance and its height there
  function polyNearest(pts, x, z) {
    let best = Infinity, y = pts[0][2];
    for (let s = 0; s + 1 < pts.length; s++) {
      const [ax, az, ay] = pts[s], [bx, bz, by] = pts[s + 1], ex = bx - ax, ez = bz - az;
      const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1), d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (d < best) { best = d; y = lerp(ay, by, t); }
    }
    return { d: best, y };
  }
  function zoneWeight(zn, x, z) {
    let sd;
    if (zn.b) sd = boxSD(zn.b, x, z);
    else if (zn.disc) sd = Math.hypot(x - zn.disc[0], z - zn.disc[1]) - zn.disc[2];
    else if (zn.poly) sd = polyNearest(zn.poly, x, z).d - zn.hw;
    else {
      const [ax, az, bx, bz, hw] = zn.seg, ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1);
      sd = Math.hypot(x - ax - ex * t, z - az - ez * t) - hw;
    }
    return zn.blend > 0 ? 1 - sstep(0, zn.blend, sd) : sd <= 0 ? 1 : 0;
  }
  function zoneBounds(zn) {
    const r = zn.blend + 1;
    if (zn.b) { const e = Math.abs(zn.b.c) * zn.b.hx + Math.abs(zn.b.s) * zn.b.hz, f = Math.abs(zn.b.s) * zn.b.hx + Math.abs(zn.b.c) * zn.b.hz; return [zn.b.cx - e - r, zn.b.cx + e + r, zn.b.cz - f - r, zn.b.cz + f + r]; }
    if (zn.disc) return [zn.disc[0] - zn.disc[2] - r, zn.disc[0] + zn.disc[2] + r, zn.disc[1] - zn.disc[2] - r, zn.disc[1] + zn.disc[2] + r];
    if (zn.poly) { const xs = zn.poly.map(q => q[0]), zs = zn.poly.map(q => q[1]); return [Math.min(...xs) - zn.hw - r, Math.max(...xs) + zn.hw + r, Math.min(...zs) - zn.hw - r, Math.max(...zs) + zn.hw + r]; }
    const [ax, az, bx, bz, hw] = zn.seg; return [Math.min(ax, bx) - hw - r, Math.max(ax, bx) + hw + r, Math.min(az, bz) - hw - r, Math.max(az, bz) + hw + r];
  }
  // water: the lake (minus the island and islets) and the mooring basins
  function waterSD(x, z, shore) {
    let d = shore;
    d = Math.max(d, -islandSD(x, z));
    for (const [ix, iz, r] of ISLETS) d = Math.max(d, r - Math.hypot(x - ix, z - iz));
    for (const m of PLAN.moorings) d = Math.min(d, boxSD(m.basin, x, z));
    return d;
  }
  // grid build, sliced (async: the curtain is down while it runs)
  async function buildGrid(yieldFn) {
    const h = new Float32Array(NX * NZ), paint = new Uint8Array(NX * NZ), reserved = new Uint8Array(NX * NZ), wet = new Float32Array(NX * NZ);
    const X = i => WORLD.minX + i * WORLD.cell, Z = j => WORLD.minZ + j * WORLD.cell;
    const shoreD = new Float32Array(NX * NZ).fill(90);
    const [sx0, sx1, sz0, sz1] = [SHORE_BOX[0] - 92, SHORE_BOX[1] + 92, SHORE_BOX[2] - 92, SHORE_BOX[3] + 92];
    for (let j = 0; j < NZ; j++) {
      const z = Z(j);
      for (let i = 0; i < NX; i++) {
        const x = X(i), k = j * NX + i;
        if (x > sx0 && x < sx1 && z > sz0 && z < sz1) shoreD[k] = clamp(shoreSD(x, z), -200, 90);
        h[k] = naturalAt(x, z, shoreD[k]);
      }
      if (j % 40 === 39) await yieldFn();
    }
    const apply = (zn) => {
      const [x0, x1, z0, z1] = zoneBounds(zn);
      const i0 = Math.max(0, Math.floor((x0 - WORLD.minX) / WORLD.cell)), i1 = Math.min(NX - 1, Math.ceil((x1 - WORLD.minX) / WORLD.cell));
      const j0 = Math.max(0, Math.floor((z0 - WORLD.minZ) / WORLD.cell)), j1 = Math.min(NZ - 1, Math.ceil((z1 - WORLD.minZ) / WORLD.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X(i), z = Z(j), w = zoneWeight(zn, x, z);
        if (w <= 0) continue;
        if (zn.target === null) { if (zn.reserve) reserved[j * NX + i] = 1; continue; }
        const k = j * NX + i, t = typeof zn.target === 'function' ? zn.target(x, z) : zn.target;
        h[k] = lerp(h[k], t, w);
        if (zn.paint !== null && w > .45) paint[k] = zn.paint;
        if (w > .5 && zn.stage >= 2) reserved[k] = 1;
      }
    };
    // a path is one zone along its whole polyline (no plateaus where two legs meet)
    const pathZones = PLAN.paths.map(p => ({ poly: p.pts, hw: p.width / 2, blend: p.blend, stage: 3, paint: p.paint, target: (x, z) => polyNearest(p.pts, x, z).y - .05 }));
    const ordered = [...PLAN.zones.filter(zn => zn.stage <= 2), ...PLAN.zones.filter(zn => zn.stage === 3), ...pathZones,
      ...PLAN.zones.filter(zn => zn.stage === 4), ...PLAN.zones.filter(zn => zn.stage === 5)];
    ordered.sort((a, b) => (a.stage || 0) - (b.stage || 0));
    for (let n = 0; n < ordered.length; n++) { apply(ordered[n]); if (n % 12 === 11) await yieldFn(); }
    // the lake
    for (let j = 0; j < NZ; j++) {
      const z = Z(j);
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i;
        if (shoreD[k] > 30 && islandSD(X(i), z) > 30) { wet[k] = 99; continue; }
        const x = X(i), d = waterSD(x, z, shoreD[k]);
        wet[k] = d;
        if (d >= 1.5) continue;
        let bed = lakeBed(d);
        for (const m of PLAN.moorings) if (boxSD(m.basin, x, z) < 0) bed = Math.min(bed, -2.6);
        const w = sstep(1.5, -0.5, d);
        h[k] = lerp(h[k], Math.min(h[k], bed), w);
        if (w > .2 && paint[k] === PAINT.natural) paint[k] = PAINT.sand;
      }
      if (j % 60 === 59) await yieldFn();
    }
    for (const zn of PLAN.zones.filter(zn => zn.stage === 7)) apply(zn);
    // footprints of the architecture and decks: no vegetation
    for (const c of PLAN.colliders) {
      const r = c.disc ? c.r : Math.max(c.hx, c.hz) * 1.42;
      const i0 = Math.max(0, Math.floor((c.cx - r - WORLD.minX) / 2)), i1 = Math.min(NX - 1, Math.ceil((c.cx + r - WORLD.minX) / 2));
      const j0 = Math.max(0, Math.floor((c.cz - r - WORLD.minZ) / 2)), j1 = Math.min(NZ - 1, Math.ceil((c.cz + r - WORLD.minZ) / 2));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X(i), z = Z(j);
        if (c.disc ? Math.hypot(x - c.cx, z - c.cz) <= c.r + 1.5 : inBox(c, x, z, 1.5)) reserved[j * NX + i] = 1;
      }
    }
    return { h, paint, reserved, wet, nx: NX, nz: NZ, cell: WORLD.cell };
  }
  function sampleGrid(g, x, z) {
    const fx = clamp((x - WORLD.minX) / g.cell, 0, g.nx - 1.001), fz = clamp((z - WORLD.minZ) / g.cell, 0, g.nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * g.nx + i;
    return lerp(lerp(g.h[k], g.h[k + 1], u), lerp(g.h[k + g.nx], g.h[k + g.nx + 1], u), v);
  }
  function slopeGrid(g, x, z) {
    const e = g.cell;
    const gx = (sampleGrid(g, x + e, z) - sampleGrid(g, x - e, z)) / (2 * e), gz = (sampleGrid(g, x, z + e) - sampleGrid(g, x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }

  // ============================================================================ collision (stage space = Abzu frame)
  const HASH = 16, hashCells = new Map();
  for (const c of PLAN.colliders) {
    const r = c.disc ? c.r : Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz, rz = c.disc ? c.r : Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz;
    for (let a = Math.floor((c.cx - r) / HASH); a <= Math.floor((c.cx + r) / HASH); a++)
      for (let b = Math.floor((c.cz - rz) / HASH); b <= Math.floor((c.cz + rz) / HASH); b++) {
        const key = a * 4096 + b; let list = hashCells.get(key); if (!list) hashCells.set(key, list = []); list.push(c);
      }
  }
  const EMPTY = Object.freeze([]);
  const hashKey = (x, z) => Math.floor(x / HASH) * 4096 + Math.floor(z / HASH);
  const near = (x, z) => hashCells.get(hashKey(x, z)) || EMPTY;
  function nearAll(g, x, z) {             // the plan's colliders and the grid's own (vegetation, rocks)
    const key = hashKey(x, z), a = hashCells.get(key), b = g && g.nature ? g.nature.get(key) : null;
    return a && b ? a.concat(b) : a || b || EMPTY;
  }
  function topOf(c, x, z) {
    if (c.disc) return c.y1;
    if (!c.ramp) return c.y1;
    const [, v] = toBox(c, x, z);
    return lerp(c.ramp[0], c.ramp[1], clamp((v + c.hz) / (2 * c.hz), 0, 1));
  }
  const covers = (c, x, z, pad = 0) => c.disc ? Math.hypot(x - c.cx, z - c.cz) <= c.r + pad : inBox(c, x, z, pad);
  function surfaceAt(g, x, z, y) {
    let best = sampleGrid(g, x, z), plat = null;
    for (const c of nearAll(g, x, z)) {
      if (!covers(c, x, z, .08)) continue;          // a few cm of overlap: no seam where a flight meets its landing
      const top = topOf(c, x, z);
      if (top <= y + MAX_STEP + .05 && top > best) { best = top; plat = c; }
    }
    return { y: best, platform: plat };
  }
  function ceilingAt(x, z, y) {
    let ceil = Infinity;
    for (const c of near(x, z)) if (c.ceiling && c.y0 > y + .5 && c.y0 < ceil && covers(c, x, z)) ceil = c.y0;
    return ceil;
  }
  const inWorld = (x, z) => x > WORLD.minX + 6 && x < WORLD.maxX - 6 && z > WORLD.minZ + 6 && z < WORLD.maxZ - 6;
  function blocked(g, x, z, px, pz, feet, radius = .32) {
    if (!inWorld(x, z)) return 'edge';
    for (const c of nearAll(g, x, z)) {
      if (!covers(c, x, z, radius)) continue;
      const top = topOf(c, x, z);
      if (top > feet + MAX_STEP && c.y0 < feet + HEAD) return 'solid';
    }
    const s = surfaceAt(g, x, z, feet);
    if (s.y - feet > MAX_STEP) return 'step';
    if (feet - s.y > LEDGE) return 'ledge';
    if (s.y < WADE) return 'water';
    if (!s.platform) {
      const from = sampleGrid(g, px, pz);
      if (s.y > from + .02 && slopeGrid(g, x, z) > MAX_SLOPE) return 'slope';
    }
    return null;
  }
  // the hull floats over 1 m of water at every probe and stays clear of the decks
  const BERTH_GAP = .06;
  function berthPosition(m, side, along) { const [dx, dz] = rot(m.yaw, side * (m.b.hx + BOAT.beam / 2 + BERTH_GAP), along); return { x: m.b.cx + dx, z: m.b.cz + dz }; }
  function hullOverlapsDeck(b, x, z, yaw) {
    const [u, v] = toBox(b, x, z), c = Math.cos(yaw - b.yaw), s = Math.sin(yaw - b.yaw), ac = Math.abs(c), as = Math.abs(s);
    const L = BOAT.length / 2 + .025, B = BOAT.beam / 2 + .025;
    return Math.abs(u) < b.hx + B * ac + L * as && Math.abs(v) < b.hz + B * as + L * ac &&
      Math.abs(u * c - v * s) < B + b.hx * ac + b.hz * as && Math.abs(u * s + v * c) < L + b.hx * as + b.hz * ac;
  }
  function boatClear(g, x, z, yaw) {
    const L = BOAT.length / 2 + .4, B = BOAT.beam / 2 + .3;
    for (const [u, v] of [[0, L], [0, -L], [B, L * .5], [-B, L * .5], [B, -L * .5], [-B, -L * .5], [B, 0], [-B, 0]]) {
      const [ox, oz] = rot(yaw, u, v), qx = x + ox, qz = z + oz;
      if (!inWorld(qx, qz) || sampleGrid(g, qx, qz) > -1.0) return false;
    }
    for (const c of near(x, z)) if (!c.ramp && c.tag === 'islet rock' && inBox(c, x, z, L)) return false;
    return PLAN.moorings.every(m => !hullOverlapsDeck(m.b, x, z, yaw));
  }

  // ============================================================================ the stage
  function readSave() { try { return JSON.parse(root.localStorage.getItem(SAVE)) || null; } catch (_) { return null; } }
  function writeSave(patch) {
    try { root.localStorage.setItem(SAVE, JSON.stringify({ ...(readSave() || {}), entered: true, ...patch, at: Date.now() })); }
    catch (_) { /* storage off */ }
  }

  function mount(T, opts = {}) {
    const rootNode = new T.Group(); rootNode.name = WORLD.name;
    const stageOrigin = opts.origin || { x: 0, y: 0, z: 0 };
    const saved = opts.resume ? readSave() : null;
    const home = saved && PLAN.moorings.some(m => m.id === saved.mooring) ? saved.mooring : 'M1';
    const groups = { terrain: new T.Group(), arch: new T.Group(), water: new T.Group(), nature: new T.Group(), gate: new T.Group() };
    for (const [k, g] of Object.entries(groups)) { g.name = 'ABZU_' + k; rootNode.add(g); }
    const owned = { geometries: new Set(), materials: new Set(), textures: new Set() };
    const keepG = g => { owned.geometries.add(g); return g; }, keepM = m => { owned.materials.add(m); return m; };
    const lambert = (hex, name, extra = {}) => keepM(new T.MeshLambertMaterial(Object.assign({ color: hex, name: 'ABZU_' + name }, extra)));
    const MAT = {
      paving: lambert(0x9f8b69, 'Paving'), path: lambert(0x9f8966, 'Path'), stone: lambert(0x977f5f, 'Stone'), stoneDark: lambert(0x786852, 'StoneDark'),
      gateStone: lambert(0x8f8270, 'GateStone'), brick: lambert(0x9a7350, 'MudBrick'), ruin: lambert(0x88765c, 'Ruin'), shrine: lambert(0xb09e7a, 'Shrine'),
      temple: lambert(0xa99372, 'Temple'), templeDark: lambert(0x8a7556, 'TempleDark'), templeColumn: lambert(0xb6a682, 'TempleColumn'),
      lapis: lambert(0x23508a, 'Lapis'), rock: lambert(0x787064, 'Rock'), bridge: lambert(0x85745b, 'Bridge'), deck: lambert(0x684c32, 'Deck'),
      secret: lambert(0x785a90, 'SecretWall'), trunk: lambert(0x584028, 'Trunk'), frond: lambert(0x3e6a2a, 'Frond'), tree: lambert(0x496d2e, 'Tree'),
      bush: lambert(0x57763a, 'Bush'), terrain: lambert(0xffffff, 'Terrain', { vertexColors: true }), far: lambert(0x6e6b5f, 'FarMountains'),
      pool: keepM(new T.MeshLambertMaterial({ color: 0x5e8fa0, transparent: true, opacity: .72, depthWrite: false, name: 'ABZU_Pool' }))
    };
    let grid = null, water = null, readyState = 'idle', renderer = null, envScene = null, gate = null, sun = null, hemi = null;
    let envTarget = null, skyTexture = null, disposed = false, lastFocus = [0, 0], gateGlow = null, glowT = 0;
    const stats = { built: 0, dropped: 0, resident: { 0: 0, 1: 0 }, gridMs: 0, archMs: 0, boxes: PLAN.boxes.length, colliders: PLAN.colliders.length, geometryBytes: 0 };
    const toStage = (x, y, z) => [x, y, z], toLocal = (x, z) => [x, z];

    // ------------------------------------------------------------------ boat (the shared runtime, its own state)
    const boatRt = (root.SinBoatRuntime || require('./irkalla-boat-runtime.js')).create(T, {
      limits: BOAT, scale: BOAT_SCALE, oarScale: OAR_SCALE, yaw0: 0, home,
      moorings: () => PLAN.moorings, clear: (x, z, yaw) => boatClear(grid, x, z, yaw), berth: berthPosition,
      toStage, toLocal, origin: () => stageOrigin, oy: () => 0, parent: () => groups.water, water: () => water,
      alive: () => readyState === 'ready', testStick: () => stage.testStick
    });
    const boat = boatRt.boat, driveBoat = boatRt.drive;
    let lastDocked = home;

    // ------------------------------------------------------------------ terrain sectors (two levels of detail)
    const SECT = WORLD.sector, SX = (WORLD.maxX - WORLD.minX) / SECT, SZ = (WORLD.maxZ - WORLD.minZ) / SECT, PER = SECT / WORLD.cell;
    const sectors = [];
    for (let sj = 0; sj < SZ; sj++) for (let si = 0; si < SX; si++) sectors.push({ si, sj, x0: WORLD.minX + si * SECT, z0: WORLD.minZ + sj * SECT, mesh: [null, null], show: -1 });
    const RADIUS = 230, KEEP = 320;
    // ground colours, sRGB (vertex colours are linear: converted per vertex below)
    const COL = { sand: [.74, .66, .49], grass: [.40, .51, .25], dry: [.57, .54, .35], lush: [.31, .46, .21], rock: [.50, .46, .41], high: [.60, .57, .52],
      dirt: [.56, .46, .33], paving: [.66, .59, .46], mud: [.36, .32, .25], bed: [.30, .36, .33] };
    function colourAt(i, j, out) {
      const k = j * NX + i, h = grid.h[k], x = WORLD.minX + i * WORLD.cell, z = WORLD.minZ + j * WORLD.cell;
      const s = slopeGrid(grid, x, z), n = vnoise(x / 9, z / 9), p = grid.paint[k];
      let c;
      if (h < -.2) c = COL.bed;
      else if (p === PAINT.dirt) c = COL.dirt; else if (p === PAINT.paving) c = COL.paving; else if (p === PAINT.sand) c = COL.sand; else if (p === PAINT.mud) c = COL.mud;
      else if (h < 1.6 && grid.wet[k] < 10) c = COL.sand;
      else c = h > 30 ? COL.high : p === PAINT.lush ? COL.lush : n > .55 ? COL.dry : COL.grass;
      const rocky = sstep(.42, .8, s) * (p === PAINT.paving ? 0 : 1) + (p === PAINT.rock ? .45 : 0);
      for (let a = 0; a < 3; a++) out[a] = Math.pow(lerp(c[a], COL.rock[a], clamp(rocky, 0, 1)) * (.92 + .16 * n), 2.2);
      return out;
    }
    function buildSector(s, lod) {
      const step = lod ? 5 : 1, n = PER / step + 1, i0 = (s.x0 - WORLD.minX) / WORLD.cell, j0 = (s.z0 - WORLD.minZ) / WORLD.cell;
      const count = n * n + 4 * n, pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), tmp = [0, 0, 0];
      const put = (v, i, j, drop) => {
        const k = j * NX + i, x = WORLD.minX + i * WORLD.cell, z = WORLD.minZ + j * WORLD.cell;
        pos[v * 3] = x; pos[v * 3 + 1] = grid.h[k] - drop; pos[v * 3 + 2] = z;
        const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(NZ - 1, j + 1);
        const gx = (grid.h[j * NX + ir] - grid.h[j * NX + il]) / ((ir - il) * WORLD.cell), gz = (grid.h[jr * NX + i] - grid.h[jl * NX + i]) / ((jr - jl) * WORLD.cell);
        const l = Math.hypot(gx, 1, gz); nor[v * 3] = -gx / l; nor[v * 3 + 1] = 1 / l; nor[v * 3 + 2] = -gz / l;
        colourAt(i, j, tmp); col[v * 3] = tmp[0]; col[v * 3 + 1] = tmp[1]; col[v * 3 + 2] = tmp[2];
      };
      for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) put(b * n + a, i0 + a * step, j0 + b * step, 0);
      // skirts: one dropped ring along the border hides the seams between levels of detail
      const ring = [];
      for (let a = 0; a < n; a++) ring.push([a, 0]); for (let b = 1; b < n; b++) ring.push([n - 1, b]);
      for (let a = n - 2; a >= 0; a--) ring.push([a, n - 1]); for (let b = n - 2; b > 0; b--) ring.push([0, b]);
      ring.forEach(([a, b], r) => put(n * n + r, i0 + a * step, j0 + b * step, 4));
      const idx = [];
      for (let b = 0; b + 1 < n; b++) for (let a = 0; a + 1 < n; a++) { const p = b * n + a; idx.push(p, p + n, p + 1, p + 1, p + n, p + n + 1); }
      for (let r = 0; r < ring.length; r++) {
        const [a, b] = ring[r], [a2, b2] = ring[(r + 1) % ring.length], top = b * n + a, top2 = b2 * n + a2, bot = n * n + r, bot2 = n * n + (r + 1) % ring.length;
        idx.push(top, bot, top2, top2, bot, bot2, top, top2, bot, top2, bot2, bot);
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos.subarray(0, (n * n + ring.length) * 3), 3));
      g.setAttribute('normal', new T.BufferAttribute(nor.subarray(0, (n * n + ring.length) * 3), 3));
      g.setAttribute('color', new T.BufferAttribute(col.subarray(0, (n * n + ring.length) * 3), 3));
      g.setIndex(idx);
      g.computeBoundingBox(); g.computeBoundingSphere();
      const m = new T.Mesh(g, MAT.terrain); m.name = 'ABZU_Terrain_' + s.si + '_' + s.sj + '_L' + lod;
      m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false;
      groups.terrain.add(m);
      s.mesh[lod] = m; stats.built++; stats.resident[lod]++;
      stats.geometryBytes += pos.byteLength + nor.byteLength + col.byteLength + idx.length * 4;
    }
    function dropSector(s, lod) {
      const m = s.mesh[lod]; if (!m) return;
      m.removeFromParent(); m.geometry.dispose(); s.mesh[lod] = null; stats.dropped++; stats.resident[lod]--;
    }
    function sectorDistance(s, x, z) { return Math.hypot(Math.max(s.x0 - x, 0, x - s.x0 - SECT), Math.max(s.z0 - z, 0, z - s.z0 - SECT)); }
    function stream(x, z, force) {
      lastFocus = [x, z];
      const t0 = performance.now();
      const order = sectors.map(s => ({ s, d: sectorDistance(s, x, z) })).sort((a, b) => a.d - b.d);
      for (const { s, d } of order) {
        if (d < RADIUS && !s.mesh[0] && (force || performance.now() - t0 < 5)) buildSector(s, 0);
        if (d > KEEP && s.mesh[0]) dropSector(s, 0);
        const want = s.mesh[0] && d < KEEP ? 0 : 1;
        if (s.show !== want) { if (s.mesh[0]) s.mesh[0].visible = want === 0; if (s.mesh[1]) s.mesh[1].visible = want === 1; s.show = want; }
      }
    }
    // beyond the border: far ranges on the horizon (one coarse mesh, under the real terrain inside the kingdom)
    function buildHorizon() {
      const R = 900, cell = 30, n = Math.round(2 * R / cell) + 1, pos = new Float32Array(n * n * 3), idx = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = -R + i * cell, z = -R * 1.2 + j * cell * 1.2, e = Math.max(WORLD.minX - x, x - WORLD.maxX, WORLD.minZ - z, z - WORLD.maxZ), k = (j * n + i) * 3;
        pos[k] = x; pos[k + 2] = z;
        pos[k + 1] = e < 0 ? -40 : 45 + 110 * ridged(x / 160, z / 160) * sstep(0, 200, e) + 25 * sstep(0, 40, e);
      }
      for (let j = 0; j + 1 < n; j++) for (let i = 0; i + 1 < n; i++) { const p = j * n + i; idx.push(p, p + n, p + 1, p + 1, p + n, p + n + 1); }
      const g = keepG(new T.BufferGeometry()); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      const m = new T.Mesh(g, MAT.far); m.name = 'ABZU_Horizon'; m.matrixAutoUpdate = false; groups.terrain.add(m);
    }

    // ------------------------------------------------------------------ architecture, nature, falls
    function buildArchitecture() {
      const t0 = performance.now();
      const unit = new T.BoxGeometry(1, 1, 1), pieces = new Map(), mtx = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0);
      const add = (mat, geo) => { let l = pieces.get(mat); if (!l) pieces.set(mat, l = []); l.push(geo); };
      for (const b of [...PLAN.boxes, ...PLAN.steps]) {
        const g = unit.clone();
        mtx.compose(new T.Vector3(b.cx, (b.y0 + b.y1) / 2, b.cz), q.setFromAxisAngle(up, b.yaw || 0), new T.Vector3(b.w, b.y1 - b.y0, b.d));
        g.applyMatrix4(mtx);
        if (b.slope) {                                    // a stair cheek follows its flight
          const p = g.attributes.position, yaw = b.yaw || 0;
          for (let i = 0; i < p.count; i++) {
            if (p.getY(i) <= b.y0 + 1e-3) continue;
            const [, v] = toBox(obb(b.cx, b.cz, b.w / 2, b.d / 2, yaw), p.getX(i), p.getZ(i));
            p.setY(i, lerp(b.slope[0], b.slope[1], clamp((v + b.d / 2) / b.d, 0, 1)));
          }
        }
        add(b.mat, g);
      }
      for (const d of PLAN.discs) {
        const g = new T.CylinderGeometry(d.r, d.r, d.y1 - d.y0, 48, 1); g.translate(d.cx, (d.y0 + d.y1) / 2, d.cz); add(d.mat, g);
      }
      for (const c of PLAN.columns) {
        const g = new T.CylinderGeometry(c.r, c.r * 1.06, c.y1 - c.y0, 14, 1); g.translate(c.x, (c.y0 + c.y1) / 2, c.z); add(c.mat, g);
      }
      for (const m of PLAN.moorings) {                    // decks: planks over posts
        const g = unit.clone(); mtx.compose(new T.Vector3(m.b.cx, DECK - .15, m.b.cz), q.setFromAxisAngle(up, m.yaw), new T.Vector3(m.width, .3, m.length)); g.applyMatrix4(mtx); add('deck', g);
        for (let v = -m.length / 2 + 1; v <= m.length / 2 - .5; v += 3) for (const s of [-1, 1]) {
          const [ox, oz] = rot(m.yaw, s * (m.width / 2 - .3), v), p = new T.CylinderGeometry(.22, .25, 3.6, 8); p.translate(m.b.cx + ox, -1.5, m.b.cz + oz); add('deck', p);
        }
      }
      unit.dispose();
      for (const [key, list] of pieces) {
        const g = keepG(merge(list)); list.forEach(x => x.dispose());
        const mesh = new T.Mesh(g, MAT[key] || MAT.stone); mesh.name = 'ABZU_Arch_' + key;
        mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        groups.arch.add(mesh);
      }
      stats.archMs = Math.round(performance.now() - t0);
    }
    function merge(list) {
      let n = 0, ni = 0; for (const g of list) { n += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint32Array(ni);
      let o = 0, oi = 0;
      for (const g of list) {
        pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
        if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi++] = g.index.array[i] + o;
        else for (let i = 0; i < g.attributes.position.count; i++) idx[oi++] = i + o;
        o += g.attributes.position.count;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
      g.computeVertexNormals(); g.computeBoundingSphere();
      return g;
    }
    // placeholder vegetation and rocks, scattered on free, gentle land (instanced; trunks are colliders)
    const NATURE = [];
    function buildNature() {
      const r = rng(20261206), palms = [], trees = [], bushes = [], rocks = [];
      for (let t = 0; t < 26000 && palms.length + trees.length < 900; t++) {
        const x = WORLD.minX + 20 + r() * (WORLD.maxX - WORLD.minX - 40), z = WORLD.minZ + 20 + r() * (WORLD.maxZ - WORLD.minZ - 40);
        const i = Math.round((x - WORLD.minX) / 2), j = Math.round((z - WORLD.minZ) / 2), k = j * NX + i, h = grid.h[k];
        if (grid.reserved[k] || h < 1.1 || h > 30 || borderEdge(x, z) < 55 || slopeGrid(grid, x, z) > .42) continue;
        const shore = grid.wet[k], inA3 = Math.abs(x + 195) < 62 && Math.abs(z - 100) < 78, inA6 = Math.abs(x + 195) < 70 && Math.abs(z + 115) < 95;
        const wantPalm = (shore < 26 && shore > 2) || inA3 || islandSD(x, z) < 0 || (x > 120 && z > -30);
        const dens = wantPalm ? .55 : inA6 ? .5 : .16 + .25 * fbm(x / 60, z / 60);
        if (r() > dens) continue;
        if ((wantPalm ? palms : trees).some(p => Math.hypot(p[0] - x, p[2] - z) < (wantPalm ? 5 : 6))) continue;
        (wantPalm ? palms : trees).push([x, h, z, r(), r()]);
        if (r() < .5) bushes.push([x + (r() - .5) * 6, z + (r() - .5) * 6, r()]);
      }
      for (let t = 0; t < 9000 && rocks.length < 420; t++) {
        const x = WORLD.minX + 10 + r() * (WORLD.maxX - WORLD.minX - 20), z = WORLD.minZ + 10 + r() * (WORLD.maxZ - WORLD.minZ - 20);
        const i = Math.round((x - WORLD.minX) / 2), j = Math.round((z - WORLD.minZ) / 2), k = j * NX + i;
        if (grid.reserved[k] || grid.h[k] < -.3 || grid.h[k] > 30 || borderEdge(x, z) < 55) continue;
        const s = slopeGrid(grid, x, z);
        if (r() > .18 + s) continue;
        rocks.push([x, grid.h[k], z, r(), r()]);
      }
      const inst = (geo, mat, list, place, name, shadow = true) => {
        if (!list.length) return;
        const mesh = new T.InstancedMesh(keepG(geo), mat, list.length), o = new T.Object3D();
        list.forEach((it, n) => { place(o, it); o.updateMatrix(); mesh.setMatrixAt(n, o.matrix); });
        mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true; mesh.computeBoundingSphere(); groups.nature.add(mesh);
      };
      const trunkGeo = new T.CylinderGeometry(.22, .34, 1, 7); trunkGeo.translate(0, .5, 0);
      const frondGeo = new T.CylinderGeometry(2.6, .2, .9, 9); frondGeo.translate(0, .1, 0);
      const coneGeo = new T.CylinderGeometry(0, 2.6, 5.5, 8); coneGeo.translate(0, 2.75, 0);
      const bushGeo = new T.CylinderGeometry(.9, 1.2, 1.1, 7); bushGeo.translate(0, .55, 0);
      const rockGeo = new T.BoxGeometry(1, 1, 1);
      const lean = a => (a - .5) * .32, tall = a => 7 + a * 5;
      inst(trunkGeo, MAT.trunk, palms, (o, [x, y, z, a, b]) => { o.position.set(x, y - .2, z); o.rotation.set(lean(a), b * 6.28, 0, 'YXZ'); o.scale.set(1, tall(a), 1); }, 'ABZU_PalmTrunks');
      inst(frondGeo, MAT.frond, palms, (o, [x, y, z, a, b]) => {
        const h = tall(a), L = lean(a), yaw = b * 6.28;
        o.position.set(x + h * Math.sin(L) * Math.sin(yaw), y - .2 + h * Math.cos(L), z + h * Math.sin(L) * Math.cos(yaw));
        o.rotation.set(0, yaw, 0, 'YXZ'); o.scale.set(1 + a * .3, 1, 1 + a * .3); }, 'ABZU_PalmCrowns');
      inst(trunkGeo.clone(), MAT.trunk, trees, (o, [x, y, z, a, b]) => { o.position.set(x, y - .2, z); o.rotation.set(0, b * 6.28, 0); o.scale.set(1.2, 2.5 + a * 1.5, 1.2); }, 'ABZU_TreeTrunks');
      inst(coneGeo, MAT.tree, trees, (o, [x, y, z, a, b]) => { o.position.set(x, y + 1.6 + a, z); o.rotation.set(0, b * 6.28, 0); o.scale.setScalar(.8 + a * .7); }, 'ABZU_TreeCrowns');
      inst(bushGeo, MAT.bush, bushes.filter(([x, z]) => { const k = Math.round((z - WORLD.minZ) / 2) * NX + Math.round((x - WORLD.minX) / 2); return !grid.reserved[k] && grid.h[k] > 1; }),
        (o, [x, z, a]) => { o.position.set(x, sampleGrid(grid, x, z) - .15, z); o.rotation.set(0, a * 6.28, 0); o.scale.setScalar(.7 + a * .8); }, 'ABZU_Bushes', false);
      inst(rockGeo, MAT.rock, rocks, (o, [x, y, z, a, b]) => { const s = .6 + a * a * 3.2; o.position.set(x, y + s * .15, z); o.rotation.set(a * .6, b * 6.28, b * .5); o.scale.set(s * (1 + b * .6), s * .7, s); }, 'ABZU_Rocks');
      for (const [x, , z] of [...palms, ...trees]) { const c = obb(x, z, .38, .38, 0, -1, 9, 'trunk'); c.cam = false; NATURE.push(c); }
      for (const [x, y, z, a] of rocks) { const s = .6 + a * a * 3.2; if (s < 1.6) continue; const c = obb(x, z, s * .45, s * .45, 0, y - 1, y + s * .45, 'rock'); c.cam = false; NATURE.push(c); }
      grid.nature = new Map();
      for (const c of NATURE) { const key = hashKey(c.cx, c.cz); let list = grid.nature.get(key); if (!list) grid.nature.set(key, list = []); list.push(c); }
      stats.palms = palms.length; stats.trees = trees.length; stats.rocks = rocks.length;
    }
    const fallTime = { value: 0 };
    function buildFalls() {
      const vert = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';
      const frag = `uniform float uTime; uniform float uLen; varying vec2 vUv;
        float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.55);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
        void main(){ float s=n(vec2(vUv.x*26.,vUv.y*uLen*.35+uTime*2.6))*.6+n(vec2(vUv.x*61.,vUv.y*uLen*.9+uTime*4.1))*.4;
          float edge=smoothstep(0.,.12,vUv.x)*smoothstep(1.,.88,vUv.x); float foam=smoothstep(.12,0.,vUv.y);
          vec3 c=mix(vec3(.50,.66,.74),vec3(.93,.97,1.),clamp(s*1.1+foam,0.,1.));
          gl_FragColor=vec4(c,(.52+.42*s+.3*foam)*edge);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`;
      for (const f of PLAN.falls) {
        const len = f.top - f.bottom, mat = keepM(new T.ShaderMaterial({ name: 'ABZU_Waterfall', vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false, side: T.DoubleSide,
          uniforms: { uTime: fallTime, uLen: { value: len } } }));
        const g = keepG(new T.PlaneGeometry(f.width, len)), m = new T.Mesh(g, mat);
        m.position.set(f.x, (f.top + f.bottom) / 2, f.z); m.rotation.y = f.yaw; m.name = 'ABZU_Waterfall'; m.renderOrder = 3; groups.water.add(m);
        const foam = new T.Mesh(keepG(new T.PlaneGeometry(f.width * 1.6, 3)), mat); foam.rotation.set(-Math.PI / 2, 0, f.yaw);
        const [fx, fz] = rot(f.yaw, 0, 1.4); foam.position.set(f.x + fx, f.bottom + .45, f.z + fz); foam.renderOrder = 3; groups.water.add(foam);
      }
      for (const p of PLAN.pools) {
        const m = new T.Mesh(keepG(new T.PlaneGeometry(p.w, p.d)), MAT.pool); m.rotation.x = -Math.PI / 2; m.position.set(p.x, p.y, p.z); m.name = 'ABZU_Pool'; m.renderOrder = 2; groups.water.add(m);
      }
    }
    // the Ganzir transit machine at its original scale and orientation (irkalla-u7-transit.js frame); inert here
    async function loadGate() {
      const Transit = root.SinGanzirTransit, MACHINE = Transit ? Transit.MACHINE : { z: 10.58, width: 8.74, y: .40, yaw: Math.PI / 2 };
      const GATE = Transit ? Transit.GATE : { plane: 10.0, centreY: 3.75, radius: 2.12 };
      const frame = groups.gate; frame.position.set(...GATE_FRAME);
      const glowMat = keepM(new T.MeshBasicMaterial({ color: 0xb070ff, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }));
      gateGlow = new T.Mesh(keepG(new T.CircleGeometry(GATE.radius, 48)), glowMat); gateGlow.position.set(0, GATE.centreY, GATE.plane - .02); gateGlow.rotation.y = Math.PI; frame.add(gateGlow);
      try {
        if (!root.SinIrkallaAtmosphere || !root.SinIrkallaAssets) throw Error('loaders unavailable');
        const [ktx, decoder] = await Promise.all([root.SinIrkallaAtmosphere.ktx2(T, renderer), root.SinIrkallaAssets.decoder()]);
        const name = 'assets/irkalla/u7/transit-machine.glb';
        const gltf = await new T.GLTFLoader().setKTX2Loader(ktx).setMeshoptDecoder(decoder).loadAsync(root.__sinAsset ? root.__sinAsset(name) : name);
        if (disposed) { release(gltf.scene); return; }
        const model = gltf.scene, machine = model.getObjectByName('Transit_Machine');
        const sourceYaw = machine ? 2 * Math.atan2(machine.quaternion.y, machine.quaternion.w) : 0;
        model.rotation.y = MACHINE.yaw - sourceYaw; model.updateMatrixWorld(true);
        const b = new T.Box3().setFromObject(model), size = b.getSize(new T.Vector3()), centre = b.getCenter(new T.Vector3()), scale = MACHINE.width / size.x;
        model.scale.setScalar(scale);
        model.position.set(-centre.x * scale, MACHINE.y - b.min.y * scale, MACHINE.z - centre.z * scale);
        model.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; owned.geometries.add(o.geometry); for (const m of [].concat(o.material)) { owned.materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) owned.textures.add(v); } } });
        frame.add(model); gate = model; stats.gate = 'transit-machine.glb';
      } catch (error) {
        // the frame stays readable without the pack: a primitive ring of the same size
        console.warn('[Abzu gate]', error); stats.gate = 'primitive';
        const ring = new T.Group();
        for (let i = 0; i < 16; i++) {
          const a = i / 16 * Math.PI * 2, seg = new T.Mesh(keepG(new T.BoxGeometry(.9, .9, 1.3)), MAT.stoneDark);
          seg.position.set(Math.cos(a) * (GATE.radius + .45), GATE.centreY + Math.sin(a) * (GATE.radius + .45), GATE.plane + .3); seg.rotation.z = a; ring.add(seg);
        }
        frame.add(ring);
      } finally { root.SinIrkallaAtmosphere?.disposeLoader?.(); }
    }
    function release(node) {
      node.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [].concat(o.material)) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } });
    }

    // ------------------------------------------------------------------ sky and light (day over the sweet waters)
    function skyGradient() {
      const c = root.document.createElement('canvas'); c.width = 16; c.height = 256;
      const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, '#3f6fb0'); g.addColorStop(.32, '#7fa6d4'); g.addColorStop(.47, '#d9d4c0'); g.addColorStop(.5, '#e9dcc0'); g.addColorStop(.56, '#b9ab8c'); g.addColorStop(1, '#8a7c62');
      x.fillStyle = g; x.fillRect(0, 0, 16, 256);
      const t = new T.CanvasTexture(c); t.mapping = T.EquirectangularReflectionMapping; t.colorSpace = T.SRGBColorSpace; t.name = 'ABZU_Sky';
      owned.textures.add(t); return t;
    }
    function lights() {
      const envelope = rootNode.parent; if (!envelope) return;
      sun = envelope.children.find(o => o.isDirectionalLight) || null;
      hemi = envelope.children.find(o => o.isHemisphereLight) || null;
      if (hemi) { hemi.color.setHex(0xcfe0f5); hemi.groundColor.setHex(0x8f7b58); hemi.intensity = .62; }
      if (sun) {
        sun.color.setHex(0xffe2b8); sun.intensity = 1.5; sun.position.set(60, 110, 70); sun.target.position.set(0, 0, 0);
        if (!sun.target.parent) envelope.add(sun.target);
        sun.castShadow = true;
        const mobile = /iPhone|iPad|Android/i.test(root.navigator?.userAgent || '');
        sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
        Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 320 });
        sun.shadow.camera.updateProjectionMatrix(); sun.shadow.bias = -.0005; sun.shadow.normalBias = .04;
        if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
      }
    }
    const SUN = new T.Vector3(60, 110, 70);
    function followSun(x, y, z) { if (!sun) return; sun.position.set(x + SUN.x, y + SUN.y, z + SUN.z); sun.target.position.set(x, y, z); sun.target.updateMatrixWorld(); }

    // ------------------------------------------------------------------ the water field (bed of the lake, 4 m)
    function waterField() {
      const cell = 4, nx = (WORLD.maxX - WORLD.minX) / cell + 1, nz = (WORLD.maxZ - WORLD.minZ) / cell + 1, n = nx * nz;
      const bed = new Float32Array(n), fx = new Float32Array(n), fz = new Float32Array(n), contact = new Float32Array(n);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = WORLD.minX + i * cell, z = WORLD.maxZ - j * cell, k = j * nx + i;
        bed[k] = sampleGrid(grid, x, z);
        for (const [ix, iz, r] of ISLETS) contact[k] = Math.max(contact[k], 1 - sstep(r * .7, r + 5, Math.hypot(x - ix, z - iz)));
      }
      water.setField(bed, fx, fz, { minX: WORLD.minX, cell, nx, nz, z0: WORLD.maxZ }, contact);
    }

    // ------------------------------------------------------------------ stage interface (stage space)
    let cameraBoxes = null;
    function cameraBox(c) {
      const wx = c.disc ? c.r : Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz, wz = c.disc ? c.r : Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz;
      const cx = stageOrigin.x + c.cx, cz = stageOrigin.z + c.cz;
      return c.disc ? { cx, cz, minx: cx - wx, maxx: cx + wx, miny: stageOrigin.y + c.y0, maxy: stageOrigin.y + c.y1, minz: cz - wz, maxz: cz + wz, tag: c.tag }
        : { cameraOBB: true, cx, cz, c: c.c, s: c.s, hx: c.hx, hz: c.hz, tag: c.tag, minx: cx - wx, maxx: cx + wx, miny: stageOrigin.y + c.y0, maxy: stageOrigin.y + c.y1, minz: cz - wz, maxz: cz + wz };
    }
    const cameraIndex = root.SinCamera?.boxIndex ? root.SinCamera.boxIndex(14) : null;
    const stage = {
      root: rootNode, world: WORLD, plan: PLAN, stats, boat, chapter: 'abzu', spawn: null, spawnFacing: Math.PI,
      budget: Object.freeze({ geometryBytes: 64 * 1024 * 1024, lod0: 24, memoryCapMB: 650 }), cost: stats,
      toStage, toLocal, local: (x, y, z) => [x, y, z],
      grid: () => grid,
      nearFloor(x, z, y) {
        if (boat.sailing && Math.hypot(x - boat.x, z - boat.z) < 2) return { y: .55, ceiling: Infinity };
        if (!grid) return { y, ceiling: Infinity };
        const s = surfaceAt(grid, x, z, y);
        return { y: s.y, ceiling: ceilingAt(x, z, s.y), steps: s.platform?.tag === 'stairs' };
      },
      blocks(x, z, y, px, pz, radius) {
        if (boat.sailing) return true;
        if (!grid) return true;
        const why = blocked(grid, x, z, px, pz, y, radius);
        stage.lastBlock = why;
        return !!why;
      },
      cameraSurfaceAt(x, z, y) {
        if (!grid) return { y: -Infinity, ceiling: Infinity };
        const t = Math.max(sampleGrid(grid, x, z), .25);
        return { y: t, ceiling: ceilingAt(x, z, y ?? t) };
      },
      cameraBoxesAt(x, z, feet, reach = 9, out = []) {
        if (!cameraBoxes) cameraBoxes = PLAN.colliders.filter(c => c.cam).map(cameraBox);
        if (cameraIndex) cameraIndex(cameraBoxes, x + stageOrigin.x, z + stageOrigin.z, reach, out);
        else for (const b of cameraBoxes) if (Math.abs(b.cx - x - stageOrigin.x) < reach + 40 && Math.abs(b.cz - z - stageOrigin.z) < reach + 40) out.push(b);
        return out;
      },
      update(x, y, z) {
        if (readyState !== 'ready') return;
        const fx = boat.sailing ? boat.x : x, fz = boat.sailing ? boat.z : z;
        if (Math.hypot(fx - lastFocus[0], fz - lastFocus[1]) > 4 || sectors.some(s => s.show === 1 && sectorDistance(s, fx, fz) < RADIUS)) stream(fx, fz, false);
      },
      tickGate(dt, ctx) {
        if (readyState !== 'ready') return;
        const p = ctx.hero.position;
        fallTime.value += Math.min(dt, .05);
        if (gateGlow) { glowT += dt; gateGlow.material.opacity = .55 * (1 - sstep(.6, 3.6, glowT)); gateGlow.visible = gateGlow.material.opacity > .005; }
        boatRt.interact(ctx.fighter);
        const lx = p.x - stageOrigin.x, lz = p.z - stageOrigin.z;
        if (ctx.hero && !boatRt.motionRequested() && boat.docked && Math.hypot(lx - boat.x, lz - boat.z) < 18) boatRt.preload();
        water?.frame(dt, ctx.camera, ctx.hero);
        boatRt.tick(dt, ctx);
        water?.setBoat(boat.x, boat.z, boat.yaw, boat.speed, dt, driveBoat.active);
        if (boat.docked && boat.docked !== lastDocked) { lastDocked = boat.docked; if (!opts.developer) writeSave({ mooring: boat.docked }); }
        const fx = boat.sailing ? boat.x : lx, fz = boat.sailing ? boat.z : lz;
        followSun(fx, sampleGrid(grid, fx, fz), fz);
        water?.render();
      },
      boatState: () => driveBoat.state,
      boatCameraFocus: () => boatRt.cameraFocus,
      boatSteering: () => driveBoat.steering,
      boatCanDock: () => boatRt.dockOffer(),
      requestBoatDock: () => boatRt.requestDock(),
      restoreBoatPose: () => boatRt.restorePose(),
      gateActive: () => boat.sailing,
      gateApproach: () => false,
      chapterCinematic: () => false,
      gateCamera: () => false,
      preview({ show }) { show(rootNode, true); },
      applyEnvironment(scene) {
        envScene = scene;
        skyTexture = skyGradient();
        scene.background = skyTexture;
        scene.fog = new T.Fog(0xc9d2d4, 380, 1900);
      },
      async ready(r) {
        renderer = r || null; readyState = 'loading';
        const pause = () => new Promise(res => setTimeout(res, 0));
        const t0 = performance.now();
        grid = await buildGrid(pause);
        stats.gridMs = Math.round(performance.now() - t0);
        if (disposed) return stats;
        lights();
        if (renderer && envScene) {
          try { const pm = new T.PMREMGenerator(renderer); envTarget = pm.fromEquirectangular(skyTexture); pm.dispose(); envScene.environment = envTarget.texture; envScene.environmentIntensity = .8; }
          catch (error) { console.warn('[Abzu sky]', error); }
        }
        let waterMaps = null;
        if (root.SinIrkallaWater && renderer) {
          water = root.SinIrkallaWater.create(T, { renderer, rootNode });
          stage.water = water;
          waterMaps = water.ready();
          waterField();
          water.setEnvironment(envScene, envTarget ? { env: { texture: envTarget.texture } } : null);
          groups.water.add(water.mesh);
        }
        const asset = name => root.__sinAsset ? root.__sinAsset(name) : encodeURI(name);
        const [boatModel] = await Promise.all([new T.GLTFLoader().loadAsync(asset('assets/irkalla/boat.glb')), waterMaps, loadGate()]);
        if (disposed) { release(boatModel.scene); return stats; }
        buildArchitecture(); await pause();
        buildNature(); await pause();
        buildFalls(); buildHorizon();
        boatRt.build(boatModel.scene);
        boatModel.scene.traverse(o => { if (o.isMesh) { owned.geometries.add(o.geometry); for (const m of [].concat(o.material)) { owned.materials.add(m); for (const v of Object.values(m)) if (v?.isTexture) owned.textures.add(v); } } });
        for (const s of sectors) buildSector(s, 1);
        // the arrival: the area's own spawn (developer entry), the saved mooring (continue), else the gate
        const sp = opts.spawn ? [...opts.spawn.abzu, opts.spawn.yaw || 0] : saved && saved.mooring ? PLAN.landings[home] : PLAN.spawns.A1;
        const floor = surfaceAt(grid, sp[0], sp[2], sp[1] + .3).y;
        stage.spawn = [sp[0], floor, sp[2]];
        stage.spawnFacing = sp[3];
        stream(sp[0], sp[2], true);
        followSun(sp[0], floor, sp[2]);
        readyState = 'ready';
        glowT = opts.spawn || saved ? 9 : 0;
        rootNode.updateMatrixWorld(true);
        return stats;
      },
      place(hero, setFacing, p, yaw = 0) {
        boatRt.abort();
        const s = surfaceAt(grid, p[0], p[2], p[1] + .3);
        hero.position.set(stageOrigin.x + p[0], stageOrigin.y + s.y, stageOrigin.z + p[2]);
        setFacing(yaw);
        stream(p[0], p[2], true);
        followSun(p[0], s.y, p[2]);
      },
      setBoat(x, z, yaw) { boat.x = x; boat.z = z; boat.yaw = yaw; boat.node.position.set(x, 0, z); boat.node.rotation.y = yaw; },
      settled: () => Promise.resolve('ready'),
      state: () => readyState,
      testStick: null,
      sectorsInfo: () => sectors.map(s => ({ si: s.si, sj: s.sj, show: s.show, built: s.mesh.map(Boolean) })),
      surface: (x, z, y = 200) => grid ? surfaceAt(grid, x, z, y).y : null,
      blockedAt: (x, z, y, px = x, pz = z) => grid ? blocked(grid, x, z, px, pz, y) : 'loading',
      boatClear: (x, z, yaw) => grid ? boatClear(grid, x, z, yaw) : false,
      dispose() {
        if (disposed) return;
        disposed = true; readyState = 'disposed';
        boatRt.release();
        water?.dispose(); water = null; stage.water = null;
        for (const s of sectors) { dropSector(s, 0); dropSector(s, 1); }
        if (gate) { release(gate); gate = null; }
        for (const g of owned.geometries) g.dispose();
        for (const m of owned.materials) m.dispose();
        for (const t of owned.textures) t.dispose();
        if (envScene) {
          if (envScene.background === skyTexture) envScene.background = null;
          if (envTarget && envScene.environment === envTarget.texture) envScene.environment = null;
        }
        envTarget?.dispose(); envTarget = null;
        rootNode.removeFromParent();
        if (root.SinAbzu.active === stage) root.SinAbzu.active = null;
      }
    };
    root.SinAbzu.active = stage;
    return stage;
  }

  // ============================================================================ registry (sin-areas.js)
  // Area spawns are Abzu metres { abzu: [x, y, z], yaw } (yaw 0 = +Z, π = north). The chapter boots through the
  // sealed-chapter loader (PalaceInterior.enterR3Direct), the same loader as the Ganzir crossing.
  const NAMES = [
    ['A1_ArrivalGate', 'A1', 'بوابة الوصول والمرسى', 'Arrival gate and mooring'],
    ['A2_SacredLake', 'A2', 'البحيرة المقدسة', 'The sacred lake'],
    ['A3_PalmBeach', 'A3', 'شاطئ النخيل', 'Palm beach'],
    ['A4_SacredIsland', 'A4', 'الجزيرة المقدسة', 'The sacred island'],
    ['A5_SunkenCity', 'A5', 'المدينة الغارقة', 'The sunken city'],
    ['A6_WaterfallValley', 'A6', 'وادي الشلالات', 'Waterfall valley'],
    ['A7_TempleOfEnki', 'A7', 'معبد إنكي العظيم', 'The Great Temple of Enki']
  ];
  const areaSpawn = key => { const [x, y, z, yaw] = PLAN.spawns[key]; return { abzu: [x, y, z], yaw }; };
  if (root.SinAreas) {
    const boot = (ctx, area) => root.PalaceInterior.enterR3Direct(ctx, { chapter: 'abzu' }, area);
    root.SinAreas.chapter({ stage: 'abzu', order: 60, ar: 'مملكة الأبزو', en: 'Kingdom of Abzu',
      boundary: 'Ganzir transit gate (one-way)', boot, preview: view => root.PalaceInterior.previewR3(view) }, 'abzu-world');
    root.SinAreas.group('abzu', 'مملكة الأبزو (المرحلة 01: المخطط المعماري)', 'Kingdom of Abzu (phase 01: blockout)', 73);
    for (const [id, key, ar, en] of NAMES) root.SinAreas.register({ id, stage: 'abzu', group: 'abzu', ar, en, spawn: areaSpawn(key) }, 'abzu-world');
  }

  const api = { SAVE, WORLD, AREA, PLAN, SHORE, ISLAND, ISLETS, GATE_FRAME, BOAT, MAX_SLOPE, MAX_STEP, WADE, LEDGE, DECK,
    naturalAt, shoreSD, islandSD, waterSD, buildGrid, sampleGrid, slopeGrid, surfaceAt, ceilingAt, blocked, boatClear, berthPosition,
    readSave, writeSave, mount, active: null };
  root.SinAbzu = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
