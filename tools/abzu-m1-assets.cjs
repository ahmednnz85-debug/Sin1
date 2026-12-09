/* Abzu M1 (the arrival dock) dressing pack, from the uploaded sources (left untouched).

     NODE_PATH=/path/to/node_modules node tools/abzu-m1-assets.cjs [--only props,flowers,pot,ancient,trees,pachira] [--report]

   Needs @gltf-transform/core|extensions|functions, meshoptimizer, draco3dgltf and sharp (as tools/u7-transit-assets.cjs); mikktspace for flowers.
   Every source is baked to world space (node transforms, quantization undone), split into pieces, welded, simplified
   to a triangle budget and written as one Meshopt-compressed GLB per family in assets/abzu/m1/, each piece a named node
   with its origin at the middle of its foot and its size in metres, and its far level beside it (`<name>_LOD1`, a
   fifth to a seventh of the triangles; abzu-m1-dressing.js switches by distance). Textures are re-encoded at the phone's cap (1024)
   or below. KTX2 is not used here (no encoder in this environment): JPEG colour / ORM / normal, palette PNG for cut-out
   foliage. The pieces:
     m1-props.glb          the furniture kit (اثاث مرسى الوصول z.glb): Lamassu relief, kiosk, pergola, brazier, banner,
                           four pots, crates, cargo (sacks, rope, jars). The kit's ship is left out (the boat system has its own).
     m1-flowers.glb        flowers_under4mb.glb: three pink flower clumps
     m1-pot.glb            سندانه بنفسجية.glb: the violet flower pot
     m1-ancient-trees.glb  شجرة_معمرة_معدلة_v2.glb: the two ancient trees (bark + masked foliage)
     m1-trees.glb          شجرة محملة.zip: the medium trees (bark + foliage, blended foliage made masked)
     m1-pachira.glb        pachira_aquatica_01_1k.gltf.zip: the four pachira pieces */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { NodeIO, Document } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } = require('@gltf-transform/extensions');
const { reorder, prune, unweld, weld: reweld, tangents } = require('@gltf-transform/functions');
const draco = require('draco3dgltf');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..'), OUT = path.join(ROOT, 'assets/abzu/m1');
const args = process.argv.slice(2), only = (() => { const i = args.indexOf('--only'); return i >= 0 ? new Set(args[i + 1].split(',')) : null; })();
const REPORT = args.includes('--report');
// a source by the visible part of its name (several uploads carry bidi marks round the name)
function source(dir, test) {
  const hit = fs.readdirSync(path.join(ROOT, dir)).find(n => test(n.replace(/[‎‏⁦-⁩]/g, '')));
  if (!hit) throw Error('source missing in ' + dir);
  return path.join(ROOT, dir, hit);
}
const SRC = {
  props: () => source('assets', n => n === 'اثاث مرسى الوصول z.glb'),
  flowers: () => source('assets', n => n === 'flowers_under4mb.glb'),
  pot: () => source('assets', n => n === 'سندانه بنفسجية.glb'),
  ancient: () => source('assets', n => n === 'شجرة_معمرة_معدلة_v2.glb'),
  trees: () => source('assets', n => n === 'شجرة محملة.zip'),
  pachira: () => source('assets', n => n === 'pachira_aquatica_01_1k.gltf.zip')
};

// ---------------------------------------------------------------- a .zip's first .glb (stored or deflated)
function unzipGlb(file) {
  const b = fs.readFileSync(file);
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw Error('not a zip: ' + file);
  let p = b.readUInt32LE(e + 16);
  for (let k = b.readUInt16LE(e + 10); k > 0; k--) {
    const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nlen = b.readUInt16LE(p + 28), xlen = b.readUInt16LE(p + 30), clen = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    const name = b.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (!/\.glb$/i.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    const data = b.slice(off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28)).slice(0, csize);
    return method === 0 ? data : zlib.inflateRawSync(data);
  }
  throw Error('no .glb in ' + file);
}

