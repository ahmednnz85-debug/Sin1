#!/usr/bin/env node
/* U2 — Returnless Road: the ruins pack (arches, columns, wall rubble, stone fragments), taken from the
   repository's own Babylonian stone assets. The sources are only read.

   NODE_PATH=<dir with @gltf-transform/{core,extensions,functions}, meshoptimizer> node tools/irkalla-u2/build-ruins.cjs

     assets/اصول درج السنين.glb   Masonry_Archway_Large, Fluted_Stone_Column_Tall, Fluted_Stone_Column_Short,
                                  Collapsed_Masonry_Rubble_Cluster, Detached_Rough_Stone_Fragment
                                  (material Weathered_Ochre_Stone)
     assets/اصول قاعة الختم.glb   Collapsed_Stone_And_Broken_Drum_Rubble (material Weathered_Sandstone)
   Only these pieces and the two materials they use are kept. The textures are the sources' own KTX2 (Basis)
   images, copied byte for byte: no second compression. Geometry keeps its quantised integers, re-packed with
   meshopt (lossless for that data). Each piece gets an attribute-aware LOD1 (UVs and normals preserved).
   Nodes: U2R_<Piece>_LOD0 / _LOD1, pivot as authored (the pieces stand on y = 0).
   Output: assets/irkalla/u2/u2-ruins.glb, u2-ruins.json. */
'use strict';
const fs = require('fs'), path = require('path');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { prune, simplifyPrimitive, weld } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require('meshoptimizer');
const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'assets', 'irkalla', 'u2');

const PIECES = {
  'assets/اصول درج السنين.glb': { Masonry_Archway_Large: 'Arch', Fluted_Stone_Column_Tall: 'ColumnTall', Fluted_Stone_Column_Short: 'ColumnShort',
    Collapsed_Masonry_Rubble_Cluster: 'MasonryRubble', Detached_Rough_Stone_Fragment: 'StoneFragment' },
  'assets/اصول قاعة الختم.glb': { Collapsed_Stone_And_Broken_Drum_Rubble: 'DrumRubble' }
};
const RATIO = { Arch: 0.3, ColumnTall: 0.3, ColumnShort: 0.3, MasonryRubble: 0.3, StoneFragment: 0.5, DrumRubble: 0.3 };

(async () => {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const report = { sources: {}, pieces: [] };
  let out = null;
  for (const [file, keep] of Object.entries(PIECES)) {
    const doc = await io.read(path.join(ROOT, file));
    report.sources[file] = fs.statSync(path.join(ROOT, file)).size;
    const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
    // keep only the chosen pieces, as direct children of the scene, named for the game
    for (const node of doc.getRoot().listNodes()) {
      const name = keep[node.getName()];
      if (!name) { if (!Object.keys(keep).some(k => node.listChildren().some(c => c.getName() === k))) node.dispose(); continue; }
      node.setName('U2R_' + name + '_LOD0');
      node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]);
      scene.addChild(node);
      // LOD1: a simplified copy of the mesh (attribute-aware), same material
      const lod = doc.createMesh('U2R_' + name + '_LOD1');
      let src = 0, dst = 0;
      for (const prim of node.getMesh().listPrimitives()) {
        const p = prim.clone();
        src += prim.getIndices().getCount() / 3;
        await simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: RATIO[name], error: 0.004, lockBorder: false });
        dst += p.getIndices().getCount() / 3;
        lod.addPrimitive(p);
      }
      const n1 = doc.createNode('U2R_' + name + '_LOD1').setMesh(lod).setScale(node.getScale());
      scene.addChild(n1);
      // the stone fragment is also the mountains' building block (dozens of instances, metres to tens of metres):
      // a third, far level
      if (name === 'StoneFragment') {
        const lod2 = doc.createMesh('U2R_' + name + '_LOD2');
        for (const prim of node.getMesh().listPrimitives()) {
          const p2 = prim.clone();
          await simplifyPrimitive(p2, { simplifier: MeshoptSimplifier, ratio: 0.22, error: 0.03, lockBorder: false });
          lod2.addPrimitive(p2);
        }
        scene.addChild(doc.createNode('U2R_' + name + '_LOD2').setMesh(lod2).setScale(node.getScale()));
      }
      report.pieces.push({ name, source: file + ' / ' + Object.keys(keep).find(k => keep[k] === name), triangles: [src, dst] });
    }
    await doc.transform(prune());
    if (!out) out = doc;
    else {
      // merge the second source into the first (its materials and textures come along)
      const { mergeDocuments } = require('@gltf-transform/functions');
      const map = mergeDocuments(out, doc);
      const target = out.getRoot().getDefaultScene() || out.getRoot().listScenes()[0];
      for (const s of doc.getRoot().listScenes()) for (const c of map.get(s).listChildren()) target.addChild(c);
      for (const s of out.getRoot().listScenes()) if (s !== target) s.dispose();
      const buf = out.getRoot().listBuffers();
      for (const b of buf.slice(1)) { for (const a of out.getRoot().listAccessors()) if (a.getBuffer() === b) a.setBuffer(buf[0]); b.dispose(); }
    }
  }
  await out.transform(prune());
  // meshopt container compression on the (already quantised) geometry; the KTX2 images pass through
  out.createExtension(require('@gltf-transform/extensions').EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });
  const file = path.join(OUT, 'u2-ruins.glb');
  await io.write(file, out);
  report.packed = fs.statSync(file).size;
  report.textures = out.getRoot().listTextures().map(t => ({ name: t.getName(), mime: t.getMimeType(), bytes: t.getImage().byteLength }));
  fs.writeFileSync(path.join(OUT, 'u2-ruins.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
