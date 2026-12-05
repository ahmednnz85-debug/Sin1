/* Extract the eight authored pieces, retaining their baked UVs.
   NODE_PATH=<gltf-transform, meshoptimizer, sharp> BASISU=<basisu> node tools/u7-throne-assets.cjs */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {NodeIO} = require('@gltf-transform/core');
const {ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu} = require('@gltf-transform/extensions');
const {dequantize, prune, simplify, reorder} = require('@gltf-transform/functions');
const sharp = require('sharp');

// Non-overlapping regions in an orthographic +X view of the uploaded sheet.
const pieces = {
  Throne: [148, 50, 460, 294],
  Column: [467, 61, 596, 394],
  LamassuLeft: [596, 64, 759, 373],
  LamassuRight: [764, 192, 898, 375],
  Brazier: [176, 317, 270, 510],
  Banner: [316, 294, 417, 520],
  Balustrade: [456, 396, 877, 514],
  Lintel: [268, 523, 770, 651]
};

async function build(tmp) {
  const {MeshoptDecoder: decoder, MeshoptEncoder: encoder, MeshoptSimplifier: simplifier} =
    await import(require.resolve('meshoptimizer'));
  await Promise.all([decoder.ready, encoder.ready, simplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({'meshopt.decoder': decoder, 'meshopt.encoder': encoder});
  const doc = await io.read('assets/assyria_ancient_set_compressed.glb');
  await doc.transform(dequantize());
  const root = doc.getRoot(), scene = root.getDefaultScene();
  const [source] = scene.listChildren();
  const [original] = source.getMesh().listPrimitives();
  const indices = original.getIndices().getArray();
  const pos = original.getAttribute('POSITION').getArray();
  const scale = source.getScale(), translation = source.getTranslation();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const position = (i, axis) => pos[3*i+axis]*scale[axis]+translation[axis];
  for (let i=0; i<pos.length/3; i++) for(let axis=0; axis<3; axis++) {
    const v=position(i,axis);
    min[axis]=Math.min(min[axis],v);
    max[axis]=Math.max(max[axis],v);
  }
  const center = min.map((v,i)=>(v+max[i])/2);
  const selections = Object.entries(pieces).map(([name,region])=>({name,region,faces:[]}));
  let ignored = 0, removedFlame = 0;
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i], b=indices[i+1], c=indices[i+2];
    const meanY=(position(a,1)+position(b,1)+position(c,1))/3;
    const meanZ=(position(a,2)+position(b,2)+position(c,2))/3;
    const x=525-(meanZ-center[2])*1050/1.8, y=350-(meanY-center[1])*700/1.2;
    const selection=selections.find(({region:[l,t,r,bottom]})=>x>=l&&x<r&&y>=t&&y<bottom);
    if (!selection) { ignored++; continue; }
    // The sheet has a baked neon flame. Preserve the cup and light it in-game.
    if ((selection.name==='Brazier'&&y<346) ||
        (selection.name==='Throne'&&(x<239||x>374)&&y<162)) {
      removedFlame++;continue;
    }
    selection.faces.push(a,b,c);
  }
  if (ignored > indices.length/3*.005) throw Error('The source sheet layout changed: '+ignored+' unassigned triangles');
  const buffer = doc.createBuffer('Throne Hall geometry');
  for (const {name,faces} of selections) {
    if (!faces.length) throw Error('Missing authored piece: '+name);
    const lookup=new Map(), vertices=[];
    const localIndices=Uint32Array.from(faces,i=>{
      if(!lookup.has(i)){lookup.set(i,vertices.length);vertices.push(i);}
      return lookup.get(i);
    });
    const primitive = doc.createPrimitive().setMaterial(original.getMaterial()).setIndices(
      doc.createAccessor().setType('SCALAR').setArray(localIndices).setBuffer(buffer));
    for (const semantic of original.listSemantics()) {
      const from=original.getAttribute(semantic), input=from.getArray(), stride=from.getElementSize();
      const output=new input.constructor(vertices.length*stride);
      for (let i=0;i<vertices.length;i++) {
        const n=vertices[i], j=i*stride, k=n*stride;
        if (semantic==='POSITION') {
          output[j]=position(n,2);output[j+1]=position(n,1);output[j+2]=-position(n,0);
        } else if (semantic==='NORMAL' || semantic==='TANGENT') {
          output[j]=input[k+2];output[j+1]=input[k+1];output[j+2]=-input[k];
          if(stride===4)output[j+3]=input[k+3];
        } else for(let v=0;v<stride;v++) output[j+v]=input[k+v];
      }
      primitive.setAttribute(semantic,doc.createAccessor().setType(from.getType()).setArray(output)
        .setNormalized(from.getNormalized()).setBuffer(buffer));
    }
    const mesh=doc.createMesh(name).addPrimitive(primitive);
    scene.addChild(doc.createNode(name).setMesh(mesh));
  }
  source.dispose();
  await doc.transform(prune({keepAttributes:true}),simplify({simplifier,ratio:.105,error:.0045}),reorder({encoder}));
  const colour=root.listMaterials()[0].getBaseColorTexture();
  const basis=process.env.BASISU||'basisu';
  for(const [i,tex] of root.listTextures().entries()){
    const png=path.join(tmp,i+'.png'),out=path.join(tmp,i+'.ktx2');
    await sharp(tex.getImage()).png().toFile(png);
    const flags=tex===colour?['-srgb','-q','235']:['-linear','-uastc','-uastc_level','2'];
    execFileSync(basis,['-ktx2','-mipmap','-mip_clamp','-output_file',out,...flags,png],{stdio:'ignore'});
    tex.setImage(fs.readFileSync(out)).setMimeType('image/ktx2').setURI('');
  }
  root.listExtensionsUsed().filter(ext=>ext.extensionName==='EXT_texture_webp').forEach(ext=>ext.dispose());
  doc.createExtension(KHRTextureBasisu).setRequired(true);
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:'filter'});
  await io.write('assets/irkalla/u7/throne-architecture.glb',doc);
  for(const mesh of root.listMeshes()) console.log(mesh.getName(),mesh.listPrimitives()[0].getIndices().getCount()/3);
  console.log('unassigned triangles',ignored,'removed baked flame triangles',removedFlame);
}

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sin-throne-assets-'));
build(tmp).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
