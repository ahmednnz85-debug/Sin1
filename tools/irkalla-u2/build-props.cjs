#!/usr/bin/env node
/* U2 — Returnless Road: relic pack geometry (the uploaded original is only read, never changed).

   NODE_PATH=<dir with meshoptimizer + gltfpack> node tools/irkalla-u2/build-props.cjs

   assets/اثاث طريق اللاعودة.glb holds ONE mesh (78 456 vertices, 89 655 triangles) with the eight elements
   side by side. This tool:
     1. splits it into its eight connected components (vertices welded by position), names each element;
     2. moves each pivot to the centre of its footprint at its lowest point, scales it to its real size in
        metres (the pack is normalised to a 1-unit width) and keeps its authored orientation (front = +X);
     3. builds LOD1 / LOD2 with meshoptimizer (attribute-aware: UV seams and normals preserved, silhouette
        error bounded per element);
     4. writes one GLB (geometry only: one shared material slot, the textures are the KTX2 atlases loaded
        at runtime) and compresses it with gltfpack (EXT_meshopt_compression + KHR_mesh_quantization; UVs kept as float: the
        material slot carries no texture: quantised UVs would be rescaled per mesh with the inverse stored in a
        texture transform that has no texture to live on, smearing the atlas; -kv -vtf keep them exact),
        decoded by the game's own MeshoptDecoder.
   Output: assets/irkalla/u2/u2-relics.glb and u2-relics.json (sizes, triangle counts per LOD). */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { MeshoptSimplifier } = require('meshoptimizer');
const ROOT = path.join(__dirname, '..', '..');
const SRC = path.join(ROOT, 'assets', 'اثاث طريق اللاعودة.glb');
const OUT = path.join(ROOT, 'assets', 'irkalla', 'u2');
fs.mkdirSync(OUT, { recursive: true });

// ---- read the GLB
const buf = fs.readFileSync(SRC);
const jlen = buf.readUInt32LE(12), json = JSON.parse(buf.slice(20, 20 + jlen).toString()), bin = buf.slice(20 + jlen + 8);
function accessor(i) {
  const a = json.accessors[i], bv = json.bufferViews[a.bufferView], o = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const C = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  return new C(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + a.count * n * C.BYTES_PER_ELEMENT));
}
const prim = json.meshes[0].primitives[0];
const P = accessor(prim.attributes.POSITION), N = accessor(prim.attributes.NORMAL), UV = accessor(prim.attributes.TEXCOORD_0), I = accessor(prim.indices);
const VC = P.length / 3;

(async () => {
await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
// ---- connected components (welded by position)
const weld = new Int32Array(VC), keyOf = new Map();
for (let v = 0; v < VC; v++) {
  const k = Math.round(P[3 * v] * 1e5) + ',' + Math.round(P[3 * v + 1] * 1e5) + ',' + Math.round(P[3 * v + 2] * 1e5);
  if (!keyOf.has(k)) keyOf.set(k, keyOf.size);
  weld[v] = keyOf.get(k);
}
const parent = Int32Array.from({ length: keyOf.size }, (_, i) => i);
const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
for (let t = 0; t < I.length; t += 3) {
  const a = find(weld[I[t]]), b = find(weld[I[t + 1]]), c = find(weld[I[t + 2]]);
  if (a !== b) parent[b] = a;
  if (c !== a && c !== b) parent[c] = a;
}
const groups = new Map();
for (let t = 0; t < I.length; t += 3) {
  const r = find(weld[I[t]]);
  if (!groups.has(r)) groups.set(r, []);
  groups.get(r).push(I[t], I[t + 1], I[t + 2]);
}
if (groups.size !== 8) throw new Error('expected 8 elements, found ' + groups.size);

// ---- identify the elements by their place on the authoring sheet (front view: two rows of four)
const comps = [...groups.values()].map(idx => {
  const used = [...new Set(idx)];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of used) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], P[3 * v + k]); hi[k] = Math.max(hi[k], P[3 * v + k]); }
  return { idx, used, lo, hi, cy: (lo[1] + hi[1]) / 2, cz: (lo[2] + hi[2]) / 2 };
});
const top = comps.filter(c => c.cy > 0).sort((a, b) => b.cz - a.cz), bottom = comps.filter(c => c.cy <= 0).sort((a, b) => b.cz - a.cz);
// real height of each element in metres (the reference frames: a colossal half-buried head, wall reliefs,
// a tablet, a jar, a bronze disc; the outcrop and the rubble are unit-height and scaled per instance)
const SPEC = [
  ['AssyrianHead', 'رأس التمثال الآشوري', 5.6, [0.32, 0.08]], ['InscribedJar', 'الجرة المنقوشة', 1.9, [0.3, 0.08]],
  ['LamassuReliefA', 'لوح اللاماسو الأول', 4.6, [0.3, 0.08]], ['CuneiformTablet', 'اللوح المسماري', 2.8, [0.3, 0.08]],
  ['LamassuReliefB', 'لوح اللاماسو الثاني', 4.2, [0.3, 0.08]], ['JaggedOutcrop', 'النتوءات الصخرية المسننة', 1.0, [0.22, 0.05]],
  ['Rubble', 'الصخور والركام', 1.0, [0.22, 0.05]], ['BronzeDisc', 'القرص البرونزي', 2.3, [0.3, 0.08]]
];
const ordered = [...top, ...bottom];

