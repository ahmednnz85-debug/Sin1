'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const A = require('../abzu-arrival.js');

const flights = A.PLAN.flights.filter(f => /^A1 [FR][12]$/.test(f.id));
const key = (x, y, z) => [x, y, z].map(n => Math.round(Math.fround(n) * 1000)).join('/');
let T, part, index;
before(async () => {
  T = process.env.THREE_DIR ? await import(pathToFileURL(path.join(process.env.THREE_DIR, 'build/three.module.js'))) : await import('three');
  part = A.build(T, { auditSolids: true });
  index = {};
  for (const mat of ['tread', 'riser', 'inlay']) {
    const g = part.get(mat), pos = g.getAttribute('position'), uv = g.getAttribute('clad');
    index[mat] = new Map();
    for (const i of new Set(g.index.array)) {
      if (uv.getZ(i) !== A.CLAD.BAND.palmette || uv.getY(i) < 0) continue;
      const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (!index[mat].has(k)) index[mat].set(k, []);
      index[mat].get(k).push([uv.getX(i), uv.getY(i)]);
    }
  }
});

test('every axial riser and tread shares exact endpoints and a continuous band at both nosings', () => {
  const equal = (a, b) => a.some(p => b.some(q => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6));
  assert.equal(flights.length, 4);
  for (const { id, low, high } of flights) {
    const h = high[2] - low[2], steps = Math.round(h / .2);
    const at = (j, t, side) => key(low[0] + (high[0] - low[0]) * t / steps + A.R[0] * side,
      low[2] + j * h / steps, low[1] + (high[1] - low[1]) * t / steps + A.R[1] * side);
    for (let i = 0; i < steps; i++) for (const side of [-2, 2]) {
      const hi = at(i + 1, i, side), ra = index.riser.get(hi), ta = index.tread.get(hi);
      assert.ok(ra && ta && equal(ra, ta), id + ' upper nosing ' + i + ' ' + side);
      if (i > 0) {
        const lo = at(i, i, side), rb = index.riser.get(lo), tb = index.tread.get(lo);
        assert.ok(rb && tb && equal(rb, tb), id + ' lower nosing ' + i + ' ' + side);
      }
    }
    if (/[FR]1$/.test(id)) for (const side of [-2, 2]) {
      const k = at(steps, steps, side), floor = index.inlay.get(k), stair = index.tread.get(k);
      assert.ok(floor && stair && equal(floor, stair), id + ' landing band ' + side);
    }
  }
});

test('circle/stair wings have visible flooring across both exact rim seams', () => {
  const mesh = ['paving', 'inlay', 'tread'].map(k => {
    const m = new T.Mesh(part.get(k), new T.MeshBasicMaterial({ side: T.FrontSide }));
    m.updateMatrixWorld();
    return m;
  });
  const f2 = flights.find(f => f.id === 'A1 F2'), r1 = flights.find(f => f.id === 'A1 R1');
  for (const [f, end, side] of [[f2, f2.high, -1], [r1, r1.low, 1]]) {
    const [, v] = A.UV(end[0], end[1]);
    // At the far shoulders only, this midpoint is outside the round disc and outside the straight stair.
    for (const u of [-f.width / 2 + .14, f.width / 2 - .14]) {
      const circleEdge = A.VC + side * Math.sqrt(A.CIR.top ** 2 - u ** 2);
      assert.ok(side * (v - circleEdge) > .04, 'probe is in the former gap');
      const [x, z] = A.W(u, (circleEdge + v) / 2);
      const ray = new T.Raycaster(new T.Vector3(x, end[2] + .05, z), new T.Vector3(0, -1, 0), 0, .1);
      assert.ok(ray.intersectObjects(mesh).length, f.id + ' wing at ' + u);
    }
  }
  assert.ok(part.coplanar.seamClipped > 0, 'partial overlaps are cut, not displaced');
});


test('built flights, cheeks and curved tiers remain outward-wound watertight masonry bodies', () => {
  assert.ok(part.solids.size >= A.PLAN.flights.length + 2, 'all straight and curved stairs plus cheek solids');
  for (const f of A.PLAN.flights) assert.ok(part.solids.has(f.id), f.id);
  assert.equal([...part.solids.keys()].filter(id => id.includes('curved tiers')).length, 2);
  for (const [id, tris] of part.solids) {
    const edges = new Map(), ref = new T.Vector3(...tris[0][0]);
    let volume = 0;
    const vertex = p => p.map(x => Math.round(x * 1e6)).join('/');
    for (const tri of tris) {
      const [a, b, c] = tri.map(p => new T.Vector3(...p).sub(ref));
      volume += a.dot(b.cross(c)) / 6;
      for (let i = 0; i < 3; i++) {
        const u = vertex(tri[i]), v = vertex(tri[(i + 1) % 3]), k = u < v ? u + '|' + v : v + '|' + u;
        assert.notEqual(u, v, id + ' collapsed edge');
        const counts = edges.get(k) || [0, 0];
        counts[0]++;
        counts[1] += u < v ? 1 : -1;
        edges.set(k, counts);
      }
    }
    const bad = [...edges.values()].filter(([count, orientation]) => count !== 2 || orientation !== 0);
    assert.equal(bad.length, 0, id + ' unmatched/misoriented edges');
    assert.ok(volume > 0, id + ' exterior winding and nonzero volume');
  }
});