// ---------------------------------------------------------------- geometry: world-space triangle soups
// soup: { mat (source Material), P: Float32Array xyz, N, U (uv) } — three vertices per triangle, unindexed
function soups(doc) {
  const out = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const M = node.getWorldMatrix(), lin = [M[0], M[1], M[2], M[4], M[5], M[6], M[8], M[9], M[10]];
    for (const prim of mesh.listPrimitives()) {
      const pa = prim.getAttribute('POSITION'), na = prim.getAttribute('NORMAL'), ta = prim.getAttribute('TEXCOORD_0'), ia = prim.getIndices();
      const n = ia ? ia.getCount() : pa.getCount(), P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), v = [0, 0, 0], w = [0, 0, 0], t = [0, 0];
      for (let k = 0; k < n; k++) {
        const i = ia ? ia.getScalar(k) : k;
        pa.getElement(i, v);
        P[k * 3] = M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12]; P[k * 3 + 1] = M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13]; P[k * 3 + 2] = M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14];
        if (na) { na.getElement(i, w); const x = lin[0] * w[0] + lin[3] * w[1] + lin[6] * w[2], y = lin[1] * w[0] + lin[4] * w[1] + lin[7] * w[2], z = lin[2] * w[0] + lin[5] * w[1] + lin[8] * w[2], l = Math.hypot(x, y, z) || 1; N[k * 3] = x / l; N[k * 3 + 1] = y / l; N[k * 3 + 2] = z / l; }
        if (ta) { ta.getElement(i, t); U[k * 2] = t[0]; U[k * 2 + 1] = t[1]; }
      }
      if (!na) flatNormals(P, N);
      out.push({ node: node.getName(), mat: prim.getMaterial(), P, N, U });
    }
  }
  return out;
}
function flatNormals(P, N) {
  for (let k = 0; k < P.length; k += 9) {
    const ux = P[k + 3] - P[k], uy = P[k + 4] - P[k + 1], uz = P[k + 5] - P[k + 2], vx = P[k + 6] - P[k], vy = P[k + 7] - P[k + 1], vz = P[k + 8] - P[k + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    for (let j = 0; j < 3; j++) { N[k + j * 3] = x; N[k + j * 3 + 1] = y; N[k + j * 3 + 2] = z; }
  }
}
// the triangles of a soup kept by keep(tri centroid x, y, z, tri index)
function filter(s, keep) {
  const P = [], N = [], U = [];
  for (let t = 0; t < s.P.length / 9; t++) {
    const k = t * 9, cx = (s.P[k] + s.P[k + 3] + s.P[k + 6]) / 3, cy = (s.P[k + 1] + s.P[k + 4] + s.P[k + 7]) / 3, cz = (s.P[k + 2] + s.P[k + 5] + s.P[k + 8]) / 3;
    if (!keep(cx, cy, cz, t)) continue;
    for (let j = 0; j < 9; j++) { P.push(s.P[k + j]); N.push(s.N[k + j]); }
    for (let j = 0; j < 6; j++) U.push(s.U[t * 6 + j]);
  }
  return { node: s.node, mat: s.mat, P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U) };
}
const tris = s => s.P.length / 9;
function bounds(list) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const s of list) for (let i = 0; i < s.P.length; i += 3) for (let a = 0; a < 3; a++) { b[a] = Math.min(b[a], s.P[i + a]); b[a + 3] = Math.max(b[a + 3], s.P[i + a]); }
  return b;
}
// Connected by position, optionally grouped where bounding boxes touch.
function components(s, mergeOverlappingBounds = true) {
  const n = s.P.length / 3, key = new Map(), rep = new Int32Array(n), b = bounds([s]);
  const q = 1e-4 * Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2]);
  for (let i = 0; i < n; i++) { const k = Math.round(s.P[i * 3] / q) + ',' + Math.round(s.P[i * 3 + 1] / q) + ',' + Math.round(s.P[i * 3 + 2] / q); let r = key.get(k); if (r === undefined) key.set(k, r = i); rep[i] = r; }
  const par = Int32Array.from({ length: n }, (_, i) => i), find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < n / 3; t++) { const a = find(rep[t * 3]), b2 = find(rep[t * 3 + 1]), c = find(rep[t * 3 + 2]); par[a] = c; par[find(b2)] = find(c); }
  const comps = new Map();
  for (let t = 0; t < n / 3; t++) { const r = find(rep[t * 3]); let c = comps.get(r); if (!c) comps.set(r, c = { t: [], bb: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }); c.t.push(t); for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) { const v = s.P[(t * 3 + j) * 3 + a]; c.bb[a] = Math.min(c.bb[a], v); c.bb[a + 3] = Math.max(c.bb[a + 3], v); } }
  const L = [...comps.values()];
  if (!mergeOverlappingBounds) return L;
  const g = L.map((_, i) => i), gf = x => { while (g[x] !== x) x = g[x] = g[g[x]]; return x; };
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const A = L[i].bb, B = L[j].bb; if (A[0] <= B[3] && B[0] <= A[3] && A[1] <= B[4] && B[1] <= A[4] && A[2] <= B[5] && B[2] <= A[5]) g[gf(i)] = gf(j); }
  const groups = new Map();
  L.forEach((c, i) => { const r = gf(i); let G = groups.get(r); if (!G) groups.set(r, G = { t: [], bb: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }); for (const t of c.t) G.t.push(t); for (let a = 0; a < 3; a++) { G.bb[a] = Math.min(G.bb[a], c.bb[a]); G.bb[a + 3] = Math.max(G.bb[a + 3], c.bb[a + 3]); } });
  return [...groups.values()];
}

