#!/usr/bin/env node
/* U6 Judgment Dais: build the runtime pack from the extracted pieces and the floor swatches.

   node tools/irkalla-u6/pack_kit.mjs --deps <node_modules> --ktx <ktx binary> --raw <kit-raw.glb> --floors <png dir>
   (node_modules: @gltf-transform/core|extensions|functions, meshoptimizer; ktx: KTX-Software 4.x `ktx`)

   assets/irkalla/u6/judgment-kit.glb   one node per piece (extract_kit.py), welded and simplified to the
                                        budgets below (the 2048² normal map keeps the carved relief), quantised
                                        and Meshopt-compressed; ONE shared material with the upload's own
                                        colour / ORM / normal maps re-encoded to KTX2 (UASTC, full 2048²)
   assets/irkalla/u6/<floor>.ktx2       each floor swatch and its normal map (UASTC + mipmaps) */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2), opt = k => args.includes(k) ? args[args.indexOf(k) + 1] : null;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const req = createRequire(path.resolve(opt('--deps'), '.probe.cjs'));
const load = m => import(pathToFileURL(req.resolve(m)));
const { NodeIO } = await load('@gltf-transform/core');
const { ALL_EXTENSIONS, KHRTextureBasisu, EXTMeshoptCompression } = await load('@gltf-transform/extensions');
const { weld, simplifyPrimitive, quantize, reorder, prune, dedup } = await load('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await load('meshoptimizer');
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const KTX = opt('--ktx'), OUT = path.join(ROOT, 'assets/irkalla/u6');
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'u6-'));

// triangle budgets per piece (source counts: throne 268k, chairs 58–72k, walls ~60k, columns 65–96k)
const BUDGET = { Throne: 48000, Chair_A: 11000, Chair_B: 11000, Chair_C: 11000, Wall_Curved: 7000,
  Wall_Straight: 6000, Column_Intact: 14000, Column_Broken: 13000, Column_Fallen: 8000, Basin: 7000, Rubble: 4500 };

function ktx(png, out, kind) {
  const fmt = kind === 'srgba' ? 'R8G8B8A8_SRGB' : kind === 'srgb' ? 'R8G8B8_SRGB' : 'R8G8B8_UNORM';
  execFileSync(KTX, ['create', '--format', fmt, ...(kind === 'linear' ? ['--assign-tf', 'linear'] : []),
    '--encode', 'uastc', '--uastc-quality', '2', '--zstd', '18', '--generate-mipmap', png, out],
    { env: { ...process.env, LD_LIBRARY_PATH: path.resolve(path.dirname(KTX), '../lib') } });
  return fs.readFileSync(out);
}

// ---- the kit
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(opt('--raw'));
const rootDoc = doc.getRoot();
await doc.transform(weld({}));
const report = {};
for (const node of rootDoc.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const name = node.getName(), budget = BUDGET[name];
  if (!budget) throw Error('no budget for ' + name);
  for (const prim of mesh.listPrimitives()) {
    const before = prim.getIndices().getCount() / 3;
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: Math.min(1, budget / before), error: 0.02, lockBorder: false });
    report[name] = { before, after: prim.getIndices().getCount() / 3 };
  }
  mesh.setName(name);
}
// the upload's maps (the raw export carries none): Color, ORM (R occlusion, G roughness, B metal), NormalGL
const src = fs.readFileSync(path.join(ROOT, 'assets/ancient_egyptian_ruins_collection_compressed.glb'));
const sj = JSON.parse(src.toString('utf8', 20, 20 + src.readUInt32LE(12))), bin = 28 + src.readUInt32LE(12);
const image = name => { const im = sj.images.find(i => i.name.startsWith(name)), v = sj.bufferViews[im.bufferView];
  return src.subarray(bin + (v.byteOffset || 0), bin + (v.byteOffset || 0) + v.byteLength); };
const sharp = (await load('sharp')).default;
const tex = async (name, kind) => {
  const png = path.join(tmp, name + '.png'); await sharp(image(name)).png().toFile(png);
  return doc.createTexture(name).setImage(ktx(png, path.join(tmp, name + '.ktx2'), kind)).setMimeType('image/ktx2');
};
const mat = rootDoc.listMaterials()[0];
const orm = await tex('ORM', 'linear');
mat.setName('U6_RuinStone').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(1).setRoughnessFactor(1)
  .setBaseColorTexture(await tex('Color', 'srgb')).setNormalTexture(await tex('NormalGL', 'linear'))
  .setMetallicRoughnessTexture(orm).setOcclusionTexture(orm);
for (const m of rootDoc.listMaterials().slice(1)) m.dispose();
for (const mesh of rootDoc.listMeshes()) for (const p of mesh.listPrimitives()) p.setMaterial(mat);
doc.createExtension(KHRTextureBasisu).setRequired(true);
await doc.transform(dedup(), prune(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizeNormal: 10, quantizeTexcoord: 14 }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(path.join(OUT, 'judgment-kit.glb'), doc);
report.kitBytes = fs.statSync(path.join(OUT, 'judgment-kit.glb')).size;

// ---- the floors
const FLOORS = { 'floor-circle': 'srgb', ring: 'srgba', frieze: 'srgb', walk: 'srgb', masonry: 'srgb', slab: 'srgb', medallion: 'srgb' };
for (const [name, kind] of Object.entries(FLOORS)) {
  ktx(path.join(opt('--floors'), name + '.png'), path.join(OUT, name + '.ktx2'), kind);
  ktx(path.join(opt('--floors'), name + '-n.png'), path.join(OUT, name + '-n.ktx2'), 'linear');
}
for (const f of fs.readdirSync(OUT).filter(f => f.endsWith('.ktx2'))) report[f] = fs.statSync(path.join(OUT, f)).size;
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify(report, null, 1));
