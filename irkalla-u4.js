/* Kurnugi — the Land of No Return: a walled city of the dead on the plateau above the Hubur's east landing.

   The fortress kit ("اسوار ارض اللاعوده.glb") rings the city: corner bastions, the royal gate where the road from
   the river arrives, a lamassu portal toward the Seven Gates, breaches where the old roads leave, the temple gate
   set in the back wall between two bastions. From a lamassu gate over the landing at mooring E a causeway climbs
   to the royal gate between two unbroken curtains of relief walls and gallery towers. The ruins collection
   ("اثاث ارض اللاعودة.glb") fills the quarters on both sides of the processional axis: walled courts, colonnades, a round dais of fire bowls,
   the colossal lamassu, a leaning stela, the dead tree, and the foundations of the fallen houses. The fire bowls
   stand cold (their flames are not drawn). Both models are drawn as authored
   (no simplified copies): instanced per template, each placement culled by the camera's frustum and the small props by
   distance. The ground is paved from "خامات ارضية اللاعوده 2" (axis, courts, medallions) over the soils of
   "خامات ارضية اللاعودة" (irkalla-terrain.js).

   Frame: u across the axis (screen right walking in), v along it into the city; the anchor (0, 0) is the foot of
   the temple stair, the road from mooring E arrives from -v. */
