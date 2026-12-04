#!/usr/bin/env node
/* Rebuild the Hubur plant GLB from the three uploads.
   NODE_PATH=<gltf-transform, meshoptimizer, sharp> node tools/irkalla-u3/build-riparian-plants.cjs <basisu bin> */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const sharp = require('sharp');
const {Document, NodeIO} = require('@gltf-transform/core');
const {ALL_EXTENSIONS, KHRTextureBasisu, EXTMeshoptCompression} = require('@gltf-transform/extensions');
const {mergeDocuments, getBounds, transformMesh, weld, simplifyPrimitive, prune, dedup, reorder, quantize} = require('@gltf-transform/functions');
const {MeshoptEncoder, MeshoptSimplifier} = require('meshoptimizer');
const root = path.resolve(__dirname,'../..');
const file = name => path.join(root, 'assets', name);
const basisu = process.argv[2];
const targets = {
  Grass: [[248, 52], .28], Tussock: [[150, 44], .43],
  ReedA: [[92, 26], 1], ReedB: [[88, 26], 1], ReedC: [[91, 26], 1],
  Shrub: [[1600, 520], 3.8]
};
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder': MeshoptEncoder});

// Let the original leaf colour bleed into transparent padding before the KTX
// mip chain is filtered. Keep the authored coverage exactly in the alpha channel.
async function resizeCutout(image,size,filename) {
  const {data,info:{width,height}}=await sharp(image).resize({width:size,height:size,fit:'inside',withoutEnlargement:true})
    .ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const count=width*height, known=new Uint8Array(count);
  for(let i=0;i<count;i++) known[i]=data[i*4+3]>24?1:0;
  for(let pass=0;pass<4;pass++){
    const next=known.slice();
    for(let y=1;y<height-1;y++) for(let x=1;x<width-1;x++){
      const i=y*width+x;
      if(known[i]) continue;
      const neighbor=[i-1,i+1,i-width,i+width].find(n=>known[n]);
      if(neighbor===undefined) continue;
      data.copy(data,i*4,neighbor*4,neighbor*4+3);
      next[i]=1;
    }
    known.set(next);
  }
  await sharp(data,{raw:{width,height,channels:4}}).png().toFile(filename);
}