function renderParts(keys) {
  const front = new T.MeshBasicMaterial({ side: T.FrontSide });
  return keys.map(k => {
    const mesh = new T.Mesh(part.get(k), front);
    mesh.updateMatrixWorld();
    return mesh;
  });
}

test('FrontSide rendering sees every straight riser when climbing and no wall crosses the F2 throat', () => {
  const risers = renderParts(['riser']);
  const blockers = renderParts(['wall', 'trim', 'arch', 'parapet']);
  for (const f of A.PLAN.flights) {
    const rise = f.high[2] - f.low[2], n = Math.round(rise / .2);
    const dx = f.high[0] - f.low[0], dz = f.high[1] - f.low[1];
    const d = new T.Vector3(dx, 0, dz).normalize();
    for (let i = 0; i < n; i++) {
      const x = f.low[0] + dx * i / n, z = f.low[1] + dz * i / n, y = f.low[2] + rise * (i + .5) / n;
      const origin = new T.Vector3(x, y, z).addScaledVector(d, -.045);
      const ray = new T.Raycaster(origin, d, 0, .09);
      assert.ok(ray.intersectObjects(risers).some(h => Math.abs(h.distance - .045) < 5e-4), f.id + ' riser ' + i + ' disappeared');
      if (f.id === 'A1 F2' && i < n - 1) {
        // Walk along the middle of the tread at hero-foot clearance. The old blue wall cut across the final steps.
        const o = new T.Vector3(x, y + rise * .5 / n + .07, z).addScaledVector(d, .012);
        const probe = new T.Raycaster(o, d, 0, Math.hypot(dx, dz) / n - .024);
        assert.equal(probe.intersectObjects(blockers).length, 0, f.id + ' stair ' + i + ' blocked by architectural face');
      }
    }
  }
});

test('visible stone covers the walkable shoulder joins without changing collision', () => {
  const decks = renderParts(['paving', 'inlay', 'tread', 'trim']);
  const joins = A.PLAN.colliders.filter(c => ['ring landing', 'bridge', 'rear landing', 'corner bastion', 'quay', 'stair landing'].includes(c.tag));
  for (const c of joins) {
    for (const side of [-1, 1]) for (const edge of [-1, 1]) {
      const lat = side * (c.hx - .09), along = edge * (c.hz - .09);
      const x = c.cx + c.c * lat + c.s * along, z = c.cz - c.s * lat + c.c * along;
      const ray = new T.Raycaster(new T.Vector3(x, c.y1 + .06, z), new T.Vector3(0, -1, 0), 0, .12);
      assert.ok(ray.intersectObjects(decks).length, [c.tag, x, z].join(' '));
    }
  }
});


test('straight and curved stair risers use the adjacent ashlar at true metre scale', () => {
  const g = part.get('riser'), uv = g.getAttribute('uv'), pos = g.getAttribute('position'), clad = g.getAttribute('clad');
  let flatEdges = 0, glazed = 0;
  const i = g.index.array;
  for (let j = 0; j < i.length; j += 3) {
    for (let k = 0; k < 3; k++) {
      const a = i[j + k], b = i[j + (k + 1) % 3];
      assert.equal(clad.getW(a), A.CLAD.STONE.ashlar, 'same approved ashlar as neighboring walls');
      assert.ok(Math.abs(uv.getY(a) - pos.getY(a)) < 1e-5, 'vertical metres, not a stretched 25px crop');
      if (clad.getY(a) >= 0 && clad.getZ(a) === A.CLAD.BAND.palmette) glazed++;
      const w = Math.hypot(pos.getX(a) - pos.getX(b), pos.getZ(a) - pos.getZ(b));
      if (w < 1e-4 || Math.abs(pos.getY(a) - pos.getY(b)) > 1e-5) continue;
      assert.ok(Math.abs(w - Math.abs(uv.getX(a) - uv.getX(b))) < .002, 'horizontal mapping follows metres');
      flatEdges++;
    }
  }
  assert.ok(flatEdges > 300 && glazed > 30, 'straight and curved risers covered; blue/gold runner retained');
});