// ---------------------------------------------------------------- weld, simplify, compact
let MS = null;
// smooth: one vertex per position + uv whatever the normals (averaged): scans whose normals differ per face weld whole
function weld(s, smooth = false) {
  const n = s.P.length / 3, map = new Map(), P = [], N = [], U = [], idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const k = [s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2], s.U[i * 2], s.U[i * 2 + 1]].map(v => Math.round(v * 1e5)).join(',') + (smooth ? '' : ',' + [0, 1, 2].map(a => Math.round(s.N[i * 3 + a] * 20)).join(','));
    let r = map.get(k);
    if (r === undefined) { r = P.length / 3; map.set(k, r); P.push(s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2]); N.push(0, 0, 0); U.push(s.U[i * 2], s.U[i * 2 + 1]); }
    N[r * 3] += s.N[i * 3]; N[r * 3 + 1] += s.N[i * 3 + 1]; N[r * 3 + 2] += s.N[i * 3 + 2];
    idx[i] = r;
  }
  for (let r = 0; r < N.length; r += 3) { const l = Math.hypot(N[r], N[r + 1], N[r + 2]) || 1; N[r] /= l; N[r + 1] /= l; N[r + 2] /= l; }
  return { mat: s.mat, P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I: idx };
}
// flags: 'Permissive' lets collapses cross the UV seams (leaf clusters: many small islands of one leaf texture, where
// a smeared seam does not show), 'ProtectSeams' the same with the seams kept; 'Prune' drops what would collapse to nothing
function simplify(m, target, error = .02, flags = []) {
  if (m.I.length / 3 <= target) return m;
  let I;
  if (flags.includes('ProtectSeams')) {
    // the vertices on UV seams (a position shared by several welded vertices) are protected: collapses may cross
    // the seams elsewhere but never move them, so the texture stays put; the uv weighs in the error
    flags = flags.filter(f => f !== 'ProtectSeams').concat('Permissive');
    const at = new Map(), n = m.P.length / 3, lock = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const k = Math.round(m.P[i * 3] * 1e5) + ',' + Math.round(m.P[i * 3 + 1] * 1e5) + ',' + Math.round(m.P[i * 3 + 2] * 1e5); const j = at.get(k); if (j === undefined) at.set(k, i); else lock[i] = lock[j] = 2; }
    [I] = MS.simplifyWithAttributes(m.I, m.P, 3, m.U, 2, [.5, .5], lock, target * 3, error, flags);
  } else [I] = MS.simplify(m.I, m.P, 3, target * 3, error, flags);
  return compact(Object.assign({}, m, { I }));
}
// the far level of a textured piece: the seams kept (simplify); where that stalls well above the budget, the seams
// are let go with their uv weighed in (the texture slides a little, unseen at that distance)
function lod1(m, target, error) {
  const a = simplify(m, target, error);
  if (a.I.length / 3 <= target * 1.6) return a;
  const [I] = MS.simplifyWithAttributes(m.I, m.P, 3, m.U, 2, [1, 1], null, target * 3, error, ['Permissive', 'Prune']);
  return compact(Object.assign({}, m, { I }));
}
function compact(m) {
  const remap = new Int32Array(m.P.length / 3).fill(-1), P = [], N = [], U = [], I = new Uint32Array(m.I.length);
  for (let k = 0; k < m.I.length; k++) { const v = m.I[k]; if (remap[v] < 0) { remap[v] = P.length / 3; P.push(m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2]); N.push(m.N[v * 3], m.N[v * 3 + 1], m.N[v * 3 + 2]); U.push(m.U[v * 2], m.U[v * 2 + 1]); } I[k] = remap[v]; }
  return Object.assign({}, m, { P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I });
}
// a piece's origin: the middle of its foot; scale to metres
function place(list, scale = 1, foot = null) {
  const b = bounds(list), cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, y0 = foot ?? b[1];
  for (const s of list) for (let i = 0; i < s.P.length; i += 3) { s.P[i] = (s.P[i] - cx) * scale; s.P[i + 1] = (s.P[i + 1] - y0) * scale; s.P[i + 2] = (s.P[i + 2] - cz) * scale; }
  return list;
}

