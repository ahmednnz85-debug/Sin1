/* Produce the playable Abzu fish and crystal packs from the two approved uploads.
   Usage: NODE_PATH=/path/to/node_modules node tools/abzu-aquatic-assets.cjs
   Dependencies: @gltf-transform/{core,extensions,functions}, meshoptimizer,
   draco3dgltf, sharp, mikktspace. The original uploaded files are read only. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { NodeIO, Document } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization } = require('@gltf-transform/extensions');
const { prune, reorder, tangents, unweld, weld } = require('@gltf-transform/functions');
const { generateTangents } = require('mikktspace');
const sharp = require('sharp');
const draco = require('draco3dgltf');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'assets');
const OUT = path.join(DIR, 'abzu', 'aquatic');
const FISH = {
  file: 'aquatic_stone_scene_compressed.glb', output: 'fish.glb', kind: 'Fish',
  sort: groups => groups.sort((a, b) => (a.max[2] - a.min[2]) - (b.max[2] - b.min[2])),
  // Source noses point toward -Z. The orbital pivot is the body section,
  // not the midpoint of the silhouette that includes the lengthy ornamental fins.
  entries: [
    { span: .65, center: .39, near: 1900, far: 620 },
    { span: 1.15, center: .36, near: 3600, far: 1250 },
    { span: 1.85, center: .30, near: 6200, far: 2000 }
  ]
};
const ROCK = {
  file: '3d_rock_crystal_under4mb.glb', output: 'rocks.glb', kind: 'Rock',
  // Approved visible order: gold, aquamarine, blue, purple.
  sort: groups => groups.sort((a, b) => (Math.sign(a.min[2]) - Math.sign(b.min[2])) || (a.min[0] - b.min[0])),
  entries: [.94, 1.17, .98, 1.22].map(span => ({ span, near: 2550, far: 780 }))
};

function bake(geometry) {
  const root = geometry.getRoot(), meshNodes = root.listNodes().filter(n => n.getMesh());
  if (meshNodes.length !== 1 || meshNodes[0].getMesh().listPrimitives().length !== 1) throw Error('Source atlas no longer has exactly one mesh primitive');
  const n = meshNodes[0], prim = n.getMesh().listPrimitives()[0], m = n.getWorldMatrix();
  // These known source GLBs are either identity or uniformly scaled. Fail
  // loudly if re-export changed this; normals need an inverse transpose then.
  const axis = [0, 4, 8].map(i => Math.hypot(m[i], m[i + 1], m[i + 2]));
  if (Math.max(...axis) - Math.min(...axis) > 1e-5) throw Error('Unexpected source transform: nonuniform scale');
  const P = [], N = [], U = [], pv = [0, 0, 0], nv = [0, 0, 0], uv = [0, 0];
  const p = prim.getAttribute('POSITION'), nn = prim.getAttribute('NORMAL'), t = prim.getAttribute('TEXCOORD_0');
  for (let i = 0; i < p.getCount(); i++) {
    p.getElement(i, pv); nn.getElement(i, nv); t.getElement(i, uv);
    P.push(...[0, 1, 2].map(k => (m[k] * pv[0] + m[k + 4] * pv[1] + m[k + 8] * pv[2] + m[k + 12])));
    const normal = [0, 1, 2].map(k => m[k] * nv[0] + m[k + 4] * nv[1] + m[k + 8] * nv[2]);
    const l = Math.hypot(...normal) || 1; N.push(...normal.map(x => x / l));
    U.push(...uv);
  }
  return { P, N, U, I: Array.from(prim.getIndices().getArray()), material: prim.getMaterial() };
}

// Retain each entire connected scan. Weld only for connectivity: the part
// keeps the original vertex IDs, texture seams and hard normals for export.
function split(s) {
  const points = new Map(), parent = [], rep = [];
  for (let i = 0; i < s.P.length; i += 3) {
    const key = s.P.slice(i, i + 3).map(x => Math.round(x * 10000)).join(',');
    if (!points.has(key)) { points.set(key, parent.length); parent.push(parent.length); }
    rep.push(points.get(key));
  }
  const find = i => { while (i !== parent[i]) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let j = 0; j < s.I.length; j += 3) {
    const a = find(rep[s.I[j]]), b = find(rep[s.I[j + 1]]), c = find(rep[s.I[j + 2]]);
    parent[b] = a; parent[c] = a;
  }
  const groups = new Map();
  for (let j = 0; j < s.I.length; j += 3) {
    const id = find(rep[s.I[j]]), g = groups.get(id) || { I: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (let k = 0; k < 3; k++) {
      const i = s.I[j + k]; g.I.push(i);
      for (let a = 0; a < 3; a++) { const x = s.P[i * 3 + a]; g.min[a] = Math.min(g.min[a], x); g.max[a] = Math.max(g.max[a], x); }
    }
    groups.set(id, g);
  }
  return [...groups.values()];
}

function compact(s, I, transformPosition = q => q, transformNormal = q => q) {
  const ids = new Map(), p = [], n = [], uv = [];
  const index = Array.from(I, i => {
    if (!ids.has(i)) {
      ids.set(i, ids.size);
      p.push(...transformPosition(s.P.slice(i * 3, i * 3 + 3)));
      n.push(...transformNormal(s.N.slice(i * 3, i * 3 + 3)));
      uv.push(...s.U.slice(i * 2, i * 2 + 2));
    }
    return ids.get(i);
  });
  return { P: Float32Array.from(p), N: Float32Array.from(n), U: Float32Array.from(uv), I: Uint32Array.from(index) };
}

function normalize(s, group, entry, type) {
  const { min, max, I } = group, [cx, cy, cz] = min.map((x, k) => (x + max[k]) / 2);
  if (type === 'Fish') {
    const length = max[2] - min[2], center = min[2] + entry.center * length, k = entry.span / length;
    return compact(s, I, ([x,y,z]) => [(cx-x)*k,(y-cy)*k,(center-z)*k], ([x,y,z]) => [-x,y,-z]);
  }
  const k = entry.span / Math.max(max[0] - min[0], max[2] - min[2]);
  return compact(s, I, ([x,y,z]) => [(x-cx)*k,(y-min[1])*k,(z-cz)*k]);
}

function simplify(s, target, error, m) {
  // Position simplification across authored texture islands may collapse the
  // thin fins or pointed crystals. Use normal/UV error on both LODs and leave
  // organic openings alone: no removing disconnected triangles ('Prune').
  const attrs = new Float32Array(s.P.length / 3 * 5);
  for (let i = 0; i < attrs.length / 5; i++) attrs.set([...s.N.slice(i*3,i*3+3), ...s.U.slice(i*2,i*2+2)], i*5);
  const lock = new Uint8Array(s.P.length / 3), refs = new Map();
  for (let i = 0; i < lock.length; i++) {
    const k = s.P.slice(i*3,i*3+3).map(v => Math.round(v * 1e5)).join(',');
    const j = refs.get(k);
    if (j === undefined) refs.set(k,i);
    else if (Math.abs(s.U[i*2]-s.U[j*2]) + Math.abs(s.U[i*2+1]-s.U[j*2+1]) > .0001) lock[i] = lock[j] = 2; // Protect UV seams.
  }
  const [out] = m.simplifyWithAttributes(s.I, s.P, 3, attrs, 5, [.27,.27,.27,.78,.78], lock, target*3, error, ['Permissive']);
  return compact(s, out);
}

async function material(doc, source, label) {
  const mat = doc.createMaterial('ABZU_' + label + '_OriginalAtlas').setBaseColorFactor(source.getBaseColorFactor())
    .setMetallicFactor(source.getMetallicFactor()).setRoughnessFactor(source.getRoughnessFactor())
    .setDoubleSided(source.getDoubleSided());
  const enc = async (tex, type, size) => {
    if (!tex) return null;
    const image = await sharp(Buffer.from(tex.getImage())).removeAlpha()
      .resize({ width:size, height:size, fit:'inside', withoutEnlargement:true, kernel:'lanczos3' })
      .jpeg({ quality:type==='normal'?95:91,chromaSubsampling:'4:4:4',mozjpeg:true }).toBuffer();
    return doc.createTexture(label + '_' + type).setImage(image).setMimeType('image/jpeg');
  };
  const [color, normal, mr] = await Promise.all([
    enc(source.getBaseColorTexture(), 'albedo', 1024),
    enc(source.getNormalTexture(), 'normal', 1024),
    enc(source.getMetallicRoughnessTexture(), 'metallic-roughness', 512)
  ]);
  mat.setBaseColorTexture(color).setNormalTexture(normal).setNormalScale(source.getNormalScale()).setMetallicRoughnessTexture(mr);
  return mat;
}

function mesh(doc, scene, buffer, name, geometry, material) {
  const { P, N, U, I } = geometry;
  const attr = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const prim = doc.createPrimitive().setAttribute('POSITION', attr('VEC3', P)).setAttribute('NORMAL', attr('VEC3', N))
    .setAttribute('TEXCOORD_0', attr('VEC2', U)).setIndices(attr('SCALAR', P.length / 3 > 65535 ? I : Uint16Array.from(I))).setMaterial(material);
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
}

async function processFamily(io, profile, encoder, simplifier) {
  const src = bake(await io.read(path.join(DIR, profile.file))), groups = profile.sort(split(src));
  if (groups.length !== profile.entries.length || groups.some(g => g.I.length < 3000)) throw Error(profile.file+' expected '+profile.entries.length+' original disconnected objects, got '+groups.map(g=>g.I.length/3));
  const dst = new Document(), scene = dst.createScene('Abzu ' + profile.kind), buffer = dst.createBuffer();
  const mat = await material(dst, src.material, profile.kind);
  groups.forEach((g, i) => {
    const spec = profile.entries[i], name = 'ABZU_' + profile.kind + i;
    const base = normalize(src, g, spec, profile.kind);
    const near = simplify(base, spec.near, .014, simplifier), far = simplify(base, spec.far, .046, simplifier);
    if (profile.kind === 'Rock') for (const part of [near, far]) {
      // A simplified mesh can lose its single lowest source vertex. Re-seat
      // either LOD on Y=0 so the first visible detail is physically grounded.
      let floor = Infinity;
      for (let k=1;k<part.P.length;k+=3) floor = Math.min(floor, part.P[k]);
      for (let k=1;k<part.P.length;k+=3) part.P[k]-=floor;
    }
    if (far.I.length > near.I.length * .75) throw Error(name + ' far LOD must reduce the triangle budget');
    mesh(dst, scene, buffer, name, near, mat); mesh(dst, scene, buffer, name+'_LOD1', far, mat);
    console.log(name, g.I.length/3, '->',near.I.length/3,'/',far.I.length/3);
  });
  // Fix the validator's single real warning on each original upload:
  // normal maps without authored tangent space. Reweld full vertex tuples,
  // including tangent handedness, so the output stays indexed and compact.
  await dst.transform(unweld(), tangents({ generateTangents }), weld(), prune(), reorder({ encoder, target:'size' }));
  dst.createExtension(KHRMeshQuantization).setRequired(true);
  dst.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });
  const file = path.join(OUT, profile.output);
  await io.write(file, dst);
  console.log(profile.output, fs.statSync(file).size, 'bytes');
}

(async()=>{
  const { MeshoptEncoder:encoder, MeshoptDecoder:decoder, MeshoptSimplifier:m } = await import(require.resolve('meshoptimizer'));
  await Promise.all([encoder.ready,decoder.ready,m.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder':await draco.createDecoderModule(),'meshopt.decoder':decoder,'meshopt.encoder':encoder });
  fs.mkdirSync(OUT,{recursive:true});
  await processFamily(io,FISH,encoder,m);
  await processFamily(io,ROCK,encoder,m);
})().catch(e=>{console.error(e);process.exitCode=1});