// ---- rebuild each element: own vertex range, pivot, metres, LODs
const meshes = [];
const report = { source: { vertices: VC, triangles: I.length / 3, bytes: buf.length }, elements: [] };
ordered.forEach((c, e) => {
  const [name, ar, height, ratios] = SPEC[e];
  const map = new Map(); c.used.forEach((v, k) => map.set(v, k));
  const n = c.used.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  const s = height / (c.hi[1] - c.lo[1]);
  const px = (c.lo[0] + c.hi[0]) / 2, pz = (c.lo[2] + c.hi[2]) / 2, py = c.lo[1];
  c.used.forEach((v, k) => {
    pos[3 * k] = (P[3 * v] - px) * s; pos[3 * k + 1] = (P[3 * v + 1] - py) * s; pos[3 * k + 2] = (P[3 * v + 2] - pz) * s;
    nor.set(N.subarray(3 * v, 3 * v + 3), 3 * k); uv.set(UV.subarray(2 * v, 2 * v + 2), 2 * k);
  });
  const idx = Uint32Array.from(c.idx, v => map.get(v));
  const lods = [idx];
  for (const r of ratios) {
    const target = Math.floor(idx.length * r / 3) * 3;
    // attribute-aware: normals and UVs weigh in, so seams and the relief silhouette survive
    const attrs = new Float32Array(n * 5);
    for (let k = 0; k < n; k++) { attrs.set(nor.subarray(3 * k, 3 * k + 3), 5 * k); attrs[5 * k + 3] = uv[2 * k] * 2; attrs[5 * k + 4] = uv[2 * k + 1] * 2; }
    const err = r > 0.15 ? 0.03 : 0.12;          // relative silhouette error: LOD1 near-invisible, LOD2 for distance
    // distant rock (outcrop, rubble) seen in numbers: a sloppy LOD2 ignores UV seams, invisible at that range
    const sloppy = r < 0.15 && (name === 'JaggedOutcrop' || name === 'Rubble');
    // vertex clustering on a grid (cell = extent / 11): every vertex snaps to its cell's first vertex and
    // collapsed triangles are dropped; the rock reads the same at distance, its non-manifold edges no longer pin it
    function cluster(cells) {
      let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[3 * v + k]); hi[k] = Math.max(hi[k], pos[3 * v + k]); }
      const cell = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / cells, first = new Map(), rep = new Uint32Array(n);
      for (let v = 0; v < n; v++) {
        const key = Math.floor((pos[3 * v] - lo[0]) / cell) + ',' + Math.floor((pos[3 * v + 1] - lo[1]) / cell) + ',' + Math.floor((pos[3 * v + 2] - lo[2]) / cell);
        if (!first.has(key)) first.set(key, v);
        rep[v] = first.get(key);
      }
      const out = [], seen = new Set();
      for (let t = 0; t < idx.length; t += 3) {
        const a = rep[idx[t]], b = rep[idx[t + 1]], c = rep[idx[t + 2]];
        if (a === b || b === c || a === c) continue;
        const key = [a, b, c].sort((x, y) => x - y).join(',');
        if (seen.has(key)) continue;
        seen.add(key); out.push(a, b, c);
      }
      return Uint32Array.from(out);
    }
    const [out] = sloppy ? [cluster(11)]
      : MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attrs, 5, [0.5, 0.5, 0.5, 1, 1], null, target, err, []);
    lods.push(out);
  }
  const ext = [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (let v = 0; v < n; v++) { lo = Math.min(lo, pos[3 * v + k]); hi = Math.max(hi, pos[3 * v + k]); } return +(hi - lo).toFixed(2); });
  meshes.push({ name, pos, nor, uv, lods });
  report.elements.push({ name, ar, size: ext, scale: +s.toFixed(3), triangles: lods.map(l => l.length / 3) });
});

