#!/usr/bin/env node
/* Split the uploaded gates without rewriting the near geometry or animation keys.
   Run with @gltf-transform/{core,extensions,functions} and meshoptimizer in NODE_PATH. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { dequantize, prune, simplifyPrimitive, quantize, meshopt } = require('@gltf-transform/functions');
const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = require('meshoptimizer');
const source = 'assets/البوابات السبعة.glb', out = 'assets/irkalla/u5';
const prefix = number => 'Gate_' + String(number).padStart(2,'0') + '_';

(async () => {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder':MeshoptDecoder, 'meshopt.encoder':MeshoptEncoder });
  await fs.mkdir(out,{recursive:true});
  const write = async (file,doc) => {
    await doc.transform(prune({keepAttributes:true}),meshopt({encoder:MeshoptEncoder,level:'medium'}));
    await io.write(path.join(out,file+'.glb'),doc);
  };
  const geometryOnly = doc => {
    for (const texture of doc.getRoot().listTextures()) texture.dispose();
    for (const extension of doc.getRoot().listExtensionsUsed()) {
      if (extension.extensionName === 'KHR_texture_basisu' || extension.extensionName === 'KHR_texture_transform') extension.dispose();
    }
  };
  for (let n=1; n<=7; n++) {
    const doc = await io.read(source), root = doc.getRoot();
    const scene = root.listScenes()[0];
    for (const node of scene.listChildren()) if (!node.getName().startsWith(prefix(n))) node.dispose();
    for (const clip of root.listAnimations()) if (!clip.getName().startsWith(prefix(n))) clip.dispose();
    geometryOnly(doc);
    await write('gate-'+n,doc);
  }
  const horizon = await io.read(source);
  geometryOnly(horizon);
  for (const a of horizon.getRoot().listAnimations()) a.dispose();
  await horizon.transform(dequantize());
  for (const m of horizon.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    await simplifyPrimitive(p,{simplifier:MeshoptSimplifier,ratio:.075,error:.025,lockBorder:false});
  }
  await horizon.transform(quantize({quantizePosition:14,quantizeTexcoord:13}));
  await write('horizon',horizon);
  const library = await io.read(source), root = library.getRoot(), scene = root.listScenes()[0];
  for (const a of root.listAnimations()) a.dispose();
  for (const n of scene.listChildren()) n.dispose();
  const buffer = root.listBuffers()[0];
  const positions = library.createAccessor().setType('VEC3').setArray(new Float32Array([0,0,0,1,0,0,0,1,0])).setBuffer(buffer);
  const uv = library.createAccessor().setType('VEC2').setArray(new Float32Array([0,0,1,0,0,1])).setBuffer(buffer);
  // The tiny carrier mesh lets GLTFLoader configure the original KTX2 texture transforms.
  const carrier = library.createMesh('Shared gate materials');
  for (const m of root.listMaterials()) {
    carrier.addPrimitive(library.createPrimitive().setAttribute('POSITION',positions).setAttribute('TEXCOORD_0',uv).setMaterial(m));
  }
  scene.addChild(library.createNode('U5_Material_Carrier').setMesh(carrier));
  await write('materials',library);
  const walls = await io.read('assets/اسوار ارض اللاعوده.glb');
  const wallScene = walls.getRoot().listScenes()[0];
  const keep = new Set(['Sacred_Tree_Procession_Wall','Winged_Sun_Relief_Wall','Battered_Corner_Tower']);
  for (const n of wallScene.listChildren()) if (!keep.has(n.getName())) n.dispose();
  geometryOnly(walls);
  await walls.transform(prune({keepAttributes:true}),dequantize());
  for (const m of walls.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    await simplifyPrimitive(p,{simplifier:MeshoptSimplifier,ratio:.075,error:.035,lockBorder:false});
  }
  await walls.transform(quantize({quantizePosition:14,quantizeTexcoord:13}));
  await write('wall-lod',walls);
})().catch(error=>{console.error(error);process.exitCode=1;});
