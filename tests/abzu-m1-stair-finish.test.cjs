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
  part = A.build(T);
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
