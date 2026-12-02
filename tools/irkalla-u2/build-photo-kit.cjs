#!/usr/bin/env node
/* U2 — Returnless Road: the photogrammetry rock kit (sources in assets/*.zip are only read).

   NODE_PATH=<dir with @gltf-transform/{core,extensions,functions}, meshoptimizer> \
     node tools/irkalla-u2/build-photo-kit.cjs --basisu /path/to/basisu [--quixel] [--only name1,name2] [--reuse-textures]

   Poly Haven (CC0, committed): rock_face_01, rock_face_02, mountainside, namaqualand_cliff_01, namaqualand_cliff_02
     → assets/irkalla/u2/kit/<name>.glb
   Quixel Megascans / Fab (--quixel, NOT committed: the Fab Standard License forbids standalone redistribution and
   this repository is public) → assets/irkalla/u2/local/<name>.glb (git-ignored)

   Per asset:
     • the mesh in metres, pivot at the centre of its footprint at its lowest point, authored orientation;
     • LOD0 … LOD3 by meshoptimizer (attribute-aware: UV seams and normals kept, silhouette error bounded), each a
       node <name>_LOD<k> sharing ONE material (the asset's own maps, its own UVs: the scan's realism);
     • vertex cache / fetch reordering, positions and normals quantised, UVs kept as float (no rescaled UVs: the
       earlier relic-atlas distortion cannot recur), meshopt compression;
     • textures: base colour UASTC (sRGB), normal UASTC (linear, normal-map tuned), ARM (AO, roughness, metal)
       ETC1S (linear); 2K for the large masses, 1K where the piece is small. Encoded once from the source JPGs.
   Output: <name>.glb and kit.json (triangles per LOD, bytes, texture sizes, source sizes). */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, KHRTextureBasisu, EXTMeshoptCompression } = require('@gltf-transform/extensions');
const { weld, simplifyPrimitive, reorder, quantize, prune, dedup } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require('meshoptimizer');
const { closeScan } = require('./close-scan.cjs');

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASISU = opt('basisu');
const REUSE_TEXTURES = args.includes('--reuse-textures');
if (!BASISU && !REUSE_TEXTURES) { console.error('--basisu required'); process.exit(1); }
const QUIXEL = args.includes('--quixel');
const ONLY = new Set((opt('only') || '').split(',').filter(Boolean));
const ROOT = path.join(__dirname, '..', '..');

// name, archive, LOD triangle targets, texture size, role
const POLYHAVEN = [
  // name, archive, LOD triangles, [colour, normal, ARM] texture sizes, role
  ['namaqualand_cliff_02', 'namaqualand_cliff_02_2k.gltf.zip', [12000, 4000, 1300, 380], [2048, 2048, 1024], 'long cliff wall'],
  ['mountainside', 'mountainside_2k.gltf.zip', [12000, 4000, 1300, 380], [2048, 1024, 1024], 'mountain mass'],
  ['namaqualand_cliff_01', 'namaqualand_cliff_01_2k.gltf.zip', [9000, 3000, 1100, 400], [1024, 1024, 1024], 'broken near-bank rock'],
  ['rock_face_01', 'rock_face_01_2k.gltf.zip', [8000, 2800, 1000, 420], [1024, 1024, 1024], 'fractured flank'],
  ['rock_face_02', 'rock_face_02_2k.gltf.zip', [8000, 2800, 1000, 420], [1024, 1024, 1024], 'broken rock shelf']
];
// surveyed and left out (kit.json records why)
const EXCLUDED = [
  ['huge_sandstone_cliff_vmjecjd', 'Quixel / Fab', 'best visual match, but the Fab Standard License forbids redistributing it (raw or derived) from this public repository; build locally with --quixel only'],
  ['massive_sandstone_cliff_vmnmaax', 'Quixel / Fab', 'same licence restriction'],
  ['sandstone_cliff_vmiecie', 'Quixel / Fab', 'same licence restriction']
];
const QUIXEL_SET = [
  ['huge_sandstone_cliff_vmjecjd', 'huge_sandstone_cliff_vmjecjd_ue_low.zip', [1444, 700, 300], [1024, 1024, 1024], 'sandstone cliff'],
  ['massive_sandstone_cliff_vmnmaax', 'massive_sandstone_cliff_vmnmaax_ue_low.zip', [1055, 520, 240], [1024, 1024, 1024], 'sandstone cliff'],
  ['sandstone_cliff_vmiecie', 'sandstone_cliff_vmiecie_ue_low.zip', [797, 400, 180], [1024, 1024, 1024], 'sandstone slab']
];

