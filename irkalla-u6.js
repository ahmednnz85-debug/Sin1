/* U6 — the Judgment Dais of Arkala: a weathered Babylonian tribunal on the existing dais.
   ---------------------------------------------------------------------------------------------
   The dais keeps its plan (irkalla-world.js: court Ø100 at y 52, dais Ø30 × 2 m, the entry ramp from the
   Seven Gates and the exit ramp toward Ganzir). This module dresses it:
     layout(d)     pure data in the authored frame: the throne at the back centre of the dais (the middle one of
                   the seven seats), six stone chairs on the back curve beside and behind it, a low crumbling
                   parapet, columns (intact, broken, fallen), rubble, a basin, the walkway's low broken walls.
                   Every piece gives one simplified collision box; the plan moves them with the Kurnugi block.
     create(T,ctx) the visuals: the dais floor (the uploaded round floor), its carved frieze and coursed wall,
                   the entry ramp and the walkway on the court (cracked flagstones), the carved ring at the
                   centre and the seal at the ramp's foot, faint ember light in the court's fissures, and the
                   kit pieces as one shared material and one instanced draw per piece.
   The way on to Ganzir is dressed too (its ramp's wedge and collision as planned, the U7-road paved, a few ruins
   beside it, the palace forecourt), and the land round the dais and the palace takes the kingdom's soils, rock
   and scanned cliffs (the U2 / U4 kit, shared): no greybox left there.
   Sources: the uploaded ruins GLB and the floor reference sheet (see tools/irkalla-u6/),
   processed by tools/irkalla-u6/ into assets/irkalla/u6/ (KTX2 + Meshopt). */