test('every stone route across the whole M1 structure has a FrontSide floor over its support', () => {
  // Bin the actual upward-facing triangles by XZ cell so this dense sweep
  // checks every authored deck and ramp cheaply without constructing a GPU scene.
  const bins = new Map(), key = (x, z) => Math.floor(x) + ':' + Math.floor(z);
  for (const [mat, g] of part) {
    if (['cliff', 'cliffTop', 'relief'].includes(mat)) continue;
    const pos = g.getAttribute('position'), idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]].map(k => [pos.getX(k), pos.getY(k), pos.getZ(k)]);
      const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2];
      const ny = uz * vx - ux * vz;
      if (ny < 1e-6) continue;
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++)
        for (let z = Math.floor(Math.min(a[2], b[2], c[2])); z <= Math.max(a[2], b[2], c[2]); z++) {
          const k = key(x, z);
          if (!bins.has(k)) bins.set(k, []);
          bins.get(k).push({ a, ux, uz, vx, vz, by: b[1] - a[1], cy: c[1] - a[1], ny });
        }
    }
  }
  let probed = 0;
  const check = (x, z, h, c) => {
    probed++;
    // Flights use a smooth collision ramp; the drawing resolves that slope into discrete steps.
    const e = c.ramp ? .36 : .04;
    for (const t of bins.get(key(x, z)) || []) {
      const dx = x - t.a[0], dz = z - t.a[2];
      const s = (dz * t.vx - dx * t.vz) / t.ny, r = (t.uz * dx - t.ux * dz) / t.ny;
      if (s < -1e-5 || r < -1e-5 || s + r > 1 + 1e-5) continue;
      if (Math.abs(t.a[1] + t.by * s + t.cy * r - h) < e) return;
    }
    assert.fail(c.tag + ' missing floor at ' + JSON.stringify([...A.UV(x, z), h]));
  };
  // Only structure caps embodied by this module: decor, terrain, gate pedestal,
  // piers and parapets aren't walking surfaces (the pedestal is rendered by abzu-world).
  const decks = new Set(['gate plaza', 'causeway', 'stairs', 'ring landing', 'ring terrace', 'circle', 'promenade',
    'promenade end', 'tier', 'side walkway', 'bridge', 'rear landing', 'harbour terrace', 'corner bastion', 'quay',
    'stair head', 'stair landing', 'stair cheek', 'tier cheek']);
  const margin = .055, spacing = .14;
  for (const c of A.PLAN.colliders) {
    if (!decks.has(c.tag)) continue;
    if (c.arc) {
      for (let r = c.r0 + margin; r <= c.r1 - margin; r += spacing)
        for (let a = c.p0 + margin / r; a <= c.p1 - margin / r; a += spacing / r)
          check(c.cx + r * (Math.cos(a) * c.bx + Math.sin(a) * c.dx),
            c.cz + r * (Math.cos(a) * c.bz + Math.sin(a) * c.dz), c.y1, c);
    } else if (c.disc) {
      for (let x = -c.r + margin; x < c.r - margin; x += spacing)
        for (let z = -c.r + margin; z < c.r - margin; z += spacing)
          if (Math.hypot(x, z) < c.r - margin) check(c.cx + x, c.cz + z, c.y1, c);
    } else {
      for (let u = -c.hx + margin; u <= c.hx - margin; u += spacing)
        for (let v = -c.hz + margin; v <= c.hz - margin; v += spacing) {
          const h = c.ramp ? c.ramp[0] + (c.ramp[1] - c.ramp[0]) * (v + c.hz) / (2 * c.hz) : c.y1;
          check(c.cx + c.c * u + c.s * v, c.cz - c.s * u + c.c * v, h, c);
        }
    }
  }
  assert.ok(probed > 450000, 'sampled the entire M1 built circuit (' + probed + ' probes)');
});

test('both sea-side mouths match their recessed stone vaults and are unobstructed through the shelf', () => {
  const double = new T.MeshBasicMaterial({ side: T.DoubleSide });
  const structure = ['wall', 'trim', 'arch', 'paving', 'tread', 'riser', 'parapet'].map(k => new T.Mesh(part.get(k), double));
  const mouthZ = A.HB.shelf + .35, depth = mouthZ + .02 - A.HB.v1;
  const dir = new T.Vector3(-A.D[0], 0, -A.D[1]);
  for (const sg of [-1, 1]) for (let l = -3.25; l <= 3.25; l += .35) {
    const crown = 1.6 + Math.sqrt((A.HB.culvertW / 2) ** 2 - l ** 2), u = sg * A.HB.culvert + l;
    const [x, z] = A.W(u, mouthZ);
    for (let y = .37; y < crown - .13; y += .57) {
      const through = new T.Raycaster(new T.Vector3(x, y, z), dir, 0, depth);
      assert.equal(through.intersectObjects(structure).length, 0, 'vault obstructed at u=' + u + ', y=' + y);
    }
    const over = new T.Raycaster(new T.Vector3(x, crown + .24, z), dir, 0, .73);
    assert.ok(over.intersectObjects(structure).length, 'missing voussoir along stone face at u=' + u);
  }
  const arch = part.get('arch'), pos = arch.getAttribute('position'), clad = arch.getAttribute('clad');
  let stoneCollar = 0;
  for (const i of new Set(arch.index.array)) {
    const [u, v] = A.UV(pos.getX(i), pos.getZ(i));
    if (Math.abs(v - A.HB.shelf - .12) < .001 && Math.abs(Math.abs(u) - A.HB.culvert) < 4) {
      assert.equal(clad.getW(i), A.CLAD.STONE.masonry);
      assert.ok(clad.getY(i) < 0, 'no blue/gold overlay on a plain stone mouth');
      stoneCollar++;
    }
  }
  assert.ok(stoneCollar >= 40, 'matched stone collar faces are built on both mouths');
});