(function (root) {
  'use strict';
  const MODEL = 'assets/اثاث ارض اللاعودة.glb';
  const WALLS = 'assets/اسوار ارض اللاعوده.glb';
  const GROUND = 'assets/خامات ارضية اللاعودة.JPG';
  const PAVING = 'assets/خامات ارضية اللاعوده 2.JPG';
  const RELIEFS = 'assets/نقوش ارض اللاعودة.JPG';
  // The city's axis: authored (phase 01) at atan2(44, 60), turned with the Kurnugi block, which irkalla-world.js moves
  // as one unit (its region root transform); the world loads first.
  const World = root.SinIrkalla || (typeof module === 'object' && module.exports ? require('./irkalla-world.js') : null);
  if (!World || !World.KURNUGI) throw new Error('irkalla-u4.js needs irkalla-world.js loaded first (the Kurnugi transform)');
  const HEADING = Math.atan2(44, 60) + World.KURNUGI.yaw, S = Math.sin(HEADING), C = Math.cos(HEADING);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const smooth = (a, b, x) => { const q = clamp((x - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };
  const point = (a, u, v) => [a[0] - C * u + S * v, a[2] + S * u + C * v];
  const local = (a, x, z) => [-C * (x - a[0]) + S * (z - a[2]), S * (x - a[0]) + C * (z - a[2])];
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const id = 'U4', YAW = HEADING + Math.PI, UP = 3.45;
  // rot: a piece's turn in the U4 frame. rot 0: its decorated face (+z) looks down the axis toward the gate (-v);
  // its +x lies along +u. rot π/2 faces +u, -π/2 faces -u, π faces +v.
  const facing = (fu, fv) => Math.atan2(fu, -fv);

  // Authored sizes (metres, model space: width x, height y, depth z), both models.
  const SIZE = {
    Fortress_Return_Wall_Left: [6.13, 4.65, 6.92], Royal_Fortress_Gate: [11.44, 4.63, 1.84], Fortress_Return_Wall_Right: [6.45, 4.77, 6.91],
    Twin_Lamassu_Portal: [8.42, 3.57, 1.29], Sacred_Tree_Procession_Wall: [7.54, 2.95, 1.08], Four_Arch_Fortress_Arcade: [7.96, 3.05, 1.16],
    Battered_Corner_Tower: [2.36, 3.52, 2.36], Open_Gallery_Tower: [1.85, 3.85, 1.85], Winged_Sun_Relief_Wall: [3.51, 2.68, 0.97],
    Priest_Relief_Wall: [2.98, 2.76, 0.97], Lion_Relief_Wall: [3.64, 2.69, 0.99], Rosette_Pilaster: [1.39, 3.2, 1.04],
    Crimson_Sun_Standard: [1.65, 3.54, 0.22], Freestanding_Carved_Arch: [3.7, 3.28, 1.29],
    Lamassu_Fortified_Wall: [5.92, 4.15, 1.37], Processional_Temple_Gate: [11.23, 4.24, 2.35], Inscribed_Royal_Stela: [3.12, 4.47, 0.89],
    Ruined_Stairway: [4.66, 2.22, 1.67], Ruined_Rectangular_Portal: [3.85, 2.68, 1.12], Four_Bay_Colonnade: [3.96, 2.45, 1.61],
    Column_Tall_Capital: [1.18, 2.91, 1.15], Column_Small_Capital: [0.9, 2.34, 0.88], Column_Broken_Medium: [0.84, 1.7, 0.84],
    Column_Broken_Stump: [0.86, 0.93, 0.84], Column_Broken_Tall: [0.98, 2.28, 0.96], Carved_Stone_Trough: [4.15, 1.66, 1.15],
    Relief_Drum_Pedestal: [2.12, 1.15, 2.12], Fallen_Royal_Head: [3.33, 2.29, 1.28], Boulder_Upright: [2.19, 1.75, 1.16],
    Boulder_Low: [2.32, 1.11, 0.92], Fallen_Masonry_Rubble: [4.7, 1.07, 1.27], Brazier_With_Fire: [1.54, 2.37, 1.54],
    Brazier_Unlit: [1.54, 1.39, 1.54], Tattered_Sun_Banner: [1.14, 2.98, 0.75], Dry_Reeds_Tall: [1.94, 1.92, 0.72],
    Dry_Thorn_Bush: [1.46, 1.45, 0.72], Dry_Grass_Clump: [1.43, 1.62, 0.74], Dead_Gnarled_Tree: [2.48, 2.48, 0.97],
    Ruined_Double_Arch_Wall: [6.55, 2.24, 0.98]
  };
  const KIT_WALLS = new Set(['Fortress_Return_Wall_Left', 'Royal_Fortress_Gate', 'Fortress_Return_Wall_Right', 'Twin_Lamassu_Portal',
    'Sacred_Tree_Procession_Wall', 'Four_Arch_Fortress_Arcade', 'Battered_Corner_Tower', 'Open_Gallery_Tower', 'Winged_Sun_Relief_Wall',
    'Priest_Relief_Wall', 'Lion_Relief_Wall', 'Rosette_Pilaster', 'Crimson_Sun_Standard', 'Freestanding_Carved_Arch']);
  // openings measured on the authored meshes: [centre along x, half width, height] as fractions of the piece
  const OPENING = { Royal_Fortress_Gate: [-0.0015, 0.0565, 0.496], Twin_Lamassu_Portal: [-0.0115, 0.0845, 0.626],
    Freestanding_Carved_Arch: [0.005, 0.146, 0.758], Ruined_Rectangular_Portal: [0, 0.16, 0.62] };

  // ---- the city
  // The enclosure: front (across the road), right, back (through the temple gate), left; clockwise from the
  // front-left bastion. The walls follow the plateau's rim: the road enters at the royal gate, U5-a leaves by the
  // lamassu portal, U4-west and U4-east by breaches, U4-east returns outside the left wall.
  const RING = [[-136, -145], [138, -145], [150, 27], [-140, 27]];
  const KIT = 5;                      // the fortress kit's scale: 13–15 m curtains, 18–21 m towers
  const TEMPLE_SPAN = 30.9;
  const AXIS_HALF = 8;                // the processional way's pavement (one strip tile across)           // the temple gate and its bastions across the back wall (|u|)
  const COURT_KIT = 3;                // the inner courts' walls
  const EDGES = RING.map((p, i) => {
    const q = RING[(i + 1) % RING.length], du = q[0] - p[0], dv = q[1] - p[1], L = Math.hypot(du, dv);
    let nu = -dv / L, nv = du / L;
    if ((0 - p[0]) * nu + (-60 - p[1]) * nv < 0) { nu = -nu; nv = -nv; }        // inward
    return { p, q, du: du / L, dv: dv / L, L, nu, nv };
  });
  // signed distance to the walls' line (positive inside)
  function inside(u, v) { let d = Infinity; for (const e of EDGES) d = Math.min(d, (u - e.p[0]) * e.nu + (v - e.p[1]) * e.nv); return d; }
  // the city floor: one gentle incline from the gate court (13.2 m) to the temple plaza (18 m), the temple terrace
  function cityFloor(a, u, v) {
    const terrace = UP * smooth(16.6, 20.1, v) * (1 - smooth(29, 43, v)) * (1 - smooth(17.5, 29, Math.abs(u)));
    return a[1] - 4.8 * (1 - smooth(-150, -40, v)) + terrace;
  }

  // the city and its causeway (a spawn here waits for the set)
  function within(a, x, z, pad = 0) {
    const [u, v] = local(a, x, z);
    return Math.abs(u) < 158 + pad && v > -262 - pad && v < 40 + pad;
  }

  // Low, overlapping scan faces rim the basin behind the back wall (shared U2 scans), outside the city.
  // [shared U2 scan, u, v, dimensions, yaw offset, embed]
  const ESCARPMENTS = [
    ['namaqualand_cliff_02', -81, 76, [36, 13, 22], .16, 2.8],
    ['mountainside', -65, 95, [31, 16, 23], .30, 3.0],
    ['rock_face_01', -41, 99, [32, 10, 18], .41, 2.0],
    ['rock_face_01', -75, 92, [26, 13, 21], .43, 3.6],
    ['namaqualand_cliff_02', 94, 85, [43, 13, 24], -.05, 2.5],
    ['rock_face_01', 119, 96, [43, 16, 27], -.36, 3.1],
    ['mountainside', 138, 109, [38, 21, 30], -.45, 3.5],
    ['namaqualand_cliff_02', 116, 139, [54, 15, 27], -.13, 3.0],
    ['rock_face_01', 136, 144, [39, 18, 28], -.30, 3.6],
    ['mountainside', 96, 159, [43, 17, 26], -.04, 3.4],
    ['namaqualand_cliff_02', 68, 179, [50, 16, 29], .08, 3.3],
    ['rock_face_01', 37, 191, [51, 17, 29], -.22, 3.3],
    ['mountainside', 12, 205, [36, 19, 28], .31, 3.4],
    ['namaqualand_cliff_02', -20, 185, [39, 14, 27], .25, 3.0],
    ['mountainside', -33, 204, [34, 21, 27], -.16, 3.9],
    ['rock_face_01', -63, 191, [45, 16, 26], .04, 3.0],
    ['rock_face_01', -88, 178, [41, 15, 23], .23, 2.8],
    ['namaqualand_cliff_02', -114, 158, [47, 14, 26], -.22, 3.2]
  ];
  // Broad banks tuck the scan backs into the ground, outside the walls only.
  const BANKS = [
    [-127, 48, 35, 39, 10.4], [-82, 100, 42, 37, 8.0], [-38, 113, 34, 27, 4.4],
    [73, 61, 47, 30, 2.8], [131, 103, 47, 43, 9.3], [148, 139, 39, 43, 11.2], [109, 158, 49, 30, 7.5],
    [-115, 177, 36, 37, 9.4], [-61, 210, 48, 35, 8.1], [-13, 211, 41, 39, 8.8], [43, 213, 48, 38, 10.3],
    [78, 192, 38, 36, 4.6]
  ];

  function backdrop(a, x, z, pad = 0) {
    const [u, v] = local(a, x, z);
    return Math.abs(u) < 178 + pad && v > 44 - pad && v < 286 + pad;
  }
  function surrounds(u, v, pad = 0) {
    return Math.abs(u) < 182 + pad && v > -182 - pad && v < 229 + pad;
  }
  function exclusion(a, x, z, pad = 0) {
    const [u, v] = local(a, x, z);
    return surrounds(u, v, pad) || backdrop(a, x, z, pad) || (v > -293 - pad && v < -140 && Math.abs(u - 2) < CAUSEWAY_HALF + 3 + pad);
  }
  // the dusk look: from the climb out of the river valley, full at the gate
  function lightWeight(a, x, z) {
    const [u, v] = local(a, x, z);
    return (1 - smooth(150, 205, Math.abs(u))) * smooth(-255, -165, v) * (1 - smooth(108, 193, v));
  }

  function routeSegments(a, I) {
    return I.PATHS.filter(({ id }) => id.startsWith('U4-') || id === 'U5-a').flatMap(({ id, pts }) => {
      const route = pts.map(([x, z, , width]) => [...local(a, x, z), width]);
      return route.slice(1).map(([u, v, w], i) => {
        const [u0, v0, w0] = route[i];
        const du = u - u0, dv = v - v0;
        return { id, u0, v0, w0, du, dv, dw: w - w0, length2: du * du + dv * dv };
      });
    });
  }
  // distance from a path's edge (negative inside its corridor)
  function routeClearance(a, I) {
    const segments = routeSegments(a, I);
    return (u, v) => {
      let distance = Infinity;
      for (const { u0, v0, w0, du, dv, dw, length2 } of segments) {
        const t = clamp(((u - u0) * du + (v - v0) * dv) / length2, 0, 1);
        distance = Math.min(distance, Math.hypot(u - u0 - du * t, v - v0 - dv * t) - w0 - dw * t);
      }
      return distance;
    };
  }
  // distance from the walked line of every route
  function routeLine(a, I) {
    const segments = routeSegments(a, I);
    return (u, v) => {
      let distance = Infinity;
      for (const { u0, v0, du, dv, length2 } of segments) {
        const t = clamp(((u - u0) * du + (v - v0) * dv) / length2, 0, 1);
        distance = Math.min(distance, Math.hypot(u - u0 - du * t, v - v0 - dv * t));
      }
      return distance;
    };
  }
  // The walled causeway: from the landing at mooring E (U3) up the road to the royal gate. Its line is the road's,
  // continued down to the shore; its floor is graded across (the walls stand on it).
  const PORTAL_V = -256, CAUSEWAY_HALF = 28;
  function causewayLine(a, I) {
    const E = I.PLAN.landmarks.moorings.find(m => m.id === 'E');
    const road = I.PATHS.find(p => p.id === 'U4-road').pts.map(([x, z]) => local(a, x, z)).filter(([, v]) => v < -140);
    return [local(a, ...E.shore), ...road];
  }
  function lineU(line, v) {
    for (let k = 1; k < line.length; k++) {
      const [u0, v0] = line[k - 1], [u1, v1] = line[k];
      if (v <= v1 || k === line.length - 1) return u0 + (u1 - u0) * clamp((v - v0) / (v1 - v0), 0, 1);
    }
    return line[0][0];
  }
  // how much of the causeway's graded floor a point takes (0 outside)
  function causewayWeight(line, u, v) {
    if (v < -292 || v > -146) return 0;
    return (1 - smooth(17.5, CAUSEWAY_HALF, Math.abs(u - lineU(line, v)))) * smooth(-290, -281, v) * (1 - smooth(-156, -146, v));
  }

  // where the routes cross the walls: [edge index, distance along it, route id, its corridor half width]
  function crossings(a, I) {
    const out = [];
    for (const s of routeSegments(a, I)) for (const [k, e] of EDGES.entries()) {
      const den = s.du * e.dv - s.dv * e.du;
      if (Math.abs(den) < 1e-9) continue;
      const ou = e.p[0] - s.u0, ov = e.p[1] - s.v0;
      const t = (ou * e.dv - ov * e.du) / den, w = (ou * s.dv - ov * s.du) / den;
      if (t < 0 || t > 1 || w < 0 || w > e.L) continue;
      out.push({ edge: k, s: w, id: s.id, half: s.w0 + s.dw * t, u: s.u0 + s.du * t, v: s.v0 + s.dv * t });
    }
    return out;
  }

  // Match the original stair and keep its side routes at grade; the city's floor inside the walls, the banks and
  // the legacy peaks' bench outside them.
  function terrain(a, grid, I) {
    const { nx, nz, h } = grid, { minX, cell } = I.WORLD;
    const clearance = routeClearance(a, I), line = causewayLine(a, I);
    // the causeway's floor: level across at the road's own height (sampled before anything moves)
    const crown = [];
    for (let v = -292; v <= -146; v++) { const [x, z] = point(a, lineU(line, v), v); crown.push(I.sampleGrid(grid, x, z)); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = minX + i * cell, z = -j * cell;
      if (Math.abs(x - a[0]) > 330 || Math.abs(z - a[2]) > 330) continue;
      const [u, v] = local(a, x, z);
      const k = j * nx + i, graded = causewayWeight(line, u, v);
      if (graded > 0) {
        const f = clamp(v + 292, 0, crown.length - 1.001), n = Math.floor(f);
        h[k] += graded * (crown[n] + (crown[n + 1] - crown[n]) * (f - n) - h[k]);
      }
      if (!surrounds(u, v, 12)) continue;
      const sd = inside(u, v);
      const w = smooth(-28, -4, sd);
      if (w > 0) h[k] += w * (cityFloor(a, u, v) - h[k]);
      if (w > .995) continue;
      const roadside = smooth(4, 22, clearance(u, v));
      if (roadside < .001) continue;
      const out = 1 - w;
      // Cut the untextured legacy peaks into a bench behind the dressed faces.
      const rim = Math.max(smooth(72, 111, Math.abs(u)), smooth(65, 111, v)) * smooth(-117, -82, v);
      const bench = a[1] + 7 - 3 * Math.max(smooth(190, 227, v), smooth(145, 173, Math.abs(u)));
      h[k] += (Math.min(h[k], bench) - h[k]) * rim * roadside * out;
      let lift = 0, cut = 0;
      for (const [bu, bv, ru, rv, rise] of BANKS) {
        const r = ((u - bu) / ru) ** 2 + ((v - bv) / rv) ** 2;
        if (r >= 1) continue;
        const y = rise * (1 - r) ** 2;
        lift = Math.max(lift, y);
        cut = Math.min(cut, y);
      }
      h[k] += (lift + cut) * roadside * out * smooth(4, 22, -sd);
    }
  }

  // ------------------------------------------------------------------ the plan (pure: node tests and runtime)
  // floor(x, z): the ground height (Irkalla space) after terrain(). Returns the pieces (world placement, scale,
  // culling range, shadow, block) and the colliders (oriented boxes, as irkalla-world.js tests them).
  function plan(I, floor) {
    const a = I.ANCHOR.U4, clearance = routeClearance(a, I), line = routeLine(a, I);
    const pieces = [], boxes = [], reserved = [];
    // the ground plan (irkalla-terrain.js paves from it): ch 0 the processional way, 1 plazas and streets,
    // 2 floors (houses, courts); medallions inlaid in the pavement; the courts' patterned floors
    const ground = { shapes: [], medallions: [], courts: [] };
    const pave = (ch, shape) => ground.shapes.push(Object.assign({ ch, w: 1, soft: 1.5 }, shape));
    const box = (u, v, hx, hz, y0, h, rot, tag = 'u4-city') => {
      const [cx, cz] = point(a, u, v), yaw = YAW + rot;
      boxes.push({ cx, cz, hx, hz, y0: y0 - .15, y1: y0 + h, yaw, c: Math.cos(yaw), s: Math.sin(yaw), tag });
    };
    // the lowest (or highest) ground under a footprint (model x along (cos rot, sin rot), +z along (sin rot, -cos rot))
    const seatAt = (u, v, w, d, rot, how) => {
      const xu = Math.cos(rot), xv = Math.sin(rot), zu = Math.sin(rot), zv = -Math.cos(rot);
      let lo = Infinity, hi = -Infinity;
      for (const [fx, fz] of [[0, 0], [-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5], [0, -.5], [0, .5], [-.5, 0], [.5, 0]]) {
        const [x, z] = point(a, u + xu * fx * w + zu * fz * d, v + xv * fx * w + zv * fz * d), y = floor(x, z);
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return how === 'max' ? hi : how === 'mid' ? (lo + hi) / 2 : lo;
    };
    const free = (u, v, r) => reserved.every(([ru, rv, rr]) => Math.hypot(u - ru, v - rv) > r + rr);
    function add(name, u, v, scale, rot = 0, o = {}) {
      const [w0, h0, d0] = SIZE[name], s = Array.isArray(scale) ? scale : [scale, scale, scale];
      const w = w0 * s[0], h = h0 * s[1], d = d0 * s[2];
      // the walked line of every route stays free (the gates and breaches are placed on it on purpose)
      if (!o.keep && line(u, v) < (o.clear ?? Math.hypot(w, d) * .5) + (o.margin ?? 3)) return null;
      const y = o.y !== undefined ? o.y : seatAt(u, v, w, d, rot, o.seat) - (o.embed ?? .06 * h);
      const [x, z] = point(a, u, v);
      const p = { name, u, v, x, y, z, yaw: YAW + rot, scale: s, size: [w, h, d], tilt: o.tilt || null,
        range: o.range ?? Infinity, shadow: !!o.shadow, tag: o.tag || '' };
      pieces.push(p);
      if (o.reserve) reserved.push([u, v, o.reserve]);
      if (o.solid !== false) {
        const xu = Math.cos(rot), xv = Math.sin(rot);
        if (Array.isArray(o.solid)) for (const [du, hx, hz, hh] of o.solid) box(u + xu * du, v + xv * du, hx, hz, y, hh ?? h, rot);
        else box(u, v, w * .5 * (o.fit ?? .94), d * .5 * (o.fitD ?? .82), y, h, rot);
      }
      return p;
    }
    // a gate, portal or arch: colliders on both piers, the opening free
    function gateway(name, u, v, scale, rot, o = {}) {
      const s = Array.isArray(scale) ? scale : [scale, scale, scale], [w0, h0, d0] = SIZE[name], [oc, oh, oy] = OPENING[name];
      const w = w0 * s[0], h = h0 * s[1], d = d0 * s[2], c = oc * w, half = oh * w, pier = (w / 2 - half) / 2;
      return add(name, u, v, s, rot, Object.assign({ keep: true, seat: 'lo', solid: [
        [c - half - pier + .2, pier, d * .5 * .9, h], [c + half + pier - .2, pier, d * .5 * .9, h],
        // the lintel over the opening (the camera, a jump)
        [c, half, d * .5 * .9, h - oy * h - .5]
      ] }, o));
    }
    // lintel boxes start at the ground: lift them over the opening
    function lift(p, name) {
      if (!p) return;
      const [, , oy] = OPENING[name], last = boxes[boxes.length - 1];
      last.y0 = p.y + oy * p.size[1]; last.y1 = p.y + p.size[1];
    }

    // ---- the ring: modules and towers filled along an edge between its fixed pieces
    const MODULES = ['Lion_Relief_Wall', 'Winged_Sun_Relief_Wall', 'Priest_Relief_Wall', 'Sacred_Tree_Procession_Wall', 'Four_Arch_Fortress_Arcade'];
    function combos(kit) {
      const out = [], W = n => SIZE[n][0] * kit;
      for (const a1 of MODULES) {
        out.push([a1]);
        for (const a2 of MODULES) {
          if (a2 === a1) continue;
          out.push([a1, a2]);
          for (const a3 of MODULES) if (a3 !== a2 && a3 !== a1) out.push([a1, a2, a3]);
        }
      }
      return out.map(c => ({ c, w: c.reduce((t, n) => t + W(n), 0) }));
    }
    const COMBOS = { [KIT]: combos(KIT), [COURT_KIT]: combos(COURT_KIT) };
    function pick(L, kit, seed) {
      const fit = COMBOS[kit].filter(o => L / o.w > .92 && L / o.w < 1.1);
      if (fit.length) return fit[Math.floor(hash(seed) * fit.length)].c;
      return COMBOS[kit].reduce((b, o) => Math.abs(L / o.w - 1) < Math.abs(L / b.w - 1) ? o : b).c;
    }
    // fill [s0, s1] along a wall line from P in direction (du, dv), the decorated faces toward rot
    function fill(P, du, dv, s0, s1, rot, kit, seed, o = {}) {
      const L = s1 - s0, T = SIZE.Open_Gallery_Tower[0] * kit, at = s => [P[0] + du * s, P[1] + dv * s];
      if (L < 4) return;
      const bayLen = o.bay ?? 38 * kit / KIT;
      let nb = 1, best = Infinity;
      for (let n = 1; n <= 9; n++) {
        const Lb = (L - (n - 1) * T) / n;
        if (Lb < 9 * kit / KIT) break;
        if (Math.abs(Lb - bayLen) < best) { best = Math.abs(Lb - bayLen); nb = n; }
      }
      const Lb = (L - (nb - 1) * T) / nb;
      let s = s0;
      for (let b = 0; b < nb; b++) {
        if (b) {
          const [u, v] = at(s + T / 2);
          const t = add('Open_Gallery_Tower', u, v, kit, rot, { keep: true, shadow: o.shadow ?? kit === KIT, fit: .9, fitD: .9, tag: o.tag || 'tower' });
          if (t && o.banners && (o.banners === 'all' || hash(seed + b * 3.1) > .35)) banner(t, rot);
          s += T;
        }
        if (Lb < SIZE.Priest_Relief_Wall[0] * kit * .7) {          // a short bay: one pilaster
          const [u, v] = at(s + Lb / 2);
          add('Rosette_Pilaster', u, v, [Lb / SIZE.Rosette_Pilaster[0], kit, kit], rot, { keep: true, tag: o.tag || '' });
          s += Lb; continue;
        }
        const combo = pick(Lb, kit, seed + b * 7.3);
        const sx = Lb / combo.reduce((t, n) => t + SIZE[n][0] * kit, 0);
        for (const n of combo) {
          const w = SIZE[n][0] * kit * sx, [u, v] = at(s + w / 2);
          add(n, u, v, [kit * sx, kit, kit], rot, { keep: true, shadow: o.shadow ?? kit === KIT, embed: .5, fit: .98, fitD: .8, tag: o.tag || 'curtain' });
          s += w;
        }
      }
    }
    // a hanging standard on a tower's decorated face, its top at 80 % of the tower
    function banner(t, rot) {
      const sc = 2.7, [bw, bh] = SIZE.Crimson_Sun_Standard, fu = Math.sin(rot), fv = -Math.cos(rot), off = t.size[2] / 2 + .35;
      add('Crimson_Sun_Standard', t.u + fu * off, t.v + fv * off, sc, rot, { keep: true, solid: false, y: t.y + t.size[1] * .8 - bh * sc, range: 420 });
    }

    // corner bastions
    for (const [k, [u, v]] of RING.entries()) {
      const e = EDGES[k], rot = k < 2 ? 0 : Math.PI;
      const t = add('Battered_Corner_Tower', u, v, 6, rot, { keep: true, shadow: true, fit: .92, fitD: .92, tag: 'bastion' });
      if (k < 2) banner(t, rot);
      void e;
    }
    const cross = crossings(a, I);
    const CORNER = SIZE.Battered_Corner_Tower[0] * 6 / 2;
    for (const [k, e] of EDGES.entries()) {
      // decorated faces: outward on the front (the approach from the river), inward elsewhere (the city)
      const out = k === 0, fu = out ? -e.nu : e.nu, fv = out ? -e.nv : e.nv, rot = facing(fu, fv);
      const specials = [];
      for (const c of cross.filter(c => c.edge === k)) {
        if (c.id === 'U4-road') c.s = (0 - e.p[0]) / e.du;                // the royal gate on the axis (u 0)
        const [cu, cv] = [e.p[0] + e.du * c.s, e.p[1] + e.dv * c.s];
        if (c.id === 'U4-road') {
          // the royal gate: the road through its arch
          const sc = 5.4, half = SIZE.Royal_Fortress_Gate[0] * sc / 2;
          const g = gateway('Royal_Fortress_Gate', cu, cv, sc, rot, { shadow: true, tag: 'gate' });
          lift(g, 'Royal_Fortress_Gate');
          if (g) for (const sgn of [-1, 1]) {
            // standards on the two gate towers, braziers before them
            const tu = cu + Math.cos(rot) * sgn * .205 * g.size[0], tv = cv + Math.sin(rot) * sgn * .205 * g.size[0];
            banner({ u: tu, v: tv, y: g.y, size: [0, g.size[1], g.size[2]] }, rot);
          }
          specials.push([c.s - half, c.s + half]);
        } else if (c.id === 'U5-a') {
          // toward the Seven Gates: the lamassu portal, its reliefs toward the city
          const sc = 4, half = SIZE.Twin_Lamassu_Portal[0] * sc / 2;
          lift(gateway('Twin_Lamassu_Portal', cu, cv, sc, rot, { shadow: true, tag: 'portal' }), 'Twin_Lamassu_Portal');
          specials.push([c.s - half, c.s + half]);
        } else {
          // a breach: the curtain fallen, two pilasters standing, the masonry in heaps beside the way
          const gap = c.half + 2.5, pw = SIZE.Rosette_Pilaster[0] * KIT;
          for (const sgn of [-1, 1]) {
            const s = c.s + sgn * (gap + pw / 2), [u, v] = [e.p[0] + e.du * s, e.p[1] + e.dv * s];
            add('Rosette_Pilaster', u, v, [KIT, KIT * (.62 + .2 * hash(s)), KIT], rot, { keep: true, tag: 'breach' });
            // the fallen curtain in heaps at the foot of the standing pilasters, inside and out (clear of the way)
            for (const side of [-1, 1]) {
              const ss = c.s + sgn * (gap + pw * .5), ru = e.p[0] + e.du * ss + e.nu * side * 5, rv = e.p[1] + e.dv * ss + e.nv * side * 5;
              add('Fallen_Masonry_Rubble', ru, rv, [1.7, 1.6 + hash(ss + side), 2.2], rot + .5 * (hash(ss * side) - .5), { margin: 1, range: 300, tag: 'breach' });
            }
          }
          specials.push([c.s - gap - pw, c.s + gap + pw]);
        }
      }
      if (k === 2) {
        // the back wall: the temple gate (placed with the core) between its two bastions, |u| < 30.9
        specials.push([(e.p[0] - TEMPLE_SPAN) / -e.du, (e.p[0] + TEMPLE_SPAN) / -e.du]);   // the edge runs along -u
      }
      specials.sort((x, y) => x[0] - y[0]);
      // merge, then fill the free runs between the corner bastions and the specials
      let s = CORNER;
      for (const [x0, x1] of specials) {
        if (x0 > s) fill(e.p, e.du, e.dv, s, x0, rot, KIT, k * 31 + s, { banners: true });
        s = Math.max(s, x1);
      }
      if (e.L - CORNER > s) fill(e.p, e.du, e.dv, s, e.L - CORNER, rot, KIT, k * 31 + s, { banners: true });
    }

    // ---- the core: the temple gate in the back wall, its stair, the lamassu, braziers on the stair top
    const temple = add('Processional_Temple_Gate', 0, 24.2, [3.18, 3.04, 2.25], 0, { keep: true, y: a[1] + UP - .04, shadow: true, solid: false, tag: 'temple' });
    void temple;
    box(-10.7, 24.2, 6.5, 1.87, a[1] + 2.1, 15, 0);
    box(10.7, 24.2, 6.5, 1.87, a[1] + 2.1, 15, 0);
    for (const sgn of [-1, 1]) {
      const t = add('Battered_Corner_Tower', sgn * 24.4, 25.6, 5.5, 0, { keep: true, shadow: true, fit: .92, fitD: .92, tag: 'bastion' });
      banner(t, 0);
    }
    add('Ruined_Stairway', 0, 13.7, [2.52, 1.58, 8.5], 0, { keep: true, embed: .06, shadow: true, solid: false, tag: 'stair' });
    add('Lamassu_Fortified_Wall', -27.3, 12.4, [2.87, 3.35, 2.65], .22, { keep: true, embed: .28, shadow: true, solid: [[0, 8.2, 1.55]] });
    for (const sgn of [-1, 1]) add('Brazier_With_Fire', sgn * 2.2, 19.5, .62, sgn * .4, { keep: true, y: a[1] + UP - .05, solid: [[0, .39, .39, 1.5]] });
    add('Four_Bay_Colonnade', 18.9, 6.2, [3.37, 3.27, 2.4], -.66, { keep: true, embed: .13, shadow: true,
      solid: [-5.1, -1.7, 1.7, 5.1].map(x => [x, .46, .46, 7]) });
    add('Ruined_Rectangular_Portal', -11.7, -5.9, 2.2, .14, { keep: true, embed: .12, solid: [[1.4, .66, .51, 6], [-1.4, .66, .51, 6]] });
    add('Column_Tall_Capital', 12.5, -7, 1.75, .19, { solid: [[0, .53, .53]] });
    add('Column_Small_Capital', 16, -11, 1.74, -.32, { solid: [[0, .48, .48]] });
    add('Column_Broken_Tall', -13, 2.3, 1.75, .26, { solid: [[0, .54, .54]] });
    add('Column_Broken_Medium', -17.2, 5.7, 1.35, .38, { solid: [[0, .42, .42]] });
    add('Fallen_Royal_Head', -21, -26, [1.31, 1.36, 1.42], .32, { embed: 1.19, shadow: true, solid: [[0, 1.62, .59]], reserve: 5 });
    add('Carved_Stone_Trough', 19, -27, 1.1, -.32, { embed: .39, solid: [[0, 1.93, .49]] });
    add('Relief_Drum_Pedestal', -18, -46, 1.31, .09, { embed: .12, solid: [[0, 1.19, 1.19]] });

    // ---- the processional axis: fire bowls and standards in pairs from the gate court to the stair
    for (const v of [-133, -110, -87, -64, -41, -18]) for (const sgn of [-1, 1]) {
      add('Brazier_With_Fire', sgn * 10.5, v, 1.5, 0, { keep: true, embed: .05, range: 340, solid: [[0, .95, .95, 3.4]], tag: 'axis' });
    }
    for (const v of [-121.5, -98.5, -75.5, -52.5, -29.5]) for (const sgn of [-1, 1]) {
      add('Tattered_Sun_Banner', sgn * 11.2, v, 2.3, 0, { keep: true, embed: .05, range: 340, solid: [[0, .55, .55, 6.5]], tag: 'axis' });
    }
    // ---- the walled causeway from the landing (mooring E) up to the royal gate: two unbroken curtains of the
    // city's own kit, bays and gallery towers joined end to end, from the royal gate's towers down to the bastions
    // of the lamassu gate over the landing; cold fire bowls in pairs along the climb
    const way = causewayLine(a, I);
    for (const v of [-168, -192, -216, -240]) for (const sgn of [-1, 1]) {
      add('Brazier_With_Fire', lineU(way, v) + sgn * 9.6, v, 1.5, 0, { keep: true, embed: .1, range: 420, solid: [[0, .95, .95, 3.4]], tag: 'causeway' });
    }
    {
      const P0 = [0, -150], P1 = [lineU(way, PORTAL_V), PORTAL_V], L = Math.hypot(P1[0] - P0[0], P1[1] - P0[1]);
      const tu = (P1[0] - P0[0]) / L, tv = (P1[1] - P0[1]) / L, nu = tv, nv = -tu;        // t toward the landing, n to -u
      const OFF = 16, CK = COURT_KIT;                                                      // wall line, kit scale
      const TW = SIZE.Battered_Corner_Tower[0] * 4.2;                                      // the landing bastions
      for (const sgn of [-1, 1]) {
        const rot = facing(-sgn * nu, -sgn * nv);                                          // the reliefs face the road
        // from inside the royal gate's front (P0 is its outer face) to inside the landing bastion
        fill([P0[0] + nu * sgn * OFF, P0[1] + nv * sgn * OFF], tu, tv, -.6, L - TW / 2 + .6, rot, CK, 57 + sgn * 13,
          { tag: 'causeway', shadow: true, banners: 'all', bay: 21 });
      }
      // the landing gate: lamassu toward the river between two bastions with standards; the curtains run into them
      const rot = facing(tu, tv);
      lift(gateway('Twin_Lamassu_Portal', P1[0], P1[1], 3.6, rot, { shadow: true, tag: 'portal' }), 'Twin_Lamassu_Portal');
      const half = SIZE.Twin_Lamassu_Portal[0] * 3.6 / 2, tw = TW;
      for (const sgn of [-1, 1]) {
        const [u, v] = [P1[0] + nu * sgn * (half + tw / 2 - .3), P1[1] + nv * sgn * (half + tw / 2 - .3)];
        const t = add('Battered_Corner_Tower', u, v, 4.2, rot, { keep: true, shadow: true, fit: .92, fitD: .92, tag: 'portal' });
        banner(t, rot);
      }
      // the landing: two cold fire bowls where the quay meets the shore
      for (const sgn of [-1, 1]) add('Brazier_With_Fire', lineU(way, -271) + sgn * 7.5, -271, 1.5, 0, { keep: true, embed: .1, range: 420, solid: [[0, .95, .95, 3.4]], tag: 'causeway' });
    }
    // inside the gate: two stelae turned to the axis
    for (const sgn of [-1, 1]) add('Inscribed_Royal_Stela', sgn * 26, -124, 2.6, -sgn * Math.PI / 2 * .75, { shadow: true, tilt: [-.06, sgn * .03], embed: .4, fit: .8, fitD: .9 });

    // ---- the left quarter
    add('Lamassu_Fortified_Wall', -88, 2, 4.2, .72, { shadow: true, embed: .35, reserve: 18, fitD: .7 });
    add('Inscribed_Royal_Stela', -54, -66, 4, .38, { shadow: true, tilt: [-.19, .04], embed: .9, reserve: 9, fit: .8, fitD: 1.2 });
    // the dead tree on its heap of fallen masonry
    add('Dead_Gnarled_Tree', -42, -30, 3.4, .5, { shadow: true, solid: [[0, 1.1, 1.1, 7]], reserve: 11 });
    for (let k = 0; k < 6; k++) {
      const ang = k / 6 * Math.PI * 2 + .3, r = 6.5 + 1.5 * hash(k);
      add(k % 3 ? 'Fallen_Masonry_Rubble' : 'Boulder_Low', -42 + Math.cos(ang) * r, -30 + Math.sin(ang) * r, k % 3 ? [1.2, 1.4, 1.4] : 1.6,
        facing(Math.cos(ang), Math.sin(ang)) + Math.PI / 2, { range: 200, margin: 1, embed: .25 });
    }
    // a ruined colonnade on the left of the axis, mirroring the right one
    for (const [k, v] of [-78, -66, -54, -42].entries()) {
      const names = ['Column_Tall_Capital', 'Column_Broken_Tall', 'Column_Tall_Capital', 'Column_Broken_Medium'];
      add(names[k], -27, v, [3, 3, 3].map(x => x * (k % 2 ? .95 : 1)), .2 * k, { shadow: true, solid: [[0, 1.6, 1.6]], range: 320 });
    }
    add('Fallen_Masonry_Rubble', -31, -60, [1.6, 1.5, 1.5], .4, { range: 220, margin: 1 });

    // ---- the right quarter
    // the long colonnade facing the axis
    for (const v of [-71, -57.5, -44, -30.5]) {
      add('Four_Bay_Colonnade', 30, v, 3.4, -Math.PI / 2, { shadow: true, embed: .15, keep: true,
        solid: [-5.9, -2, 2, 5.9].map(x => [x, .75, .75]) });
    }
    reserved.push([30, -51, 26]);
    // the round dais: the relief drum ringed by fire bowls and standards
    add('Relief_Drum_Pedestal', 82, -48, 4, 0, { shadow: true, solid: [[0, 3.9, 3.9]], reserve: 17 });
    for (let k = 0; k < 4; k++) {
      const ang = k / 4 * Math.PI * 2 + Math.PI / 4;
      add('Brazier_With_Fire', 82 + Math.cos(ang) * 10.5, -48 + Math.sin(ang) * 10.5, 1.4, 0, { margin: 1, range: 300, solid: [[0, .9, .9, 3.2]] });
    }
    for (const sgn of [-1, 1]) add('Tattered_Sun_Banner', 82 + sgn * 13, -48 + 6, 2.2, 0, { margin: 1, range: 300, solid: [[0, .55, .55, 6.4]] });
    lift(gateway('Ruined_Rectangular_Portal', 118, -52, 3.2, -Math.PI / 2, { keep: false, shadow: true }), 'Ruined_Rectangular_Portal');
    reserved.push([118, -52, 9]);
    lift(gateway('Freestanding_Carved_Arch', 62, -22, 3, 0, { keep: false, shadow: true }), 'Freestanding_Carved_Arch');
    reserved.push([62, -22, 9]);
    // columns along the back wall, right
    for (const [k, u] of [48, 66, 84, 102, 120].entries()) {
      const n = ['Column_Tall_Capital', 'Column_Broken_Tall', 'Column_Tall_Capital', 'Column_Broken_Medium', 'Column_Small_Capital'][k];
      add(n, u, 18.5, 3, .3 * k, { shadow: true, solid: [[0, 1.6, 1.6]], range: 320 });
    }

    // ---- walled courts (the inner wards): kit walls at court scale, gallery towers at the corners, an arch
    // toward the axis
    function court(cu, cv, W, D, openTo, seed) {
      const half = [W / 2, D / 2], corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [cu + x * half[0], cv + y * half[1]]);
      const T = SIZE.Open_Gallery_Tower[0] * COURT_KIT;
      for (const [u, v] of corners) add('Open_Gallery_Tower', u, v, COURT_KIT * 1.1, 0, { keep: true, shadow: true, fit: .9, fitD: .9 });
      for (let k = 0; k < 4; k++) {
        const P = corners[k], Q = corners[(k + 1) % 4], du = Math.sign(Q[0] - P[0]), dv = Math.sign(Q[1] - P[1]), L = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
        // outward face: the court's walls show their reliefs to the streets
        const nu = dv, nv = -du, rot = facing(nu, nv);
        const s0 = T * 1.1 / 2, s1 = L - T * 1.1 / 2;
        const openSide = (openTo === 'u+' && du === 0 && P[0] > cu) || (openTo === 'u-' && du === 0 && P[0] < cu);
        if (openSide) {
          const mid = L / 2, aw = SIZE.Freestanding_Carved_Arch[0] * 3.4;
          const [u, v] = [P[0] + du * mid, P[1] + dv * mid];
          lift(gateway('Freestanding_Carved_Arch', u, v, 3.4, rot, { shadow: true }), 'Freestanding_Carved_Arch');
          fill(P, du, dv, s0, mid - aw / 2, rot, COURT_KIT, seed + k, { bay: 22 });
          fill(P, du, dv, mid + aw / 2, s1, rot, COURT_KIT, seed + k + .5, { bay: 22 });
        } else fill(P, du, dv, s0, s1, rot, COURT_KIT, seed + k, { bay: 22 });
      }
      reserved.push([cu, cv, Math.hypot(W, D) / 2 + 4]);
      pave(2, { u: cu, v: cv, hw: W / 2 - 1.2, hd: D / 2 - 1.2, rot: 0, soft: 1 });
      ground.courts.push([cu, cv, W / 2, D / 2]);
      // inside: a drum pedestal and a fire bowl
      add('Relief_Drum_Pedestal', cu, cv, 2.4, .3, { solid: [[0, 2.3, 2.3]], range: 220 });
      add('Brazier_Unlit', cu + W * .25, cv - D * .2, 1.6, 0, { range: 160, margin: 1, solid: [[0, .9, .9]] });
    }
    court(-90, -108, 52, 38, 'u+', 11);
    court(86, -89, 40, 24, 'u-', 23);

    // ---- the fallen houses: low foundations (masonry heaps in rectangles) over the free blocks of both quarters
    // candidates over the city, nearest the axis first (the quarters fill outward); every block keeps a street
    let houses = 0;
    const lots = [];
    for (let k = 0; k < 900; k++) {
      const u = -134 + hash(k * 1.37 + .11) * 278, v = -140 + hash(k * 2.71 + .37) * 158;
      lots.push([u, v, k]);
    }
    lots.sort((p, q) => Math.abs(p[0]) - Math.abs(q[0]));
    for (const [u, v, k] of lots) {
      const n = k * 7.13 + 1.9;
      if (Math.abs(u) < 21 || inside(u, v) < 11) continue;
      if ((Math.abs(u) < 44 && v < -106) || (Math.abs(u) < 40 && v > -42)) continue;   // the gate court, the stair plaza
      const W = 10 + 7 * hash(n + 2), D = 7.5 + 5.5 * hash(n + 3), r = Math.hypot(W, D) / 2;
      if (!free(u, v, r + 3.5) || line(u, v) < r + 3) continue;
      const rot = (hash(n + 5) < .5 ? 0 : Math.PI / 2) + (hash(n + 6) - .5) * .08;
      reserved.push([u, v, r]);
      if (hash(n + 4) < .16) continue;                                // a few lots stay open (dust, scrub)
      foundation(u, v, W, D, rot, n);
      pave(2, { u, v, hw: W / 2 - .4, hd: D / 2 - .4, rot, soft: 1, w: .55 + .45 * hash(n + 15) });
      houses++;
    }
    function foundation(cu, cv, W, D, rot, n) {
      const xu = Math.cos(rot), xv = Math.sin(rot), zu = Math.sin(rot), zv = -Math.cos(rot), door = Math.floor(hash(n + 7) * 4);
      const sides = [[0, -D / 2, W, 0], [W / 2, 0, D, Math.PI / 2], [0, D / 2, W, Math.PI], [-W / 2, 0, D, -Math.PI / 2]];
      for (const [k, [ox, oz, L, turn]] of sides.entries()) {
        const su = cu + xu * ox + zu * -oz, sv = cv + xv * ox + zv * -oz;
        const ax = Math.cos(rot + turn), av = Math.sin(rot + turn);
        if (hash(n + k * 1.7) < .12 && k !== door) {
          // a standing stretch: the ruined arcade
          add('Ruined_Double_Arch_Wall', su, sv, [L / SIZE.Ruined_Double_Arch_Wall[0], 1.5 + .4 * hash(n + k), 1.5], rot + turn, { margin: 1, range: 330, embed: .3, tag: 'house' });
          continue;
        }
        // the doorway: a 2.6 m gap in the middle of one side
        const runs = k === door ? [[-L / 2, -1.3], [1.3, L / 2]] : [[-L / 2, L / 2]];
        for (const [t0, t1] of runs) {
          const RL = t1 - t0, count = Math.max(1, Math.round(RL / 10.5)), seg = RL / count;
          for (let q = 0; q < count; q++) {
            const t = t0 + seg * (q + .5), pu = su + ax * t, pv = sv + av * t;
            add('Fallen_Masonry_Rubble', pu, pv, [seg / SIZE.Fallen_Masonry_Rubble[0] * 1.04, 1.1 + .9 * hash(n + q + k * 5 + t0), 1.6],
              rot + turn + (hash(n + q * 2.3 + k + t0) - .5) * .1, { margin: 1, range: 260, embed: .2, fitD: .7, tag: 'house' });
          }
        }
      }
      if (hash(n + 9) < .55) add('Column_Broken_Stump', cu + xu * W / 2 + zu * D / 2, cv + xv * W / 2 + zv * D / 2, 2.2, hash(n), { margin: 1, range: 200, solid: [[0, .9, .9]] });
      if (hash(n + 10) < .45) add(hash(n + 11) < .5 ? 'Dry_Grass_Clump' : 'Dry_Thorn_Bush', cu + (hash(n + 12) - .5) * W * .5, cv + (hash(n + 13) - .5) * D * .5, 1.2, hash(n + 14) * 6, { margin: 1, range: 90, solid: false });
    }

    // ---- scrub and stones in the streets' margins
    for (let k = 0; k < 70; k++) {
      const u = (hash(k * 3.3) - .5) * 270, v = -140 + hash(k * 5.1) * 158;
      if (inside(u, v) < 6 || Math.abs(u) < 13 || !free(u, v, 2)) continue;
      const kind = ['Dry_Grass_Clump', 'Dry_Reeds_Tall', 'Boulder_Low', 'Dry_Grass_Clump', 'Fallen_Masonry_Rubble', 'Column_Broken_Stump'][k % 6];
      add(kind, u, v, kind === 'Fallen_Masonry_Rubble' ? [.9, 1, 1.2] : kind === 'Column_Broken_Stump' ? 1.8 : 1 + .5 * hash(k),
        hash(k * 7.7) * 6.28, { margin: 1.2, range: kind.startsWith('Dry_') ? 80 : 160, solid: kind.startsWith('Dry_') ? false : undefined, embed: .15 });
    }
    // ---- the pavements
    pave(0, { u: 0, v: -70.5, hw: AXIS_HALF, hd: 78.5, rot: 0, soft: 1.4 });                 // the processional way
    pave(1, { u: 0, v: -128, hw: 34, hd: 15, rot: 0, soft: 4, w: .9 });                     // the gate court
    pave(1, { u: 0, v: -15, hw: 30, hd: 22, rot: 0, soft: 4, w: .9 });                      // the stair plaza
    pave(1, { u: 30, v: -51, hw: 4.6, hd: 28, rot: 0, soft: 1.5 });                         // the colonnade's walk
    pave(1, { u: 82, v: -48, r: 16, soft: 3, w: .85 });                                     // the dais
    // the streets the old roads became (inside the walls), the causeway down to the landing
    pave(1, { line: causewayLine(a, I), half: 7, soft: 2.5, w: .85, fade: [-288, -281] });
    for (const s of routeSegments(a, I)) {
      if (s.id === 'U4-road') continue;
      pave(1, { line: [[s.u0, s.v0], [s.u0 + s.du, s.v0 + s.dv]], half: 3.4, soft: 2, w: .72, inside: true });
    }
    ground.medallions.push([0, -17, 6.5, 0], [0, -127, 6, 1], [82, -48, 11.5, 2]);
    // the front wall as an occluder (seen from the causeway): its line, its lowest crest, the royal gate's opening
    const gate = pieces.find(p => p.name === 'Royal_Fortress_Gate'), [oc, oh] = OPENING.Royal_Fortress_Gate;
    const front = { v: RING[0][1], crest: Math.min(...pieces.filter(p => p.tag === 'curtain' && p.v < RING[0][1] + 5).map(p => p.y + p.size[1] * .92)),
      open: [gate.u + (oc - oh) * gate.size[0], gate.u + (oc + oh) * gate.size[0]] };
    return { pieces, boxes, houses, crossings: cross, ground, front };
  }

  // The ground plan as a texture over the city (U4 frame): R the processional way, G plazas and streets, B floors,
  // A the city's ground (inside the walls and along the causeway); soft edges, frayed in the shader.
  const MASK_RECT = [-176, -290, 356, 356], MASK_SIZE = 512;
  function groundMask(a, I, city) {
    const [U0, V0, W, D] = MASK_RECT, N = MASK_SIZE, data = new Uint8Array(N * N * 4), du = W / N, dv = D / N;
    const put = (i, j, ch, w) => { const k = (j * N + i) * 4 + ch, b = Math.round(clamp(w, 0, 1) * 255); if (b > data[k]) data[k] = b; };
    const toLine = (u, v, pts) => {
      let d = Infinity;
      for (let k = 1; k < pts.length; k++) {
        const [u0, v0] = pts[k - 1], [u1, v1] = pts[k], eu = u1 - u0, ev = v1 - v0, L2 = eu * eu + ev * ev;
        const t = L2 > 1e-9 ? clamp(((u - u0) * eu + (v - v0) * ev) / L2, 0, 1) : 0;
        d = Math.min(d, Math.hypot(u - u0 - eu * t, v - v0 - ev * t));
      }
      return d;
    };
    for (const sh of city.ground.shapes) {
      let reach, cu, cv;
      if (sh.line) {
        const us = sh.line.map(p => p[0]), vs = sh.line.map(p => p[1]);
        cu = (Math.min(...us) + Math.max(...us)) / 2; cv = (Math.min(...vs) + Math.max(...vs)) / 2;
        reach = [Math.max(...us) - cu + sh.half + sh.soft, Math.max(...vs) - cv + sh.half + sh.soft];
      } else if (sh.r) { cu = sh.u; cv = sh.v; reach = [sh.r + sh.soft, sh.r + sh.soft]; }
      else { cu = sh.u; cv = sh.v; const e = Math.hypot(sh.hw, sh.hd) + sh.soft; reach = [e, e]; }
      const i0 = Math.max(0, Math.floor((cu - reach[0] - U0) / du)), i1 = Math.min(N - 1, Math.ceil((cu + reach[0] - U0) / du));
      const j0 = Math.max(0, Math.floor((cv - reach[1] - V0) / dv)), j1 = Math.min(N - 1, Math.ceil((cv + reach[1] - V0) / dv));
      const c = Math.cos(sh.rot || 0), s = Math.sin(sh.rot || 0);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const u = U0 + (i + .5) * du, v = V0 + (j + .5) * dv;
        let inner;                                                     // distance inside the shape's edge
        if (sh.line) {
          inner = sh.half - toLine(u, v, sh.line);
          if (sh.inside && inside(u, v) < 3) inner = Math.min(inner, inside(u, v) - 3);
        } else if (sh.r) inner = sh.r - Math.hypot(u - sh.u, v - sh.v);
        else {
          const x = (u - sh.u) * c + (v - sh.v) * s, z = -(u - sh.u) * s + (v - sh.v) * c;
          inner = Math.min(sh.hw - Math.abs(x), sh.hd - Math.abs(z));
        }
        let w = sh.w * clamp(inner / sh.soft + .5, 0, 1);
        if (sh.fade) w *= smooth(sh.fade[0], sh.fade[1], v);
        if (w > 0) put(i, j, sh.ch, w);
      }
    }
    // the city's ground: inside the walls (out to their foot) and along the causeway to the landing
    const road = causewayLine(a, I);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = U0 + (i + .5) * du, v = V0 + (j + .5) * dv;
      let w = smooth(-16, 1, inside(u, v));
      if (w < 1 && v < -140) w = Math.max(w, (1 - smooth(19, 30, toLine(u, v, road))) * smooth(-292, -283, v));
      put(i, j, 3, w);
    }
    return { data, size: N, rect: MASK_RECT };
  }

  const stoneShader = `
    varying vec3 u4StonePoint;
    uniform sampler2D u4Reliefs;
    vec3 u4WallTile(vec2 p, vec2 cell) {
      return texture2D(u4Reliefs, (cell + .07 + fract(p) * .86) / vec2(4.,3.)).rgb;
    }
  `;
  function wallMaterial(m, atlas) {
    m.onBeforeCompile = shader => {
      shader.uniforms.u4Reliefs = { value: atlas };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 u4StonePoint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nu4StonePoint=position;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + stoneShader)
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec3 u4Abs = abs(normalize(cross(dFdx(u4StonePoint), dFdy(u4StonePoint))));
          vec2 u4Projection = (u4Abs.y > max(u4Abs.x,u4Abs.z) ? u4StonePoint.xz :
            u4Abs.x > u4Abs.z ? u4StonePoint.zy : u4StonePoint.xy) * 2.4;
          vec3 u4Masonry = u4WallTile(u4Projection, vec2(1.,1.));
          diffuseColor.rgb *= mix(vec3(1.), clamp(u4Masonry * 3.8, .48, 1.46), .63);`);
    };
    m.customProgramCacheKey = () => 'u4-reliefs-v1';
  }

  function disposeImported(scene) {
    const materials = new Set(), geometry = new Set(), textures = new Set();
    scene.traverse(o => {
      if (o.geometry) geometry.add(o.geometry);
      if (o.material) for (const m of [o.material].flat()) materials.add(m);
    });
    for (const m of materials) {
      for (const v of Object.values(m)) if (v?.isTexture) textures.add(v);
      m.dispose();
    }
    for (const g of geometry) g.dispose();
    for (const t of textures) t.dispose();
  }

  // Two photographs stacked in one texture (the first over the second), each one's place in it as UV scale and
  // offset (flipY, as the images were): [sx, sy, ox, oy]
  function stackImages(T, top, bottom) {
    const a = top.image, b = bottom.image, W = Math.max(a.width, b.width), H = a.height + b.height;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    g.drawImage(a, 0, 0);
    g.drawImage(b, 0, a.height);
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace; texture.anisotropy = 8;
    texture.minFilter = T.LinearMipmapLinearFilter; texture.generateMipmaps = true;
    texture.name = 'U4_GroundAtlas';
    return { texture, soil: [a.width / W, a.height / H, 0, b.height / H], paving: [b.width / W, b.height / H, 0, 0] };
  }

  function create(T, ctx) {
    const I = root.SinIrkalla, a = I.ANCHOR.U4, group = new T.Group();
    group.name = 'U4_Kurnugi_City';
    const floor = (x, z) => I.sampleGrid(ctx.grid, x, z);
    const city = plan(I, floor);
    const rocks = ESCARPMENTS.filter(([, u, v, [w, , d]]) => inside(u, v) < -Math.hypot(w, d) * .5 - 6);
    const assets = root.SinIrkallaAssets;
    const state = { phase: 'idle', placements: city.pieces.length, houses: city.houses, rocks: rocks.length, triangles: 0, draws: 0,
      batches: 0, shown: 0, casting: 0, rockLOD: [], error: null };
    const url = src => root.__sinAsset ? root.__sinAsset(src) : src;
    const lightDirection = [S, C];
    const samples = [], rockBatches = [], sets = [], held = [];
    const scanNames = [...new Set(rocks.map(([name]) => name))];
    const eye = new T.Vector3();
    let models = [], pending = null, textures = [], active = false, disposed = false;
    let focusX = a[0], focusZ = a[2], scanClock = 0;
    const boxes = city.boxes;
    const rockSeats = rocks.map(([name, u, v, [w, h, d], turn, embed]) => {
      const [x, z] = point(a, u, v), yaw = Math.atan2(a[0] - x, a[2] - z) + turn;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const frontX = x + fx * d * .34, frontZ = z + fz * d * .34, side = w * .36;
      const y = Math.min(floor(x, z), floor(frontX, frontZ),
        floor(frontX + fz * side, frontZ - fx * side), floor(frontX - fz * side, frontZ + fx * side)) - embed;
      const c = Math.cos(yaw), s = Math.sin(yaw);
      boxes.push({ cx: x, cz: z, hx: w * .37, hz: d * .32, y0: y - .15, y1: y + h, yaw, c, s, tag: 'u4-escarpment' });
      return { name, x, y, z, yaw, size: [w, h, d] };
    });

    function clear() {
      ctx.material().userData.setU4Ground?.(null);
      group.removeFromParent();
      for (const o of group.children) if (o.isInstancedMesh) o.dispose();
      group.clear();
      for (const m of models) disposeImported(m);
      for (const t of textures) t.dispose();
      for (const key of held.splice(0)) assets.release(key);
      rockBatches.length = 0;
      sets.length = 0;
      models = []; textures = []; samples.length = 0;
    }
    async function load() {
      state.phase = 'loading';
      state.error = null;
      const renderer = ctx.renderer(), loader = await assets.gltfLoader(T, renderer);
      if (disposed) return;
      const image = new T.TextureLoader();
      const hold = (key, promise) => { held.push(key); return promise; };
      const results = await Promise.allSettled([
        loader.loadAsync(url(MODEL)), loader.loadAsync(url(WALLS)),
        image.loadAsync(url(GROUND)), image.loadAsync(url(PAVING)), image.loadAsync(url(RELIEFS)),
        hold('terrain-layers', assets.terrainLayers(T, renderer)),
        ...scanNames.map(name => hold('kit:' + name, assets.kit(T, renderer, name)))
      ]);
      const [model, walls, ground, paving, reliefs, layers, ...kits] = results;
      models = [model.value?.scene, walls.value?.scene].filter(Boolean);
      textures = [ground.value, paving.value, reliefs.value].filter(Boolean);
      if (disposed || !active) { clear(); if (!disposed) state.phase = 'idle'; return; }
      const failure = results.find(r => r.status === 'rejected');
      if (failure) throw failure.reason;
      for (const t of textures) { t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; }
      for (const m of models) m.updateMatrixWorld(true);
      const find = name => { for (const m of models) { const o = m.getObjectByName(name); if (o) return o; } return null; };
      const matrix = new T.Matrix4(), rotation = new T.Quaternion(), tilt = new T.Quaternion(), position = new T.Vector3(), sizing = new T.Vector3(), euler = new T.Euler();
      // one instanced batch per template mesh: every placement of a piece in one draw, culled per placement
      // (frustum and distance, frame()) by compacting the instance buffer
      const groups = new Map();
      for (const p of city.pieces) {
        const template = find(p.name);
        if (!template) throw Error('Missing U4 asset: ' + p.name);
        if (!groups.has(p.name)) groups.set(p.name, { template, placements: [], shadow: false });
        const g = groups.get(p.name);
        position.set(p.x, p.y, p.z);
        rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP, p.yaw);
        if (p.tilt) rotation.multiply(tilt.setFromEuler(euler.set(p.tilt[0], 0, p.tilt[1])));
        sizing.fromArray(p.scale);
        // the bounding sphere, widened for a caster whose shadow reaches into view from outside it
        const [w, h, d] = p.size, reach = p.shadow ? Math.max(12, h * 1.3) : 3;
        g.placements.push({ x: p.x, y: p.y + h / 2, z: p.z, r: Math.hypot(w, h, d) / 2 + reach, range: p.range, shadow: p.shadow,
          u: p.u, v: p.v, top: p.y + h, spread: Math.hypot(w, d) / 2 + 1, inner: inside(p.u, p.v) > 4,
          transform: new T.Matrix4().compose(position, rotation, sizing) });
        g.shadow ||= p.shadow;
      }
      state.triangles = state.draws = 0;
      for (const { template, placements, shadow } of groups.values()) {
        matrix.copy(template.matrixWorld).invert();
        // state per placement: 0 hidden, 1 shown (casting its shadow when the set casts), 2 shown without a shadow
        const set = { placements, items: [], shadow, state: new Uint8Array(placements.length).fill(1) };
        template.traverse(mesh => {
          if (!mesh.isMesh) return;
          const mats = [mesh.material].flat();
          if (mats.every(m => m.name.startsWith('Fire_Emissive'))) return;            // the fire bowls stand cold
          const relative = matrix.clone().multiply(mesh.matrixWorld);
          for (const m of mats) if (m.name === 'Weathered_Sandstone' && !m.userData.u4) { wallMaterial(m, reliefs.value); m.userData.u4 = true; }
          const item = new T.InstancedMesh(mesh.geometry, mesh.material, placements.length);
          item.name = 'U4_' + template.name;
          const full = new Float32Array(placements.length * 16);
          placements.forEach(({ transform }, i) => scanTransform.copy(transform).multiply(relative).toArray(full, i * 16));
          item.instanceMatrix.array.set(full);
          item.instanceMatrix.setUsage(T.DynamicDrawUsage);
          item.frustumCulled = false;                                  // culled per placement below
          item.receiveShadow = true;
          item.castShadow = shadow;
          item.userData.noReflect = true;
          group.add(item);
          // a caster's placements far from Sîn draw from a twin batch that casts no shadow (the shadow map covers
          // only his surroundings: the far walls would be drawn into it for nothing)
          let far = null;
          if (shadow) {
            far = new T.InstancedMesh(mesh.geometry, mesh.material, placements.length);
            far.name = item.name + '_NoShadow';
            far.instanceMatrix.setUsage(T.DynamicDrawUsage);
            far.frustumCulled = false;
            far.receiveShadow = true;
            far.userData.noReflect = true;
            far.count = 0; far.visible = false;
            group.add(far);
          }
          set.items.push({ item, far, full });
          state.draws += mats.length;
          state.triangles += (mesh.geometry.index?.count || mesh.geometry.attributes.position.count) / 3 * placements.length;
          if (template.name === 'Ruined_Stairway') { item.computeBoundingSphere(); samples.push(item); }
        });
        sets.push(set);
      }
      state.batches = group.children.length;
      for (const { value: kit } of kits) {
        const { name, levels, meta } = kit, [, low, coarse, horizon] = levels;
        // A scanned bank stands outside the walls: the kit's three coarse meshes and shared compressed material.
        const placements = rockSeats.filter(seat => seat.name === name).map(({ x, y, z, yaw, size }) => {
          position.set(x, y, z);
          sizing.set(...size.map((n, i) => n / meta.size[i]));
          rotation.setFromAxisAngle(T.Object3D.DEFAULT_UP, yaw - Math.atan2(...meta.front));
          return { x, z, level: -1, transform: new T.Matrix4().compose(position, rotation, sizing) };
        });
        const variant = [low, coarse, horizon].map(({ geometry, material, matrix }, i) => {
          const batch = new T.InstancedMesh(geometry, material, placements.length);
          batch.name = 'U4_Escarpment_' + name + '_LOD' + (i + 1);
          batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
          for (let j = 0; j < placements.length; j++) batch.setColorAt(j, rockTint);
          batch.userData.noReflect = true;
          batch.receiveShadow = true;
          batch.count = 0;
          group.add(batch);
          return { batch, matrix };
        });
        rockBatches.push({ placements, variant });
      }
      cullRocks(focusX, focusZ);
      const mask = groundMask(a, I, city);
      const planMap = new T.DataTexture(mask.data, mask.size, mask.size, T.RGBAFormat, T.UnsignedByteType);
      planMap.magFilter = T.LinearFilter; planMap.minFilter = T.LinearMipmapLinearFilter; planMap.generateMipmaps = true;
      planMap.wrapS = planMap.wrapT = T.ClampToEdgeWrapping; planMap.colorSpace = T.NoColorSpace; planMap.needsUpdate = true;
      planMap.name = 'U4_GroundPlan';
      textures.push(planMap);
      // the soils and the pavements in one texture (the terrain's program keeps within a phone's 16 samplers)
      const stack = stackImages(T, ground.value, paving.value);
      textures.push(stack.texture);
      for (const t of [ground.value, paving.value]) { t.dispose(); textures.splice(textures.indexOf(t), 1); }
      ctx.material().userData.setU4Ground?.({ atlas: stack.texture, soil: stack.soil, paving: stack.paving, plan: planMap, planRect: mask.rect,
        medallions: city.ground.medallions, courts: city.ground.courts, origin: a, direction: lightDirection, layers: layers.value });
      group.updateMatrixWorld(true);
      stair = [];
      for (let i = 0; i <= 140; i++) {
        const [px, pz] = point(a, 0, 6 + i * .11);
        stair.push(stairHeight(px, pz));
      }
      cullPieces(null, focusX, focusZ);                                 // (the stair is baked from the full set)
      ctx.root.add(group);
      group.updateMatrixWorld(true);
      state.phase = 'ready';
    }

    const scanTransform = new T.Matrix4(), rockTint = new T.Color().setRGB(.81, .70, .59);
    const frustum = new T.Frustum(), view = new T.Matrix4(), sphere = new T.Sphere();
    // show the placements in range (and in the camera's frustum when one is given); rewrite a batch's buffer only
    // when its visible set changes
    const SHADOW_REACH = 105;                                          // m from Sîn: the shadow map's square and more
    // From the causeway, below the front wall's crest, the city shows only over the wall and through the royal gate:
    // a piece inside whose top stays under the sightline over the crest, and outside the gate's view cone, is hidden.
    const { front } = city;
    function behindFront(p, ue, ve, ye) {
      const k = (p.v - ve) / (front.v - ve);
      if (p.top > ye + (front.crest - ye) * k) return false;
      return p.u + p.spread < ue + (front.open[0] - ue) * k || p.u - p.spread > ue + (front.open[1] - ue) * k;
    }
    function cullPieces(camera, x, z, y = Infinity) {
      if (camera) {
        camera.updateMatrixWorld();
        view.multiplyMatrices(camera.projectionMatrix, view.copy(camera.matrixWorld).invert()).multiply(ctx.root.matrixWorld);
        frustum.setFromProjectionMatrix(view);
      }
      const [ue, ve] = local(a, x, z), occluded = ve < front.v - 6 && Math.abs(ue) < 120 && y < front.crest - 1;
      let shown = 0, casting = 0;
      for (const set of sets) {
        const { placements, state: on, shadow } = set;
        let changed = false;
        for (let i = 0; i < placements.length; i++) {
          const p = placements[i];
          let next = Math.hypot(x - p.x, z - p.z) < p.range + (on[i] ? 10 : 0) && !(occluded && p.inner && behindFront(p, ue, ve, y)) ? 1 : 0;
          if (next && camera) { sphere.center.set(p.x, p.y, p.z); sphere.radius = p.r; next = frustum.intersectsSphere(sphere) ? 1 : 0; }
          if (next && shadow) next = p.shadow && Math.hypot(focusX - p.x, focusZ - p.z) < SHADOW_REACH + (on[i] === 1 ? 8 : 0) ? 1 : 2;
          if (next !== on[i]) { on[i] = next; changed = true; }
          if (next) shown++;
          if (next === 1 && shadow) casting++;
        }
        if (!changed) continue;
        for (const { item, far, full } of set.items) for (const [mesh, want] of [[item, 1], [far, 2]]) {
          if (!mesh) continue;
          const array = mesh.instanceMatrix.array;
          let k = 0;
          for (let i = 0; i < placements.length; i++) if (on[i] === want) array.set(full.subarray(i * 16, i * 16 + 16), 16 * k++);
          mesh.count = k;
          mesh.visible = k > 0;
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
      state.shown = shown;
      state.casting = casting;
    }
    function cullRocks(x, z) {
      const counts = [0, 0, 0];
      for (const { placements, variant } of rockBatches) {
        let changed = false;
        for (const p of placements) {
          const distance = Math.hypot(p.x - x, p.z - z);
          const next = distance < (p.level === 0 ? 92 : 80) ? 0 : distance < (p.level === 2 ? 159 : 177) ? 1 : 2;
          changed ||= next !== p.level;
          p.level = next;
          counts[next]++;
        }
        if (!changed) continue;
        for (const { batch } of variant) batch.count = 0;
        for (const p of placements) {
          const { batch, matrix } = variant[p.level];
          batch.setMatrixAt(batch.count++, scanTransform.copy(p.transform).multiply(matrix));
        }
        for (const { batch } of variant) {
          batch.visible = batch.count > 0;
          if (!batch.visible) continue;
          batch.instanceMatrix.needsUpdate = true;
          batch.computeBoundingSphere();
        }
      }
      state.rockLOD = counts;
    }

    let ray, origin, down, stair = null;
    function stairHeight(x, z) {
      if (!samples.length) return null;
      const [u, v] = local(a, x, z);
      if (Math.abs(u) > 5.82 || v < 6.0 || v > 21.45) return null;
      if (!ray) { ray = new T.Raycaster(); origin = new T.Vector3(); down = new T.Vector3(0, -1, 0); }
      origin.set(x, a[1] + 6, z);
      ray.set(origin, down);
      const hit = ray.intersectObjects(samples, false)[0];
      return hit ? hit.point.y : null;
    }
    // Bake exact tread heights when the model becomes resident. Ground and stairs then use the same local floor.
    function floorAt(x, z) {
      if (!samples.length) return null;
      const [u, v] = local(a, x, z);
      if (!stair || Math.abs(u) > 5.82 || v < 6 || v > 21.4) return null;
      return stair[Math.round((v - 6) / .11)];
    }

    return { id, state, boxes, floorAt, viewDirection: lightDirection,
      lightWeight: (x, z) => lightWeight(a, x, z),
      update(x, z) {
        focusX = x; focusZ = z;
        const [u, v] = local(a, x, z);
        const near = Math.abs(u) < 330 && v > -340 && v < 300;
        if (near) {
          active = true;
          if (!pending && state.phase === 'idle') pending = load().catch(e => {
            clear(); if (!disposed) { state.error = String(e); state.phase = 'failed'; console.error('[U4]', e); }
          }).finally(() => { pending = null; });
        } else if (active && (Math.abs(u) > 380 || v < -400 || v > 350)) {
          active = false;
          if (!pending) { clear(); stair = null; state.phase = 'idle'; }
        }
      },
      frame(dt, camera) {
        if (state.phase !== 'ready') return;
        if (!camera) return;
        ctx.root.worldToLocal(camera.getWorldPosition(eye));
        cullPieces(camera, eye.x, eye.z, eye.y);
        scanClock += dt;
        if (scanClock >= .24) { scanClock = 0; cullRocks(eye.x, eye.z); }
      },
      ready() { return pending || Promise.resolve(); },
      dispose() { disposed = true; active = false; clear(); state.phase = 'disposed'; }
    };
  }
  root.SinIrkallaU4 = { id, point, local, within, exclusion, lightWeight, terrain, plan, groundMask, create, inside, cityFloor, crossings,
    heading: HEADING, RING, SIZE };
  if (typeof module === 'object') module.exports = root.SinIrkallaU4;
})(typeof window === 'undefined' ? globalThis : window);