// ---- write the GLB (one buffer, one material slot, one node per element LOD)
const chunks = [], views = [], accessors = [], gmeshes = [], nodes = [];
let byteLength = 0;
function addView(arr, target) {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength), pad = (4 - (byteLength % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); byteLength += pad; }
  views.push({ buffer: 0, byteOffset: byteLength, byteLength: b.length, ...(target ? { target } : {}) });
  chunks.push(b); byteLength += b.length;
  return views.length - 1;
}
function addAccessor(arr, type, ctype, minmax) {
  const count = arr.length / { SCALAR: 1, VEC2: 2, VEC3: 3 }[type];
  const a = { bufferView: addView(arr, type === 'SCALAR' ? 34963 : 34962), componentType: ctype, count, type };
  if (minmax) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], arr[3 * i + k]); hi[k] = Math.max(hi[k], arr[3 * i + k]); }
    a.min = lo; a.max = hi; }
  accessors.push(a); return accessors.length - 1;
}
for (const m of meshes) {
  const ap = addAccessor(m.pos, 'VEC3', 5126, true), an = addAccessor(m.nor, 'VEC3', 5126), au = addAccessor(m.uv, 'VEC2', 5126);
  m.lods.forEach((l, k) => {
    const ai = addAccessor(l, 'SCALAR', 5125);
    gmeshes.push({ name: 'U2_' + m.name + '_LOD' + k, primitives: [{ attributes: { POSITION: ap, NORMAL: an, TEXCOORD_0: au }, indices: ai, material: 0 }] });
    nodes.push({ name: 'U2_' + m.name + '_LOD' + k, mesh: gmeshes.length - 1 });
  });
}
const gltf = { asset: { version: '2.0', generator: 'Sin tools/irkalla-u2/build-props.cjs' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes: gmeshes,
  materials: [{ name: 'U2_RelicAtlas', pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.75 } }],
  accessors, bufferViews: views, buffers: [{ byteLength }] };
const jsonBuf = Buffer.from(JSON.stringify(gltf)), jpad = Buffer.alloc((4 - jsonBuf.length % 4) % 4, 0x20);
const binBuf = Buffer.concat(chunks), bpad = Buffer.alloc((4 - binBuf.length % 4) % 4);
const head = Buffer.alloc(12); head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4);
const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonBuf.length + jpad.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(binBuf.length + bpad.length, 0); bh.writeUInt32LE(0x004E4942, 4);
const raw = Buffer.concat([head, jh, jsonBuf, jpad, bh, binBuf, bpad]); raw.writeUInt32LE(raw.length, 8);
const rawPath = path.join(OUT, 'u2-relics.raw.glb');
fs.writeFileSync(rawPath, raw);
// meshopt compression + quantization; keep every node, mesh and the material slot as written
const out = path.join(OUT, 'u2-relics.glb');
const gltfpack = require.resolve('gltfpack/cli.js');
execFileSync(process.execPath, [gltfpack, '-i', rawPath, '-o', out, '-cc', '-kn', '-km', '-kv', '-vtf'], { stdio: 'inherit' });
if (!process.env.KEEP_RAW) fs.unlinkSync(rawPath);   // KEEP_RAW=1 keeps the uncompressed pack (before / after comparisons)
report.raw = raw.length; report.packed = fs.statSync(out).size;
fs.writeFileSync(path.join(OUT, 'u2-relics.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
