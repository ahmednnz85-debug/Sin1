'use strict';

// Join a reversed copy of the scanned surface to its open rim. The copy uses
// the scan's own UVs and detail. Only the rim between the two surfaces is new.
function closeScan(doc, primitive, front) {
  const position = primitive.getAttribute('POSITION');
  const normal = primitive.getAttribute('NORMAL');
  const uv = primitive.getAttribute('TEXCOORD_0');
  const source = primitive.getIndices().getArray();
  const points = position.getArray(), normals = normal.getArray(), uvs = uv.getArray();
  const n = position.getCount();
  const canonical = new Map(), ids = new Uint32Array(n), edges = new Map();
  let nearest = Infinity, furthest = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2];
    const key = [x, y, z].map(v => Math.round(v * 10000)).join(',');
    if (!canonical.has(key)) canonical.set(key, i);
    ids[i] = canonical.get(key);
    const depth = front[0] * x + front[1] * z;
    nearest = Math.min(nearest, depth);
    furthest = Math.max(furthest, depth);
  }
  function edge(a, b) {
    const i = ids[a], j = ids[b];
    const key = i < j ? i + ':' + j : j + ':' + i;
    const previous = edges.get(key);
    if (previous) previous.count++;
    else edges.set(key, { a, b, count: 1 });
  }
  for (let i = 0; i < source.length; i += 3) {
    const [a, b, c] = source.subarray(i, i + 3);
    if (ids[a] === ids[b] || ids[b] === ids[c] || ids[c] === ids[a]) continue;
    edge(a, b); edge(b, c); edge(c, a);
  }
  const rim = [...edges.values()].filter(e => e.count === 1);
  if (!rim.length) return 0;
  const count = n * 2 + rim.length * 4;
  const outP = new Float32Array(count * 3), outN = new Float32Array(count * 3), outUV = new Float32Array(count * 2);
  const Index = count > 65535 ? Uint32Array : Uint16Array;
  const indices = new Index(source.length * 2 + rim.length * 6);
  outP.set(points); outN.set(normals); outUV.set(uvs); outUV.set(uvs, n * 2);
  indices.set(source);
  const [fx, fz] = front, span = Math.max(.01, furthest - nearest);
  for (let i = 0; i < n; i++) {
    const p = i * 3, back = (n + i) * 3, depth = points[p] * fx + points[p + 2] * fz;
    const shift = (nearest - depth) * 1.56 - span * .06;
    outP[back] = points[p] + fx * shift;
    outP[back + 1] = points[p + 1] * .92;
    outP[back + 2] = points[p + 2] + fz * shift;
    const nz = normals[p] * fx + normals[p + 2] * fz;
    const x = normals[p] - fx * nz * (1 + 1 / .56), y = normals[p + 1] / .92, z = normals[p + 2] - fz * nz * (1 + 1 / .56);
    const length = Math.hypot(x, y, z) || 1;
    outN.set([x / length, y / length, z / length], back);
  }
  for (let i = 0; i < source.length; i += 3) {
    indices.set([n + source[i], n + source[i + 2], n + source[i + 1]], source.length + i);
  }
  let v = n * 2, at = source.length * 2;
  for (const { a, b } of rim) {
    const va = a * 3, vb = b * 3, vr = (n + a) * 3;
    const ux = outP[va] - outP[vb], uy = outP[va + 1] - outP[vb + 1], uz = outP[va + 2] - outP[vb + 2];
    const dx = outP[vr] - outP[vb], dy = outP[vr + 1] - outP[vb + 1], dz = outP[vr + 2] - outP[vb + 2];
    const x = uy * dz - uz * dy, y = uz * dx - ux * dz, z = ux * dy - uy * dx;
    const length = Math.hypot(x, y, z) || 1;
    for (const i of [b, a, n + a, n + b]) {
      outP.set(outP.subarray(i * 3, i * 3 + 3), v * 3);
      outN.set([x / length, y / length, z / length], v * 3);
      const u = (i % n) * 2;
      const offset = i >= n ? .22 : 0;
      outUV.set([uvs[u] + offset, uvs[u + 1] + offset], v * 2);
      v++;
    }
    indices.set([v - 4, v - 3, v - 2, v - 4, v - 2, v - 1], at);
    at += 6;
  }
  const buffer = position.getBuffer();
  primitive.setAttribute('POSITION', doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(outP));
  primitive.setAttribute('NORMAL', doc.createAccessor().setBuffer(buffer).setType('VEC3').setArray(outN));
  primitive.setAttribute('TEXCOORD_0', doc.createAccessor().setBuffer(buffer).setType('VEC2').setArray(outUV));
  primitive.setAttribute('TANGENT', null);
  primitive.setIndices(doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(indices));
  return rim.length;
}

module.exports = { closeScan };