// ---------------------------------------------------------------- textures and the output document
async function image(tex, size, kind) {
  if (!tex) return null;
  const img = sharp(Buffer.from(tex.getImage())).resize(size, size, { fit: 'fill', kernel: 'lanczos3' });
  if (kind === 'cutout') return { data: await img.ensureAlpha().png({ palette: true, quality: 92, effort: 9, dither: .6 }).toBuffer(), mime: 'image/png' };
  return { data: await img.removeAlpha().jpeg({ quality: kind === 'normal' ? 92 : 86, chromaSubsampling: kind === 'normal' ? '4:4:4' : '4:2:0', mozjpeg: true }).toBuffer(), mime: 'image/jpeg' };
}
async function material(doc, src, name, opt) {
  const m = doc.createMaterial(name).setDoubleSided(!!opt.doubleSided).setMetallicFactor(opt.metal ?? 0).setRoughnessFactor(opt.rough ?? 1);
  const tex = async (t, size, kind, label) => { const im = await image(t, size, kind); if (!im) return null; return doc.createTexture(name + '_' + label).setImage(im.data).setMimeType(im.mime).setURI(''); };
  const base = await tex(src.getBaseColorTexture(), opt.size, opt.cutout ? 'cutout' : 'color', 'color');
  if (base) m.setBaseColorTexture(base);
  m.setBaseColorFactor(opt.baseFactor || [1, 1, 1, 1]);
  if (opt.normal !== false) { const n = await tex(src.getNormalTexture(), opt.nsize || opt.size, 'normal', 'normal'); if (n) m.setNormalTexture(n).setNormalScale(src.getNormalScale ? src.getNormalScale() : 1); }
  if (opt.orm !== false) { const o = await tex(src.getMetallicRoughnessTexture(), opt.nsize || opt.size, 'orm', 'orm'); if (o) { m.setMetallicRoughnessTexture(o); if (src.getOcclusionTexture() === src.getMetallicRoughnessTexture()) m.setOcclusionTexture(o); } }
  if (opt.cutout) m.setAlphaMode('MASK').setAlphaCutoff(opt.cutoff ?? .45);
  return m;
}
function addMesh(doc, buffer, name, parts) {       // parts: [{ m (welded), material }]
  const mesh = doc.createMesh(name);
  for (const { m, material: mat } of parts) {
    if (!m.I.length) continue;
    const big = m.P.length / 3 > 65535;
    const prim = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(m.P).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(m.N).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(m.U).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(big ? m.I : Uint16Array.from(m.I)).setBuffer(buffer));
    mesh.addPrimitive(prim);
  }
  return doc.createNode(name).setMesh(mesh);
}
async function write(io, doc, file, encoder) {
  await doc.transform(prune(), reorder({ encoder, target: 'size' }));
  // The Meshopt filter serializes normals/tangents as normalized integers.
  // Core glTF requires the quantization extension to declare their encoding.
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });
  const out = path.join(OUT, file);
  await io.write(out, doc);
  const meshes = doc.getRoot().listNodes().filter(n => n.getMesh()).map(n => n.getName() + ' ' + n.getMesh().listPrimitives().reduce((k, p) => k + p.getIndices().getCount() / 3, 0));
  console.log(file, (fs.statSync(out).size / 1048576).toFixed(2) + ' MB', '|', meshes.join(', '));
}
function newDoc() { const doc = new Document(); doc.createScene('M1'); return [doc, doc.createBuffer()]; }