async function build(temp) {
  await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  execFileSync('unzip', ['-oq', file('shrub_04_2k.gltf.zip'), '-d', temp]);
  const docs = await Promise.all([file('grass.glb'), file('reed_plants_pack.glb'), path.join(temp, 'shrub_04_2k.gltf')].map(f=>io.read(f)));
  const out = new Document(), scene = out.createScene('Hubur rooted vegetation');
  out.getRoot().getAsset().extras = {
    sources: docs.map(doc=>doc.getRoot().getAsset().extras || doc.getRoot().getAsset().copyright || 'shrub_04'),
    changes: 'Rooted Meshopt LODs, cutout foliage and resized KTX2 textures for the Hubur River.'
  };
  const sources = docs.map(doc => mergeDocuments(out, doc));
  const find = (n, name) => docs[n].getRoot().listNodes().find(node=>node.getName() === name);
  const plants = {
    Grass: find(0, 'Grass_Reeds_LOD0_GrassBase_0'), Tussock: find(0, 'Grass_Reeds_LOD0_Grass_Reeds_0'),
    ReedA: find(1,'Reed_2_2'), ReedB: find(1,'Reed_3_3'), ReedC: find(1,'Reed_5_5'), Shrub: find(2,'shrub_04')
  };
  for (const [name, node] of Object.entries(plants)) {
    const doc = name.startsWith('Reed') ? 1 : name === 'Shrub' ? 2 : 0;
    const [budget, scale] = targets[name], {min, max} = getBounds(node);
    const origin = min.map((v, i)=>i===1?v:(v+max[i])/2);
    const base = out.createMesh();
    node.traverse(part => {
      const source = part.getMesh();
      if (!source) return;
      const mesh = out.createMesh();
      for (const primitive of source.listPrimitives()) {
        const p = sources[doc].get(primitive).clone();
        for (const key of p.listSemantics()) p.setAttribute(key, p.getAttribute(key).clone());
        p.setIndices(p.getIndices().clone());
        mesh.addPrimitive(p);
      }
      const matrix = part.getWorldMatrix().map((v,i)=>i%4===3?v:(v-(i>=12?origin[i-12]:0))*scale);
      transformMesh(mesh, matrix);
      for (const p of mesh.listPrimitives()) base.addPrimitive(p);
      mesh.dispose();
    });
    for (const [lod, limit] of budget.entries()) {
      const m = out.createMesh(name + '_' + lod);
      for (const p of base.listPrimitives()) {
        const copy = p.clone(), triangles = p.getIndices().getCount()/3;
        await simplifyPrimitive(copy, {simplifier: MeshoptSimplifier, ratio: Math.min(1,limit/triangles), error: lod ? .13 : .045});
        // Some isolated leaf cards cannot collapse without changing topology. Keep whole sampled triangles.
        if (copy.getIndices().getCount() / 3 > limit * 1.12) {
          const data = copy.getIndices().getArray(), count = data.length / 3, chosen = [];
          for (let i=0; i<limit; i++) {
            const t=Math.floor((i+.5)*count/limit)*3;
            chosen.push(data[t],data[t+1],data[t+2]);
          }
          copy.setIndices(out.createAccessor().setType('SCALAR').setArray(Uint16Array.from(chosen)));
        }
        m.addPrimitive(copy);
      }
      scene.addChild(out.createNode(name + '_' + lod).setMesh(m));
      console.log(name, lod, m.listPrimitives().reduce((n,p)=>n+p.getIndices().getCount()/3,0));
    }
    base.dispose();
  }
  for (const child of out.getRoot().listScenes()) if (child !== scene) child.dispose();
  await out.transform(prune(), weld(), dedup());
  out.createExtension(KHRTextureBasisu).setRequired(true);
  let texId = 0;
  const processed = new Set();
  for (const m of out.getRoot().listMaterials()) {
    const shrub = m.getName() === 'shrub_04';
    if (m.getAlphaMode() === 'BLEND') m.setAlphaMode('MASK').setAlphaCutoff(.36);
    m.setMetallicFactor(0).setDoubleSided(true);
    if (!shrub) {
      m.setNormalTexture(null).setMetallicRoughnessTexture(null).setRoughnessFactor(.86);
    }
    for (const [t, colour, size] of [[m.getBaseColorTexture(),true,shrub?1024:512],
      [m.getNormalTexture(),false,512], [m.getMetallicRoughnessTexture(),false,512]]) {
      if (!t || processed.has(t)) continue;
      processed.add(t);
      const input=path.join(temp,'input.png'), packed=path.join(temp,`plant-${texId++}.ktx2`);
      if (colour && m.getAlphaMode()==='MASK' && (await sharp(t.getImage()).metadata()).hasAlpha) {
        await resizeCutout(t.getImage(),size,input);
      } else {
        await sharp(t.getImage()).resize({width:size,height:size,fit:'inside',withoutEnlargement:true}).png().toFile(input);
      }
      const flags = colour ? ['-q','240','-srgb'] : ['-linear','-uastc','-uastc_level','2','-uastc_rdo_l','1.1'];
      execFileSync(basisu, ['-ktx2','-mipmap','-mip_clamp','-output_file',packed,...flags,input]);
      t.setImage(fs.readFileSync(packed)).setMimeType('image/ktx2').setURI(path.basename(packed));
    }
  }
  await out.transform(prune(), dedup(), reorder({encoder: MeshoptEncoder,target:'performance'}), quantize({pattern:/^(NORMAL|TANGENT)$/}));
  out.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:'filter'});
  const buffer = out.createBuffer();
  for (const accessor of out.getRoot().listAccessors()) accessor.setBuffer(buffer);
  for (const bin of out.getRoot().listBuffers()) if (bin !== buffer) bin.dispose();
  await io.write(file('irkalla/u3/hubur-plants.glb'), out);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(),'hubur-plants-'));
build(temp).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(temp,{recursive:true,force:true}));