function basisu(input, out, flags) {
  execFileSync(BASISU, [...flags, '-ktx2', '-output_file', out, input], { stdio: 'pipe' });
  return fs.readFileSync(out);
}
function resize(input, out, size) {
  execFileSync('python3', ['-I', '-c', 'import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]);im=im.convert("RGB")\nif im.size[0]!=int(sys.argv[3]): im=im.resize((int(sys.argv[3]),)*2, Image.LANCZOS)\nim.save(sys.argv[2])', input, out, String(size)]);
}

(async () => {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  MeshoptSimplifier.useExperimentalFeatures = true;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const sets = [...POLYHAVEN.map(a => [...a, 'kit']), ...(QUIXEL ? QUIXEL_SET.map(a => [...a, 'local']) : [])]
    .filter(([name]) => !ONLY.size || ONLY.has(name));
  if (!sets.length || [...ONLY].some(n => !sets.some(([name]) => name === n))) throw new Error('Unrecognized kit selection');
  const reports = new Map();
  function reportFor(dir) {
    if (!reports.has(dir)) {
      const file = path.join(ROOT, 'assets', 'irkalla', 'u2', dir, 'kit.json');
      const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { assets: [] };
      const assets = old.assets.filter(a => !sets.some(([name]) => name === a.name));
      reports.set(dir, { file, report: { generated: 'tools/irkalla-u2/build-photo-kit.cjs', assets,
        excluded: dir === 'kit' ? EXCLUDED.map(([name, source, reason]) => ({ name, source, reason })) : [] } });
    }
    return reports.get(dir).report;
  }
  for (const [name, zip, targets, texSize, role, outDir] of sets) {
    const dir = path.join(ROOT, 'assets', 'irkalla', 'u2', outDir);
    const file = path.join(dir, name + '.glb');
    const previous = REUSE_TEXTURES ? await io.read(file) : null;
    const previousMaterial = previous?.getRoot().listMaterials()[0];
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'u2kit-'));
    execFileSync('unzip', ['-q', '-o', path.join(ROOT, 'assets', zip), '-d', tmp]);
    const gltfFile = fs.readdirSync(tmp).find(f => f.endsWith('.gltf'));
    const doc = await io.read(path.join(tmp, gltfFile));
    const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
    const srcNode = root.listNodes().find(n => n.getMesh());
    const srcMesh = srcNode.getMesh(), srcTris = srcMesh.listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0);
    // bake the node transform (Quixel: cm + Z-up rotation) into the vertices, pivot at the base centre
    const M = srcNode.getWorldMatrix();
    for (const prim of srcMesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), tan = prim.getAttribute('TANGENT'), v = [0, 0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v); const x = v[0], y = v[1], z = v[2];
        pos.setElement(i, [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]]);
        for (const att of [nor, tan]) if (att) {
          att.getElement(i, v); const a = v[0], b = v[1], c = v[2];
          let nx = M[0] * a + M[4] * b + M[8] * c, ny = M[1] * a + M[5] * b + M[9] * c, nz = M[2] * a + M[6] * b + M[10] * c; const l = Math.hypot(nx, ny, nz) || 1;
          att.setElement(i, att === tan ? [nx / l, ny / l, nz / l, v[3]] : [nx / l, ny / l, nz / l]);
        }
      }
    }
    srcNode.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const prim of srcMesh.listPrimitives()) { const p = prim.getAttribute('POSITION'), v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) { p.getElement(i, v); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } } }
    const off = [-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2];
    for (const prim of srcMesh.listPrimitives()) { const p = prim.getAttribute('POSITION'), v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) { p.getElement(i, v); p.setElement(i, [v[0] + off[0], v[1] + off[1], v[2] + off[2]]); } }
    // the scanned face: area-weighted mean normal (the scans are shells, open at the back; the game turns this
    // face toward the walkable ground and buries the back in the mountain)
    const fn = [0, 0, 0];
    for (const prim of srcMesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION'), ix = prim.getIndices(), A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0];
      for (let t = 0; t < ix.getCount(); t += 3) {
        p.getElement(ix.getScalar(t), A); p.getElement(ix.getScalar(t + 1), B); p.getElement(ix.getScalar(t + 2), C);
        const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
        fn[0] += u[1] * v[2] - u[2] * v[1]; fn[1] += u[2] * v[0] - u[0] * v[2]; fn[2] += u[0] * v[1] - u[1] * v[0];
      }
    }
    const fl = Math.hypot(fn[0], fn[2]) || 1, front = [+(fn[0] / fl).toFixed(4), +(fn[2] / fl).toFixed(4)];
    await doc.transform(weld({ tolerance: 0.0001 }));
    // LODs: copies of the source mesh, simplified to their targets (error bounded per level)
    const lods = [], stitchedEdges = [];
    for (let k = 0; k < targets.length; k++) {
      const mesh = doc.createMesh(name + '_LOD' + k);
      let tris = 0, rim = 0;
      for (const prim of srcMesh.listPrimitives()) {
        const p = prim.clone(), n = prim.getIndices().getCount() / 3, ratio = Math.min(1, targets[k] * .7 / n);
        if (ratio < 1) await simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: [0.012, 0.025, 0.06, 0.15][k], lockBorder: false });
        rim += closeScan(doc, p, front);
        tris += p.getIndices().getCount() / 3;
        mesh.addPrimitive(p);
      }
      scene.addChild(doc.createNode(name + '_LOD' + k).setMesh(mesh));
      lods.push(tris);
      stitchedEdges.push(rim);
    }
    srcNode.dispose(); srcMesh.dispose();
    // textures: KTX2 once from the source JPGs (colour UASTC sRGB, normal UASTC linear, ARM ETC1S linear)
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    const mat = root.listMaterials()[0], tex = {};
    // colour ETC1S (measured on namaqualand_cliff_02 2K: 0.65 MB vs 3.0 MB UASTC, 36.3 vs 37.4 dB, half the GPU
    // memory on iOS), normal UASTC (ETC1S breaks normals), ARM ETC1S
    const slots = [['base', mat.getBaseColorTexture(), ['-q', '255', '-mipmap', '-srgb'], texSize[0]],
      ['normal', mat.getNormalTexture(), ['-uastc', '-uastc_level', '2', '-uastc_rdo_l', '1.25', '-mipmap', '-linear', '-normal_map'], texSize[1]],
      ['arm', mat.getMetallicRoughnessTexture() || mat.getOcclusionTexture(), ['-q', '255', '-mipmap', '-linear'], texSize[2]]];
    const existing = { base: previousMaterial?.getBaseColorTexture(), normal: previousMaterial?.getNormalTexture(),
      arm: previousMaterial?.getMetallicRoughnessTexture() || previousMaterial?.getOcclusionTexture() };
    for (const [slot, t, flags, size] of slots) {
      if (!t || tex[t.getURI()]) continue;
      let bytes = existing[slot]?.getImage();
      if (!bytes) {
        if (!BASISU) throw new Error('Missing packed texture ' + name + ' ' + slot);
        const raw = path.join(tmp, 'raw-' + slot), srcImg = path.join(tmp, 'src-' + slot + '.png'), out = path.join(tmp, slot + '.ktx2');
        fs.writeFileSync(raw, t.getImage());
        resize(raw, srcImg, size);
        bytes = basisu(srcImg, out, flags);
      }
      tex[t.getURI()] = { slot, size, format: flags[0] === '-uastc' ? 'UASTC' : 'ETC1S', before: t.getImage().byteLength, after: bytes.byteLength };
      t.setImage(bytes).setMimeType('image/ktx2').setURI(name + '-' + slot + '.ktx2');
    }
    mat.setName('U2_' + name).setDoubleSided(false);
    await doc.transform(prune(), dedup(), reorder({ encoder: MeshoptEncoder, target: 'performance' }),
      quantize({ pattern: /^(POSITION|NORMAL|TANGENT)$/ }));
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });
    fs.mkdirSync(dir, { recursive: true });
    await io.write(file, doc);
    const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].map(v => +v.toFixed(2));
    reportFor(outDir).assets.push({ name, front, role, licence: outDir === 'kit' ? 'CC0 (Poly Haven)' : 'Fab Standard License (Quixel): local only', size,
      triangles: { source: srcTris, lods }, stitchedEdges, bytes: { sourceZip: fs.statSync(path.join(ROOT, 'assets', zip)).size, glb: fs.statSync(file).size },
      textures: Object.values(tex), textureSize: texSize });
    console.log(name, 'LODs', lods.join('/'), 'glb', fs.statSync(file).size);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  for (const { file, report } of reports.values()) fs.writeFileSync(file, JSON.stringify(report, null, 1) + '\n');
})().catch(e => { console.error(e); process.exit(1); });