// ---------------------------------------------------------------- the families
// the kit's pieces: their boxes in the kit's own units (x, y up, z), the scale to metres, the triangle budget, the
// budget of the far level (`<name>_LOD1`, past ≈ 25 m)
const KIT = [
  { name: 'M1_Lamassu', box: [-.474, .132, -.305, -.006, .443, -.105], scale: 13.5, tris: 16000, lod: 3000 },
  { name: 'M1_Kiosk', box: [-.494, -.443, -.152, -.103, -.166, .194], scale: 11.5, tris: 11000, lod: 2200 },
  { name: 'M1_Pergola', box: [-.056, -.441, .016, .334, -.169, .305], scale: 12.5, tris: 13000, lod: 2600 },
  { name: 'M1_Brazier', box: [-.012, -.11, -.211, .245, .141, .042], scale: 6.8, tris: 5000, lod: 700 },
  { name: 'M1_Banner', box: [.257, -.121, .058, .377, .208, .142], scale: 9.7, tris: 2600, lod: 500 },
  { name: 'M1_PotTall', box: [.02, .253, -.197, .162, .383, -.12], scale: 7, tris: 2200, lod: 400 },
  { name: 'M1_PotLow', box: [.08, .252, -.103, .15, .286, -.033], scale: 7, tris: 700, lod: 200 },
  { name: 'M1_PotSmall', box: [.148, .256, -.07, .208, .304, -.01], scale: 7, tris: 900, lod: 220 },
  { name: 'M1_PotWide', box: [.15, .253, -.162, .218, .327, -.101], scale: 7, tris: 1000, lod: 250 },
  { name: 'M1_Crates', box: [.235, .254, -.094, .344, .346, .015], scale: 8, tris: 2000, lod: 320 },
  { name: 'M1_Cargo', box: [.334, .254, -.122, .5, .373, .083], scale: 8, tris: 4200, lod: 700 }];
// The boxes are labels for matching an untouched connected component, never
// a triangle clip. Two urn scans and the cargo/crate overlap in box space;
// clipping by face centroid passed some of their sides to the neighboring pack.
function matchKitParts(s) {
  const parts = components(s, false), available = new Set(parts);
  return KIT.map(spec => {
    const error = part => Math.max(...part.bb.map((v, i) => Math.abs(v - spec.box[i])));
    const matches = [...available].filter(part => error(part) < .003);
    if (matches.length !== 1) throw Error(spec.name + ': expected one complete source component, found ' + matches.length);
    const [part] = matches;
    available.delete(part);
    return [spec, new Set(part.t)];
  });
}

