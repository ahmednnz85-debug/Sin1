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
  const joins = A.PLAN.colliders.filter(c => ['ring landing', 'bridge', 'rear landing', 'quay', 'stair landing'].includes(c.tag));
  for (const c of joins) {
    for (const side of [-1, 1]) for (const edge of [-1, 1]) {
      const lat = side * (c.hx - .09), along = edge * (c.hz - .09);
      const x = c.cx + c.c * lat + c.s * along, z = c.cz - c.s * lat + c.c * along;
      const ray = new T.Raycaster(new T.Vector3(x, c.y1 + .06, z), new T.Vector3(0, -1, 0), 0, .12);
      assert.ok(ray.intersectObjects(decks).length, [c.tag, x, z].join(' '));
    }
  }
});