(function (root) {
  'use strict';
  const BASE = 'assets/irkalla/u6/';
  const LOAD_IN = 430, LOAD_OUT = 540, GROUND_IN = 1000, GROUND_OUT = 1120;
  // Piece footprints in the kit (source units, width × height × depth; pivot at the base centre, front +Z).
  const KIT = Object.freeze({
    Throne: [0.8829, 0.4918, 0.635], Chair_A: [0.286, 0.3689, 0.3017], Chair_B: [0.2968, 0.3634, 0.2863],
    Chair_C: [0.4039, 0.366, 0.2976], Wall_Curved: [0.6302, 0.1355, 0.2276], Wall_Straight: [0.464, 0.1657, 0.0818],
    Column_Intact: [0.202, 0.5452, 0.1956], Column_Broken: [0.2803, 0.3897, 0.3385], Basin: [0.1903, 0.1923, 0.2285],
    Rubble: [0.181, 0.1172, 0.2463], Column_Fallen: [0.3483, 0.1298, 0.1517] });
  // metres per kit unit: one scale for the tribunal (throne, chairs, walls), columns taller, the drum matching
  // the standing shafts, the basin and rubble at human size
  const SCALE = Object.freeze({ Throne: 13, Chair_A: 11, Chair_B: 11, Chair_C: 11, Wall_Curved: 11, Wall_Straight: 11,
    Column_Intact: 13, Column_Broken: 13, Column_Fallen: 16, Basin: 8, Rubble: 10 });
  // collision: share of the footprint that is solid (round shafts, the broken column's loose ring is passable)
  const SOLID = Object.freeze({ Column_Intact: [.72, .72], Column_Broken: [.5, .5], Column_Fallen: [.92, .8],
    Rubble: [.7, .6], Wall_Curved: null });
  const DEG = Math.PI / 180;
  const rotate = (yaw, u, v) => [u * Math.cos(yaw) + v * Math.sin(yaw), -u * Math.sin(yaw) + v * Math.cos(yaw)];
  const polar = (d, a, r) => [d.x + Math.sin(a) * r, d.z + Math.cos(a) * r];

  // ------------------------------------------------------------------ plan (pure)
  // d: { x, y, z, r, top, entry, exit } in the authored frame (angles: atan2(dx, dz) from the dais centre).
  function layout(d) {
    const far = Math.atan2(-(Math.sin(d.entry) + Math.sin(d.exit)), -(Math.cos(d.entry) + Math.cos(d.exit)));
    const props = [], seats = [], solids = [];
    const put = (name, x, y, z, yaw, extra = {}) => { const p = { name, x, y, z, yaw, s: SCALE[name], ...extra }; props.push(p); return p; };
    // seats: the throne in the middle (its back on the dais rim), three chairs on either side on the back curve
    const throneR = d.r - 1.6 - KIT.Throne[2] * SCALE.Throne / 2;
    const [tx, tz] = polar(d, far, throneR);
    seats.push(put('Throne', tx, d.top, tz, far + Math.PI));
    const CHAIRS = [[-1, 46, 'Chair_A'], [-1, 66, 'Chair_C'], [-1, 87, 'Chair_B'], [1, 46, 'Chair_B'], [1, 66, 'Chair_A'], [1, 87, 'Chair_C']];
    for (const [side, deg, name] of CHAIRS) {
      const a = far + side * deg * DEG, [x, z] = polar(d, a, d.r - 3.2);
      seats.push(put(name, x, d.top, z, a + Math.PI));
    }
    // the parapet: a low, broken polygon of wall stones on the back rim, behind the chairs (gaps where it fell)
    for (const deg of [-96, -58, -38, 38, 73, 95]) {
      const a = far + deg * DEG, [x, z] = polar(d, a, d.r - 0.62);
      put('Wall_Straight', x, d.top, z, a + Math.PI);
    }
    // on the court: the intact column on the left of the approach, the broken one front right, the fallen drum
    // lying near the left edge, rubble at the broken base and below a parapet gap
    const left = d.entry - 72 * DEG, right = d.entry + 45 * DEG;
    { const [x, z] = polar(d, left, d.r + 3.6); put('Column_Intact', x, d.y, z, left); }
    { const [x, z] = polar(d, right, d.r + 3.8); put('Column_Broken', x, d.y, z, right + 0.4); }
    { const a = d.entry - 38 * DEG, [x, z] = polar(d, a, d.r + 5.2); put('Column_Fallen', x, d.y, z, a + 1.25); }
    { const a = right + 12 * DEG, [x, z] = polar(d, a, d.r + 7.4); put('Rubble', x, d.y, z, a + 2.1); }
    { const a = far + 60 * DEG, [x, z] = polar(d, a, d.r + 2.2); put('Rubble', x, d.y, z, a - 0.7); }
    // the walkway (entry ramp foot → court edge): low broken walls either side, curved returns at its mouth
    const along = (dist, lateral) => {
      const [x, z] = polar(d, d.entry, dist), [ox, oz] = rotate(d.entry, lateral, 0);
      return [x + ox, z + oz];
    };
    const W = 7.3;
    for (const [dist, side, name] of [[35.5, -1, 'Wall_Curved'], [35.5, 1, 'Wall_Curved'], [44, -1, 'Wall_Straight'],
      [50.5, -1, 'Wall_Straight'], [47, 1, 'Wall_Straight']]) {
      const [x, z] = along(dist, side * (W + (name === 'Wall_Curved' ? 0.6 : 0)));
      // straight stones run along the walkway; the curved returns open toward it
      const yaw = name === 'Wall_Curved' ? d.entry - side * Math.PI / 2 : d.entry + Math.PI / 2;
      put(name, x, d.y, z, yaw);
    }
    { const [x, z] = along(55.5, 6.4); put('Basin', x, d.y, z, d.entry + 0.3); }
    { const [x, z] = along(56.5, -7.6); put('Rubble', x, d.y, z, d.entry + 0.9); }
    // the way to Ganzir (U7-road) and the palace's forecourt: a few ruins beside the paved way, never on it
    if (d.road && d.palace) {
      const line = ganzirLine(d), P = d.palace, cz = P.z;
      // standing on the ground: the lowest point under the piece's footprint (no corner left in the air)
      const seat = (name, x, z, y) => {
        if (!d.heightAt) return y;
        const r = Math.hypot(KIT[name][0], KIT[name][2]) * SCALE[name] / 2;
        return Math.min(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([u, v]) => d.heightAt(x + u, z + v)));
      };
      for (const [s, side, name, lat, turn] of GANZIR_WAY) {
        const at = station(line, s), x = at.x + at.nx * side * lat, z = at.z + at.nz * side * lat;
        put(name, x, seat(name, x, z, at.y), z, Math.atan2(at.tx, at.tz) + (name === 'Wall_Curved' ? -side * Math.PI / 2 : Math.PI / 2) + turn);
      }
      for (const [dx, dz, name, yaw] of FORECOURT) { const x = P.sill + dx, z = cz + dz; put(name, x, seat(name, x, z, P.y), z, yaw); }
    }
    // collision: one oriented box per piece (curved wall: three along its arc), at the piece's real size
    for (const p of props) {
      const [w, h, dep] = KIT[p.name].map(v => v * p.s), f = SOLID[p.name] || [.94, .94];
      const tag = p.name.startsWith('Chair') || p.name === 'Throne' ? 'seat' : 'u6-' + p.name.toLowerCase();
      p.solids = [];
      if (p.name === 'Wall_Curved') {
        // the arc: centre and two flanks, each a short stone run, following the piece's own plan
        for (const [u, v, turn, len] of [[0, -dep / 2 + .75, 0, w * .36], [-w * .34, -dep * .05, .62, w * .3], [w * .34, -dep * .05, -.62, w * .3]]) {
          const [ox, oz] = rotate(p.yaw, u, v);
          p.solids.push({ cx: p.x + ox, cz: p.z + oz, hx: len / 2, hz: .5, yaw: p.yaw + turn, y0: p.y - .5, y1: p.y + h, tag });
        }
        continue;
      }
      else p.solids.push({ cx: p.x, cz: p.z, hx: w * f[0] / 2, hz: dep * f[1] / 2, yaw: p.yaw, y0: p.y - .5, y1: p.y + h, tag });
      solids.push(...p.solids);
    }
    // the kit pivots on each piece's lowest point: settle it a few centimetres into the stone it stands on
    for (const p of props) p.y -= .05;
    // the paved way and the forecourt's apron, authored frame (irkalla-u6 create() moves them with the block)
    const way = d.road && d.palace ? ganzirLine(d) : null;
    const apron = d.palace ? { x0: d.palace.sill - 54, x1: d.palace.sill - STAIR_TOE + .4, z0: d.palace.z - 31, z1: d.palace.z + 31, y: d.palace.y } : null;
    return { far, props: props.map(({ solids: _, ...p }) => p), seats: seats.map(s => s.solids[0]), solids, way, apron };
  }

  // The paved way to Ganzir: from the exit ramp's foot along U7-road to the foot of the palace stair (authored
  // frame; [x, z, y] points). Its stations carry the way's own height (the road is graded to it).
  const RAMP_LEN = 17, STAIR_TOE = 22.15;
  function ganzirLine(d) {
    const foot = d.r + RAMP_LEN - .6, f = [d.x + Math.sin(d.exit) * foot, d.z + Math.cos(d.exit) * foot, d.y];
    return [f, ...d.road.map(([x, z, y]) => [x, z, y]).filter(([x]) => x < d.palace.sill - STAIR_TOE - 1), [d.palace.sill - STAIR_TOE - 1.5, d.palace.z, d.palace.y]];
  }
  function station(line, s) {
    for (let k = 1; k < line.length; k++) {
      const [x0, z0, y0] = line[k - 1], [x1, z1, y1] = line[k], L = Math.hypot(x1 - x0, z1 - z0);
      if (s <= L || k === line.length - 1) {
        const t = Math.max(0, Math.min(1, s / L)), tx = (x1 - x0) / L, tz = (z1 - z0) / L;
        return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, y: y0 + (y1 - y0) * t, tx, tz, nx: -tz, nz: tx };
      }
      s -= L;
    }
  }
  const lineLength = line => line.slice(1).reduce((n, p, k) => n + Math.hypot(p[0] - line[k][0], p[1] - line[k][1]), 0);
  // [station m, side (+1 left), piece, lateral m, extra turn]: sparse, alternating, low pieces near the way
  const GANZIR_WAY = [[16, 1, 'Wall_Straight', 8.6, .1], [27, -1, 'Rubble', 9.2, .7], [43, 1, 'Column_Broken', 10, .3],
    [47, -1, 'Column_Fallen', 10.5, .45], [64, -1, 'Wall_Straight', 8.6, -.12], [71, 1, 'Rubble', 9.4, 2.1],
    [88, 1, 'Wall_Curved', 9.6, 0], [94, -1, 'Column_Broken', 10, 1.2]];
  // the forecourt before the palace stair (offsets from the sill: dx toward the palace, dz across): a broken
  // colonnade framing the approach, its fallen drums and rubble, curved stones at the corners, a few ruins on
  // the palace's flanks (well clear of its walls and stair)
  const FORECOURT = [[-38, 15, 'Column_Intact', .2], [-38, -15, 'Column_Broken', 2.4], [-27, -16, 'Column_Intact', -.3],
    [-27, 16.5, 'Column_Broken', 1.1], [-21, 25, 'Column_Fallen', .9], [-24, -24, 'Rubble', 2.6],
    [-47, 34, 'Wall_Curved', Math.PI * .75], [-47, -34, 'Wall_Curved', Math.PI * .25],
    [-4, 53, 'Column_Fallen', 1.9], [10, -56, 'Rubble', 1.3], [36, 55, 'Wall_Straight', .15], [40, -56, 'Column_Broken', 2.2],
    // the outer terrace round the palace: old foundations half buried in the dust
    [22, 84, 'Wall_Straight', .05], [30, 88, 'Rubble', .8], [70, 80, 'Column_Fallen', 2.6], [96, 92, 'Wall_Straight', -.1],
    [24, -86, 'Wall_Straight', -.08], [62, -82, 'Rubble', 2.2], [88, -90, 'Column_Broken', .9]];

  // ------------------------------------------------------------------ visuals
  function create(T, ctx) {
    const I = root.SinIrkalla, assets = root.SinIrkallaAssets, D = I.PLAN.landmarks.dais;
    const url = p => root.__sinAsset ? root.__sinAsset(p) : p;
    const ground = (x, z) => Math.max(I.sampleGrid(ctx.grid, x, z), ctx.visual ? I.sampleGrid(ctx.visual(), x, z) : -Infinity);
    const group = new T.Group(); group.name = 'U6_Judgment_Dais';
    const state = { phase: 'idle', error: null, pieces: 0, instances: 0, triangles: 0, drawCalls: 0 };
    const entry = D.ramps[0];
    let active = false, loadJob = null, disposed = false, epoch = 0, time = 0, xFocus = D.x, zFocus = D.z;
    const held = [], textures = [];
    // ---- materials: until the textures arrive (or when far) the floors keep a matching plain stone tone
    const stone = (name, color, extra = {}) => new T.MeshStandardMaterial({ name, color, roughness: .94, metalness: 0, ...extra });
    const mats = {
      floor: stone('U6_Floor', 0x8a6a50, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      frieze: stone('U6_Frieze', 0x7d5d45), masonry: stone('U6_Masonry', 0x6f523e),
      walk: stone('U6_Walk', 0x7a5a44, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
      slab: stone('U6_Slab', 0x6f533f),
      court: stone('U6_Court', 0x6a4e3a, { vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      ring: stone('U6_Ring', 0x8a6548, { transparent: false, alphaTest: .5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, visible: false }),
      seal: stone('U6_Seal', 0x8a6548, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, visible: false }),
      ember: new T.MeshBasicMaterial({ name: 'U6_Embers', color: 0xff6a1e, transparent: true, opacity: .4, depthWrite: false,
        blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, toneMapped: false, fog: true })
    };
    const meshes = [];
    const add = (name, geo, mat) => { const m = new T.Mesh(geo, mat); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.noReflect = true; group.add(m); meshes.push(m); return m; };
    // ---- the dais: floor disc (the round floor fills it, its stone ring on the rim), frieze band, coursed wall
    {
      const seg = 128, R = D.r, uvR = .4925;
      const g = new T.CircleGeometry(R, seg); g.rotateX(-Math.PI / 2); g.translate(D.x, D.top, D.z);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) uv.setXY(i, .5 + (p.getX(i) - D.x) / R * uvR, .5 - (p.getZ(i) - D.z) / R * uvR);
      add('U6_DaisFloor', g, mats.floor);
      const band = (y0, y1, repeats, mat, name) => {
        const c = new T.CylinderGeometry(R, R, y1 - y0, seg, 1, true);
        // KTX2 maps are stored top row first (glTF orientation): v runs down the band
        const q = c.attributes.uv; for (let i = 0; i < q.count; i++) q.setXY(i, q.getX(i) * repeats, 1 - q.getY(i));
        c.translate(D.x, (y0 + y1) / 2, D.z); return add(name, c, mat);
      };
      const FR = .82;
      band(D.top - FR, D.top, 22, mats.frieze, 'U6_DaisFrieze');                       // 22 lotus repeats round
      const wallH = D.top - FR - (D.y - 1);
      band(D.y - 1, D.top - FR, Math.round(2 * Math.PI * R / (wallH * 376 / 567)), mats.masonry, 'U6_DaisWall');
    }
    // ---- the entry ramp (same wedge as the plan's platform) and the walkway on the court, one cracked-flagstone
    //      surface; a walkway tile is 9 m across (the ramp's width) and 13.6 m along (the swatch's proportions)
    const TILE = 9 * 567 / 376;
    const walkParts = [], sideParts = [];
    {
      const len = 2 * entry.b.hz, w = entry.b.hx;
      const quad = (pts, uvs) => { const g = new T.BufferGeometry();
        g.setAttribute('position', new T.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(k => pts[k]), 3));
        g.setAttribute('uv', new T.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(k => uvs[k]), 2));
        g.computeVertexNormals(); return g; };
      // both ramps (the plan's wedges, their collision unchanged): cracked flagstones on top, coursed slab sides
      for (const ramp of D.ramps) {
        const b = ramp.b;
        const place = g => g.applyMatrix4(new T.Matrix4().makeRotationY(b.yaw).setPosition(b.cx, 0, b.cz));
        const L = len / TILE, top = place(quad([[-w, ramp.from, -len / 2], [-w, ramp.to, len / 2], [w, ramp.to, len / 2], [w, ramp.from, -len / 2]],
          [[0, 0], [0, L], [1, L], [1, 0]]));
        walkParts.push(top);
        const S = 3.2, bot = ramp.to - 1;
        for (const sgn of [-1, 1]) {
          const x = sgn * w, pts = sgn < 0 ? [[x, bot, -len / 2], [x, bot, len / 2], [x, ramp.to, len / 2], [x, ramp.from, -len / 2]]
            : [[x, bot, len / 2], [x, bot, -len / 2], [x, ramp.from, -len / 2], [x, ramp.to, len / 2]];
          sideParts.push(place(quad(pts, pts.map(([, y, z]) => [z / S, (y - bot) / S]))));
        }
      }
      // walkway on the court: from the ramp foot outward along the entry heading, conformed to the ground
      const a = entry.a, d0 = D.r + len - .6, d1 = 61, step = 1.5, n = Math.ceil((d1 - d0) / step);
      const pos = [], uvs = [], idx = [];
      for (let i = 0; i <= n; i++) {
        const dist = d0 + (d1 - d0) * i / n;
        for (const s of [-1, 1]) {
          const x = D.x + Math.sin(a) * dist + Math.cos(a) * s * w, z = D.z + Math.cos(a) * dist - Math.sin(a) * s * w;
          pos.push(x, ground(x, z) + .03, z); uvs.push(s < 0 ? 0 : 1, (len + dist - d0) / TILE);
        }
        if (i) { const k = 2 * i; idx.push(k - 2, k, k - 1, k - 1, k, k + 1); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx); g.computeVertexNormals();
      walkParts.push(g.toNonIndexed());
      // the paved way to Ganzir: exit ramp foot → U7-road → the palace stair, conformed to the ground
      if (D.way) walkParts.push(ribbon(D.way.map(([x, z]) => I.KURNUGI.toKingdom(x, z)), 5, len));
      add('U6_Walkway', merge(walkParts), mats.walk);
      add('U6_RampSides', merge(sideParts), mats.slab);
      // the carved seal at the ramp's foot, the carved ring round the centre of the dais
      const sq = 4.2, sd = D.r + len + 2.6, sx = D.x + Math.sin(a) * sd, sz = D.z + Math.cos(a) * sd;
      const seal = new T.PlaneGeometry(sq, sq); seal.rotateX(-Math.PI / 2); seal.rotateY(a); seal.translate(sx, ground(sx, sz) + .045, sz);
      add('U6_Seal', seal, mats.seal);
      const ring = new T.PlaneGeometry(8.4, 8.4); ring.rotateX(-Math.PI / 2); ring.rotateY(a); ring.translate(D.x, D.top + .012, D.z);
      add('U6_CentreRing', ring, mats.ring);
    }
    // a strip along a polyline (kingdom x, z), half width `half`, v in tiles from `v0` metres
    function ribbon(line, half, v0) {
      const pts = [];
      for (let k = 1; k < line.length; k++) {
        const [x0, z0] = line[k - 1], [x1, z1] = line[k], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 1.5));
        for (let i = k === 1 ? 0 : 1; i <= n; i++) pts.push([x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n]);
      }
      const pos = [], uvs = [], idx = []; let run = v0;
      pts.forEach(([x, z], i) => {
        const [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(bx - ax, bz - az) || 1;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        if (i) run += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
        for (const sg of [-1, 1]) { const px = x + nx * sg * half, pz = z + nz * sg * half; pos.push(px, ground(px, pz) + .03, pz); uvs.push(sg < 0 ? 0 : 1, run / TILE); }
        if (i) { const q = 2 * i; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); }
      });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx); g.computeVertexNormals();
      // the winding faces down when the line turns the other way round: keep every face up
      const ng = g.toNonIndexed(); ng.computeVertexNormals();
      const nrm = ng.attributes.normal; let down = 0; for (let i = 0; i < nrm.count; i++) if (nrm.getY(i) < 0) down++;
      if (down > nrm.count / 2) { const p = ng.attributes.position, u = ng.attributes.uv;
        for (let i = 0; i < p.count; i += 3) for (const at of [p, u]) for (let c = 0; c < at.itemSize; c++) { const t = at.array[(i + 1) * at.itemSize + c]; at.array[(i + 1) * at.itemSize + c] = at.array[(i + 2) * at.itemSize + c]; at.array[(i + 2) * at.itemSize + c] = t; }
        ng.computeVertexNormals(); }
      g.dispose(); return ng;
    }
    function merge(list) {
      const pos = [], uv = [], nor = [];
      for (const g of list) { pos.push(...g.attributes.position.array); uv.push(...g.attributes.uv.array); nor.push(...g.attributes.normal.array); g.dispose(); }
      const out = new T.BufferGeometry();
      out.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
      out.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); out.computeBoundingSphere(); return out;
    }
    // ---- the court (the dais's plaza): worn, broken paving over the flat court floor, fading into the rock at
    //      its rim; heights untouched (the court is flat at y 52 inside its Ø100)
    {
      const R0 = 36, R1 = I.DAIS.court / 2 - 1.5, seg = 96, rings = 6, pos = [], uv = [], col = [], idx = [];
      const radii = [0, R0 * .5, R0, ...Array.from({ length: rings }, (_, i) => R0 + (R1 - R0) * (i + 1) / rings)];
      radii.forEach((r, j) => { for (let i = 0; i <= seg; i++) {
        const a = i / seg * 2 * Math.PI, x = D.x + Math.sin(a) * r, z = D.z + Math.cos(a) * r;
        // the rim is ragged: the paving gives out unevenly into the rock
        const ragged = r > R0 ? Math.max(0, 1 - (r - R0) / (R1 - R0) * (1 + .45 * Math.sin(a * 7 + 1.3) * Math.sin(a * 3 - .4))) : 1;
        pos.push(x, D.y + .025, z); uv.push((x - D.x) / 10, (z - D.z) / 10); col.push(1, 1, 1, ragged * ragged * (3 - 2 * ragged));
        if (j && i) { const k = j * (seg + 1) + i, p = k - seg - 1; idx.push(p - 1, k - 1, p, p, k - 1, k); }
      } });
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
      const m = add('U6_Court', g, mats.court); m.renderOrder = 1;
    }
    // ---- the palace forecourt: the same worn paving before the stair, giving out raggedly into the ground
    if (D.apron) {
      const A = D.apron, nx = 34, nz = 56, pos = [], uv = [], col = [], idx = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const ax = A.x0 + (A.x1 - A.x0) * i / nx, az = A.z0 + (A.z1 - A.z0) * j / nz, [x, z] = I.KURNUGI.toKingdom(ax, az);
        // full under the stair's foot and the approach, ragged toward the far edges
        const ex = Math.min(1, (A.x1 - ax) / 4 + 1e-3, (ax - A.x0) / 16), ez = Math.min((az - A.z0) / 14, (A.z1 - az) / 14);
        const n = .5 + .5 * Math.sin(ax * .31 + az * .17) * Math.sin(az * .23 - ax * .11);
        const k = Math.max(0, Math.min(1, Math.min(ex, ez) * (1.3 - .5 * n)));
        pos.push(x, ground(x, z) + .025, z); uv.push(x / 10, z / 10); col.push(1, 1, 1, k * k * (3 - 2 * k));
        if (i && j) { const q = j * (nx + 1) + i, p = q - nx - 1; idx.push(p - 1, p, q - 1, p, q, q - 1); }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
      g.setAttribute('color', new T.Float32BufferAttribute(col, 4)); g.setIndex(idx); g.computeVertexNormals();
      const nrm = g.attributes.normal; if (nrm.getY(0) < 0) { const ix = g.index.array; for (let t = 0; t < ix.length; t += 3) { const q = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = q; } g.computeVertexNormals(); }
      const m = add('U6_Forecourt', g, mats.court); m.renderOrder = 1;
    }
    // ---- ember fissures on the court: thin jagged cracks, faint additive glow (one draw, a generated mask)
    let emberTex = null;
    {
      const cracks = [[D.r + 6, 20, 11], [D.r + 9, 150, 9], [D.r + 13, 205, 12], [D.r + 7, 255, 8], [D.r + 18, 100, 10], [D.r + 22, 320, 9]];
      const parts = [];
      cracks.forEach(([dist, deg, size], k) => {
        const a = entry.a + deg * DEG, x = D.x + Math.sin(a) * dist, z = D.z + Math.cos(a) * dist;
        const g = new T.PlaneGeometry(size, size * .5); g.rotateX(-Math.PI / 2); g.rotateY(a + Math.PI / 2 + (k % 2 ? .35 : -.25));
        const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, (u.getX(i) + (k % 3)) / 3);
        g.translate(x, ground(x, z) + .05, z); parts.push(g);
      });
      const m = add('U6_EmberFissures', merge(parts), mats.ember); m.receiveShadow = false; m.renderOrder = 3;
    }
    function makeEmbers() {
      const c = root.document.createElement('canvas'); c.width = 768; c.height = 128;
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (let tile = 0; tile < 3; tile++) for (let pass = 0; pass < 3; pass++) {
        g.strokeStyle = pass === 0 ? 'rgba(255,90,20,.18)' : pass === 1 ? 'rgba(255,120,40,.5)' : 'rgba(255,200,120,.9)';
        g.lineWidth = [7, 2.4, .9][pass];
        seed = 11 + tile * 97;
        for (let line = 0; line < 3; line++) {
          let x = tile * 256 + 20 + rnd() * 30, y = 30 + rnd() * 68; g.beginPath(); g.moveTo(x, y);
          while (x < tile * 256 + 236) { x += 8 + rnd() * 14; y = Math.max(10, Math.min(118, y + (rnd() - .5) * 18)); g.lineTo(x, y); }
          g.stroke();
        }
      }
      const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
    }
    // ---- the hills round the dais and the palace: the kingdom's scanned cliffs (the U2 / U4 kit, shared
    //      geometry and materials, one instanced draw per scan and level) at the feet of the steep slopes,
    //      clear of every way, court and the palace; one box each (like U4's escarpments)
    const K = I.KURNUGI, P0 = I.AUTHORED_ANCHOR.U6, P7 = I.AUTHORED_ANCHOR.U7, G7 = I.AUTHORED_ANCHOR.G7;
    const SCANS = [['namaqualand_cliff_02', [40, 15, 25]], ['mountainside', [34, 19, 26]], ['rock_face_01', [38, 15, 25]]];
    const rocks = [], boxes = [];
    {
      const lines = ['U6-ramp', 'U7-road'].map(id => I.AUTHORED_PATHS.find(p => p.id === id).pts);
      const toLine = (x, z) => Math.min(...lines.map(pts => Math.min(...pts.slice(1).map((q, k) => {
        const [x0, z0] = pts[k], dx = q[0] - x0, dz = q[1] - z0, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
        return Math.hypot(x - x0 - dx * t, z - z0 - dz * t);
      }))));
      const clear = (ax, az) => Math.hypot(ax - P0[0], az - P0[2]) > 64 && Math.hypot(ax - G7[0], az - G7[2]) > 48 && toLine(ax, az) > 30 &&
        !(ax > 1004 && ax < 1156 && az > -288 && az < -32) && !(ax > 968 && ax < 1040 && az > -234 && az < -86);
      const h = (x, z) => I.sampleGrid(ctx.grid, x, z);
      const cand = [];
      for (let az = P0[2] - 230; az <= P7[2] + 200; az += 6) for (let ax = P0[0] - 200; ax <= P7[0] + 200; ax += 6) {
        const near = Math.min(Math.hypot(ax - P0[0], az - P0[2]), Math.hypot(ax - P7[0], az - P7[2]));
        if (near > 190 || !clear(ax, az)) continue;
        const [x, z] = K.toKingdom(ax, az), y = h(x, z), gx = (h(x + 4, z) - h(x - 4, z)) / 8, gz = (h(x, z + 4) - h(x, z - 4)) / 8, sl = Math.hypot(gx, gz);
        // the foot of a steep bank, a little above the floor it rises from
        const floor = Math.min(h(x - gx / sl * 16, z - gz / sl * 16), y);
        if (sl < .55 || y - floor < 2 || y - floor > 14) continue;
        cand.push({ x, z, y, gx, gz, sl, near, score: near + (y - floor) * 2 });
      }
      cand.sort((a, b) => a.score - b.score);
      for (const c of cand) {
        if (rocks.length >= 16 || rocks.some(r => Math.hypot(r.x - c.x, r.z - c.z) < 34)) continue;
        const [name, size] = SCANS[rocks.length % SCANS.length], [w, hh, d] = size, yaw = Math.atan2(-c.gx, -c.gz);
        const fx = Math.sin(yaw), fz = Math.cos(yaw), frontX = c.x + fx * d * .34, frontZ = c.z + fz * d * .34, side = w * .36;
        const y = Math.min(h(c.x, c.z), h(frontX, frontZ), h(frontX + fz * side, frontZ - fx * side), h(frontX - fz * side, frontZ + fx * side)) - 3;
        rocks.push({ name, x: c.x, y, z: c.z, yaw, size });
        boxes.push({ cx: c.x, cz: c.z, hx: w * .37, hz: d * .32, y0: y - .15, y1: y + hh, yaw, c: Math.cos(yaw), s: Math.sin(yaw), tag: 'u6-escarpment' });
      }
      state.rocks = rocks.length;
    }
    const PAL = I.PLAN.landmarks.palace;
    // the shared soils and rock over the land round the dais and the palace (irkalla-terrain.js)
    // the palace's surroundings, and the Kurnugi hills from the Seven Gates to Ganzir (the U4 city keeps its own)
    const AREAS = [[PAL.x, PAL.z, 340, 460], [(D.x + I.ANCHOR.G3[0]) / 2, (D.z + I.ANCHOR.G3[2]) / 2, 520, 640]];
    const rockBatches = [], scanMatrix = new T.Matrix4(), rockTint = new T.Color().setRGB(.78, .66, .55);
    function cullRocks(x, z) {
      for (const { placements, variant } of rockBatches) {
        for (const { batch } of variant) batch.count = 0;
        for (const p of placements) {
          const dd = Math.hypot(p.x - x, p.z - z), k = dd < 85 ? 0 : dd < 170 ? 1 : 2, { batch, matrix } = variant[k];
          batch.setMatrixAt(batch.count++, scanMatrix.copy(p.transform).multiply(matrix));
        }
        for (const { batch } of variant) { batch.visible = batch.count > 0; batch.instanceMatrix.needsUpdate = true; if (batch.visible) batch.computeBoundingSphere(); }
      }
    }
    let rockAt = [Infinity, Infinity];
    // ---- streamed: floor maps and the kit
    let kit = null; const batches = [];
    const placements = D.props;
    function retire() {
      epoch++;
      for (const { variant } of rockBatches.splice(0)) for (const { batch } of variant) { batch.removeFromParent(); batch.dispose(); }
      rockAt = [Infinity, Infinity];
      for (const b of batches.splice(0)) { b.removeFromParent(); b.dispose(); }
      if (kit) { kit.traverse(o => { if (o.isMesh) o.geometry.dispose(); }); for (const t of kitTextures.splice(0)) t.dispose(); kitMaterial?.dispose(); kit = null; kitMaterial = null; }
      for (const t of textures.splice(0)) t.dispose();
      for (const m of Object.values(mats)) if (m !== mats.ember) { m.map = null; m.normalMap = null; m.needsUpdate = true; }
      mats.ring.visible = mats.seal.visible = false;
      emberTex?.dispose(); emberTex = null; mats.ember.map = null; mats.ember.needsUpdate = true;
      for (const k of held.splice(0)) assets.release(k);
      state.instances = state.pieces = 0;
    }
    let kitMaterial = null; const kitTextures = [];
    async function load() {
      state.phase = 'loading'; state.error = null;
      const ticket = epoch, renderer = ctx.renderer();
      const [loader, ktx] = await Promise.all([assets.gltfLoader(T, renderer), root.SinIrkallaAtmosphere.ktx2(T, renderer)]);
      if (ticket !== epoch || disposed) return;
      const names = ['floor-circle', 'frieze', 'masonry', 'walk', 'slab', 'ring', 'medallion'];
      const maps = await Promise.all([...names.flatMap(n => [url(BASE + n + '.ktx2'), url(BASE + n + '-n.ktx2')]).map(u => ktx.loadAsync(u)),
        loader.loadAsync(url(BASE + 'judgment-kit.glb'))]);
      const gltf = maps.pop();
      if (ticket !== epoch || disposed || !active) { for (const t of maps) t.dispose(); gltf.scene.traverse(o => { if (o.isMesh) { o.geometry.dispose(); } }); disposeMaterial(gltf.scene); return; }
      textures.push(...maps);
      const set = (mat, i, wrap, aniso = 8) => {
        const [map, normal] = [maps[2 * i], maps[2 * i + 1]];
        for (const t of [map, normal]) { t.wrapS = t.wrapT = wrap ? T.RepeatWrapping : T.ClampToEdgeWrapping; t.anisotropy = aniso; t.needsUpdate = true; }
        normal.colorSpace = T.NoColorSpace;
        mat.map = map; mat.normalMap = normal; mat.normalScale.set(1, 1); mat.color.set(0xffffff); mat.needsUpdate = true; mat.visible = true;
      };
      set(mats.floor, 0, false); set(mats.frieze, 1, true); set(mats.masonry, 2, true); set(mats.walk, 3, true);
      set(mats.slab, 4, true); set(mats.ring, 5, false); set(mats.seal, 6, false);
      // the plaza shares the slab maps (its own material: vertex fade, darker tone)
      mats.court.map = mats.slab.map; mats.court.normalMap = mats.slab.normalMap; mats.court.color.set(0xffffff); mats.court.needsUpdate = true;
      // the floors sit a little under the kit's own sunlit stone: one shared tint keeps them together
      for (const m of [mats.floor, mats.frieze, mats.masonry, mats.walk, mats.slab, mats.ring, mats.seal]) m.color.setRGB(.86, .8, .76);
      mats.court.color.setRGB(.62, .55, .5);                  // the plaza a shade darker than the dais it carries
      emberTex = makeEmbers(); mats.ember.map = emberTex; mats.ember.needsUpdate = true;
      // the kit: one material, one instanced draw per piece (shared geometry, GPU instancing)
      kit = gltf.scene; kit.updateMatrixWorld(true);
      const m4 = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), pv = new T.Vector3(), sv = new T.Vector3();
      kit.traverse(o => { if (o.isMesh && !kitMaterial) kitMaterial = o.material; });
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (kitMaterial[key] && !kitTextures.includes(kitMaterial[key])) kitTextures.push(kitMaterial[key]);
      kitMaterial.name = 'U6_RuinStone';
      for (const t of kitTextures) t.anisotropy = 8;
      // three clusters (the dais, the way, the forecourt): each its own instanced draw per piece, so the camera's
      // frustum drops the clusters out of view
      const cluster = p => Math.hypot(p.x - D.x, p.z - D.z) < 70 ? '' : Math.hypot(p.x - PAL.x, p.z - PAL.z) < 120 ? '_Forecourt' : '_Way';
      for (const key of new Set(placements.map(p => p.name + '|' + cluster(p)))) {
        const [name, suffix] = key.split('|');
        const node = kit.getObjectByName(name);
        if (!node) throw Error('U6 kit piece missing: ' + name);
        const list = placements.filter(p => p.name === name && cluster(p) === suffix);
        node.traverse(o => {
          if (!o.isMesh) return;
          const local = o.matrixWorld.clone();
          o.material = kitMaterial;
          const mesh = new T.InstancedMesh(o.geometry, kitMaterial, list.length);
          mesh.name = 'U6_' + name + suffix; mesh.receiveShadow = true; mesh.userData.noReflect = true;
          list.forEach((p, i) => mesh.setMatrixAt(i, m4.compose(pv.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.yaw), sv.setScalar(p.s)).multiply(local)));
          mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false;
          group.add(mesh); batches.push(mesh);
          state.triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3 * list.length;
        });
      }
      state.pieces = new Set(placements.map(p => p.name)).size; state.instances = placements.length;
      // the scanned cliffs (shared kit, the three coarse levels as U4 draws them)
      const scanNames = [...new Set(rocks.map(r => r.name))];
      for (const n of scanNames) held.push('kit:' + n);
      const kits = await Promise.all(scanNames.map(n => assets.kit(T, renderer, n)));
      if (ticket !== epoch || disposed) return;
      for (const { name, levels, meta } of kits) {
        const [, low, coarse, horizon] = levels;
        const placements = rocks.filter(r => r.name === name).map(r => ({ x: r.x, z: r.z,
          transform: new T.Matrix4().compose(pv.set(r.x, r.y, r.z), q.setFromAxisAngle(up, r.yaw - Math.atan2(...meta.front)), sv.set(...r.size.map((v, i) => v / meta.size[i]))) }));
        const variant = [low, coarse, horizon].map(({ geometry, material, matrix }, i) => {
          const batch = new T.InstancedMesh(geometry, material, placements.length);
          batch.name = 'U6_Escarpment_' + name + '_LOD' + (i + 1); batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
          for (let j = 0; j < placements.length; j++) batch.setColorAt(j, rockTint);
          batch.receiveShadow = true; batch.userData.noReflect = true; batch.count = 0; group.add(batch);
          state.triangles += (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3 * (i === 0 ? placements.length : 0);
          return { batch, matrix };
        });
        rockBatches.push({ placements, variant });
      }
      cullRocks(xFocus, zFocus); rockAt = [xFocus, zFocus];
      state.drawCalls = batches.length + meshes.length + rockBatches.length;
      state.phase = 'ready';
    }
    function disposeMaterial(scene) {
      const seen = new Set();
      scene.traverse(o => { if (o.isMesh) for (const m of [o.material].flat()) seen.add(m); });
      for (const m of seen) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); }
    }
    ctx.root.add(group); group.updateMatrixWorld(true);
    const distance = (x, z) => Math.min(Math.hypot(x - D.x, z - D.z), Math.hypot(x - PAL.x, z - PAL.z));
    // the ground: the kingdom's shared layer set (reference counted with U2 / U3 / U4), held on a wider ring than
    // the dressing so the hills never change while they are in sight
    let soil = 0, groundJob = null, groundTicket = 0;     // 0 off, 1 loading, 2 on
    function groundResidency(d) {
      if (!ctx.material) return;
      if (d < GROUND_IN && !soil) {
        soil = 1; const t = ++groundTicket;
        groundJob = assets.terrainLayers(T, ctx.renderer()).then(layers => {
          if (t !== groundTicket || disposed) { assets.release('terrain-layers'); return; }
          soil = 2; ctx.material().userData.setU6Ground?.({ layers, areas: AREAS });
        }, e => { if (t === groundTicket) soil = 0; console.error('[U6] ground', e); }).finally(() => { if (t === groundTicket) groundJob = null; });
      } else if (d > GROUND_OUT && soil) dropGround();
    }
    function dropGround() {
      groundTicket++;
      if (soil === 2) { ctx.material().userData.setU6Ground?.(null); assets.release('terrain-layers'); }
      soil = 0;
    }
    function residency(x, z, keepPlayer = false) {
      const d = Math.min(distance(x, z), keepPlayer ? distance(xFocus, zFocus) : Infinity);
      groundResidency(d);
      if (d < LOAD_IN) {
        active = true;
        if (!loadJob && state.phase === 'idle') loadJob = load().catch(e => {
          retire(); if (!disposed) { state.phase = 'failed'; state.error = String(e); console.error('[U6]', e); }
        }).finally(() => { loadJob = null; if (state.phase === 'loading') state.phase = 'idle'; });
      } else if (d > LOAD_OUT && active) {
        active = false;
        if (!loadJob) { retire(); state.phase = 'idle'; }
      }
    }
    const eye = new T.Vector3();
    return {
      id: 'U6', state, boxes, distance,
      ready: async () => { await loadJob; await groundJob; },
      update(x, z) {
        xFocus = x; zFocus = z; residency(x, z);
        if (rockBatches.length && Math.hypot(x - rockAt[0], z - rockAt[1]) > 6) { cullRocks(x, z); rockAt = [x, z]; }
      },
      frame(dt) {
        time += dt;
        if (mats.ember.map) mats.ember.opacity = .36 + .05 * Math.sin(time * 1.7) + .04 * Math.sin(time * 4.3 + 1.1);
      },
      preview(camera) {
        ctx.root.worldToLocal(camera.getWorldPosition(eye)); residency(eye.x, eye.z, true);
        if (rockBatches.length && Math.hypot(eye.x - rockAt[0], eye.z - rockAt[1]) > 6) { cullRocks(eye.x, eye.z); rockAt = [eye.x, eye.z]; }
      },
      inspect: () => ({ ...state, ground: ['off', 'loading', 'on'][soil], props: placements.length, meshes: group.children.map(o => o.name) }),
      dispose() {
        disposed = true; active = false; retire(); dropGround(); state.phase = 'disposed';
        for (const m of meshes) m.geometry.dispose();
        for (const m of Object.values(mats)) m.dispose();
        group.removeFromParent();
      }
    };
  }
  root.SinIrkallaU6 = { layout, create, KIT, SCALE, ganzirLine, station, lineLength };
  if (typeof module === 'object') module.exports = root.SinIrkallaU6;
})(typeof window !== 'undefined' ? window : globalThis);