const FAMILIES = {
  async props(io, encoder) {
    const src = await io.read(SRC.props()), [s] = soups(src), [doc, buf] = newDoc();
    const mat = await material(doc, s.mat, 'M1_Kit', { size: 1024, nsize: 1024, rough: 1, metal: 1 });
    for (const [p, faces] of matchKitParts(s)) {
      const piece = filter(s, (_x, _y, _z, t) => faces.has(t));
      place([piece], p.scale);
      const m = simplify(weld(piece), p.tris, .012), far = lod1(m, p.lod, .04);
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, p.name, [{ m, material: mat }]));
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, p.name + '_LOD1', [{ m: far, material: mat }]));
      if (REPORT) console.log(' ', p.name, tris(piece), '→', m.I.length / 3, '/', far.I.length / 3, 'size m', bounds([piece]).map(v => +v.toFixed(2)).join(' '));
    }
    await write(io, doc, 'm1-props.glb', encoder);
  },
  async flowers(io, encoder) {
    const src = await io.read(SRC.flowers()), [s] = soups(src), [doc, buf] = newDoc();
    const mat = await material(doc, s.mat, 'M1_Flowers', { size: 1024, nsize: 512, rough: 1, doubleSided: true });
    const groups = components(s).sort((a, b) => a.bb[2] - b.bb[2]);
    const names = ['M1_FlowerBed', 'M1_FlowerTall', 'M1_FlowerMid'];
    groups.forEach((g, k) => {
      const set = new Set(g.t), piece = filter(s, (x, y, z, t) => set.has(t));
      place([piece]);
      const m = simplify(weld(piece), 3200, .03), far = simplify(m, 640, .08, ['Permissive', 'Prune']);
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, names[k] || 'M1_Flower' + k, [{ m, material: mat }]));
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, (names[k] || 'M1_Flower' + k) + '_LOD1', [{ m: far, material: mat }]));
      if (REPORT) console.log(' ', names[k], tris(piece), '→', m.I.length / 3, 'size m', bounds([piece]).map(v => +v.toFixed(2)).join(' '));
    });
    // Bake the original normal map's reference frame after simplification.
    // Reweld only vertices that share all attributes, including tangent handedness.
    await doc.transform(unweld(), tangents({ generateTangents: require('mikktspace').generateTangents }), reweld());
    await write(io, doc, 'm1-flowers.glb', encoder);
  },
  async pot(io, encoder) {
    const src = await io.read(SRC.pot()), list = soups(src), [doc, buf] = newDoc();
    // the scan's colour is baked (unlit in the source): lit here, rough, no maps besides the colour
    const mat = await material(doc, list[0].mat, 'M1_VioletPot', { size: 512, rough: .86, normal: false, orm: false });
    const all = { mat: list[0].mat, P: Float32Array.from(list.flatMap(s => [...s.P])), N: Float32Array.from(list.flatMap(s => [...s.N])), U: Float32Array.from(list.flatMap(s => [...s.U])) };
    const b = bounds([all]), h = b[4] - b[1];
    place([all], .78 / h);                                  // 78 cm high, its flowers included
    // its scan's UV atlas is cut at nearly every edge: the simplifier stops near 28k triangles without moving a seam
    // (a permissive pass smears the colours); kept at that, the pot is an accent used sparingly and culled by distance
    // the far level (past ≈ 18 m) may smear: a permissive pass, too small on screen there to show it
    const m = simplify(weld(all, true), 5000, .05), far = simplify(m, 3000, .06, ['Permissive', 'Prune']);
    doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_VioletPot', [{ m, material: mat }]));
    doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_VioletPot_LOD1', [{ m: far, material: mat }]));
    if (REPORT) console.log('  M1_VioletPot', tris(all), '→', m.I.length / 3, '/', far.I.length / 3, 'source height', h.toFixed(3));
    await write(io, doc, 'm1-pot.glb', encoder);
  },
  async ancient(io, encoder) {
    const src = await io.read(SRC.ancient()), list = soups(src), [doc, buf] = newDoc();
    const barkSrc = list.find(s => s.mat.getAlphaMode() !== 'MASK').mat, leafSrc = list.find(s => s.mat.getAlphaMode() === 'MASK').mat;
    const bark = await material(doc, barkSrc, 'M1_AncientBark', { size: 1024, nsize: 512, rough: 1 });
    const leaf = await material(doc, leafSrc, 'M1_AncientLeaf', { size: 1024, cutout: true, cutoff: leafSrc.getAlphaCutoff(), rough: .72, doubleSided: true, normal: false, orm: false });
    // their heights in metres (the source is at about 1 / 5.4 scale)
    for (const [k, [nodeName, height]] of [['ancient_tree_1', 11], ['ancient_tree_2', 9.5]].entries()) {
      const mine = list.filter(s => s.node === nodeName), b = mine.filter(s => s.mat === barkSrc), f = mine.filter(s => s.mat === leafSrc), bb = bounds(mine);
      place(mine, height / (bb[4] - bb[1]));
      const bm = simplify(weld(b[0]), k ? 9000 : 12000, .01), fm = weld(f[0]);
      const bf = lod1(bm, 2400, .04), ff = simplify(fm, 5000, .06, ['Permissive', 'Prune']);
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_AncientTree' + (k + 1), [{ m: bm, material: bark }, { m: fm, material: leaf }]));
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_AncientTree' + (k + 1) + '_LOD1', [{ m: bf, material: bark }, { m: ff, material: leaf }]));
      if (REPORT) console.log('  M1_AncientTree' + (k + 1), 'bark', tris(b[0]), '→', bm.I.length / 3, 'leaf', tris(f[0]), '→', fm.I.length / 3, 'size m', bounds(mine).map(v => +v.toFixed(2)).join(' '));
    }
    await write(io, doc, 'm1-ancient-trees.glb', encoder);
  },
  async trees(io, encoder) {
    const src = await io.readBinary(new Uint8Array(unzipGlb(SRC.trees()))), list = soups(src), [doc, buf] = newDoc();
    const barkSrc = list.find(s => s.mat.getAlphaMode() !== 'BLEND').mat, leafSrc = list.find(s => s.mat.getAlphaMode() === 'BLEND').mat;
    const bark = await material(doc, barkSrc, 'M1_TreeBark', { size: 512, nsize: 512, rough: 1 });
    const leaf = await material(doc, leafSrc, 'M1_TreeLeaf', { size: 1024, cutout: true, cutoff: .42, rough: .8, doubleSided: true, normal: false, orm: false });
    // the trees: the soups grouped by where they stand (x, z of their boxes' centres)
    const trees = [];
    for (const s of list) {
      const b = bounds([s]), c = [(b[0] + b[3]) / 2, (b[2] + b[5]) / 2];
      let t = trees.find(q => Math.hypot(q.c[0] - c[0], q.c[1] - c[1]) < Math.max(1, (b[3] - b[0]) * .6));
      if (!t) trees.push(t = { c, list: [] });
      t.list.push(s);
    }
    trees.sort((a, b) => a.c[0] - b.c[0]);
    trees.forEach((t, k) => {
      const b = t.list.filter(s => s.mat === barkSrc), f = t.list.filter(s => s.mat === leafSrc);
      const join = L => ({ mat: L[0].mat, P: Float32Array.from(L.flatMap(s => [...s.P])), N: Float32Array.from(L.flatMap(s => [...s.N])), U: Float32Array.from(L.flatMap(s => [...s.U])) });
      const bj = join(b), fj = join(f), bb = bounds([bj, fj]);
      place([bj, fj], [7.5, 6.8, 8.2][k] / (bb[4] - bb[1]));       // metres (the source's unit is arbitrary)
      // the leaf clusters are connected meshes: simplified (not thinned), the cards' silhouettes kept
      const bm = simplify(weld(bj), 7000, .01), fm = simplify(weld(fj), 20000, .03, ['Permissive', 'Prune']);
      const bf = lod1(bm, 1500, .04), ff = simplify(fm, 4500, .06, ['Permissive', 'Prune']);
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_Tree' + (k + 1), [{ m: bm, material: bark }, { m: fm, material: leaf }]));
      doc.getRoot().listScenes()[0].addChild(addMesh(doc, buf, 'M1_Tree' + (k + 1) + '_LOD1', [{ m: bf, material: bark }, { m: ff, material: leaf }]));
      if (REPORT) console.log('  M1_Tree' + (k + 1), 'bark', tris(bj), '→', bm.I.length / 3, 'leaf', tris(fj), '→', fm.I.length / 3, 'size m', bounds([bj, fj]).map(v => +v.toFixed(2)).join(' '));
    });
    await write(io, doc, 'm1-trees.glb', encoder);
  },
  async pachira(io, encoder) {
    // The source is a text glTF with a sidecar and six JPEGs. Materialize only the
    // explicitly expected members into a temporary directory, never unzip into assets/.
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'm1-pachira-'));
    let src;
    try {
      const archive = SRC.pachira(), stem = 'pachira_aquatica_01';
      const members = [stem + '_1k.gltf', stem + '.bin'];
      for (const part of ['bark','leaves']) for (const map of ['diff','nor_gl','arm']) members.push('textures/' + stem + '_' + part + '_' + map + '_1k.jpg');
      for (const entry of members) {
        const out = path.join(tmp, entry);
        fs.mkdirSync(path.dirname(out), {recursive:true});
        fs.writeFileSync(out, execFileSync('unzip', ['-p', archive, entry], {maxBuffer:5*1024*1024}));
      }
      const gltf = JSON.parse(fs.readFileSync(path.join(tmp,members[0]),'utf8'));
      for (const r of [...gltf.buffers, ...gltf.images]) if (!members.includes(r.uri)) throw Error('Unexpected Pachira dependency: ' + r.uri);
      src = await io.read(path.join(tmp,members[0]));
    } finally { fs.rmSync(tmp, { recursive:true, force:true }); }
    const list = soups(src), [doc, buf] = newDoc();
    const bark = await material(doc, list.find(s => /_bark_a$/.test(s.node)).mat, 'M1_PachiraBark', { size:512, nsize:256 });
    const leaf = await material(doc, list.find(s => /_leaves_a$/.test(s.node)).mat, 'M1_PachiraLeaf', { size:1024, nsize:256, rough:.93, doubleSided:true });
    for (const [k, suffix] of [...'abcd'].entries()) {
      const b = list.find(s => s.node.endsWith('_bark_' + suffix)), f = list.find(s => s.node.endsWith('_leaves_' + suffix));
      if (!b || !f) throw Error('Missing Pachira variant ' + suffix);
      const bb = bounds([b,f]), name = 'M1_Pachira_' + suffix.toUpperCase();
      place([b,f],[2.38,1.24,1.92,2.42][k] / (bb[4] - bb[1]));
      const bm = simplify(weld(b), [1250,360,800,1000][k], .025);
      const fm = simplify(weld(f), [2000,1300,2300,2800][k], .026, ['Permissive','Prune']);
      const bf = lod1(bm, [260,140,220,260][k], .07), ff = simplify(fm,[550,380,660,730][k],.09,['Permissive','Prune']);
      const scene = doc.getRoot().listScenes()[0];
      scene.addChild(addMesh(doc,buf,name,[{m:bm,material:bark},{m:fm,material:leaf}]));
      scene.addChild(addMesh(doc,buf,name+'_LOD1',[{m:bf,material:bark},{m:ff,material:leaf}]));
    }
    await doc.transform(unweld(), tangents({generateTangents: require('mikktspace').generateTangents}), reweld());
    await write(io,doc,'m1-pachira.glb',encoder);
  }
};

(async () => {
  const { MeshoptEncoder: encoder, MeshoptDecoder: decoder, MeshoptSimplifier } = await import(require.resolve('meshoptimizer'));
  await Promise.all([encoder.ready, decoder.ready, MeshoptSimplifier.ready]);
  MS = MeshoptSimplifier;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco.createDecoderModule(), 'meshopt.decoder': decoder, 'meshopt.encoder': encoder });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [k, f] of Object.entries(FAMILIES)) if (!only || only.has(k)) await f(io, encoder);
})().catch(e => { console.error(e); process.exit(1); });
