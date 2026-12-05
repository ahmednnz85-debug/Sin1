/* Keep the uploaded files intact. Build the room's selected Meshopt/KTX2 meshes.
   NODE_PATH=/path/to/node_modules BASISU=/path/to/basisu node tools/u7-transit-assets.cjs */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {NodeIO} = require('@gltf-transform/core');
const {ALL_EXTENSIONS, EXTMeshoptCompression, KHRTextureBasisu} = require('@gltf-transform/extensions');
const {prune, simplify, reorder} = require('@gltf-transform/functions');
const draco = require('draco3dgltf');
const sharp = require('sharp');
const P = 'assets/irkalla/u7';
const basis = process.env.BASISU || 'basisu';

async function main(tmp) {
  const {MeshoptEncoder: encoder, MeshoptDecoder: decoder, MeshoptSimplifier: simplifier} =
    await import(require.resolve('meshoptimizer'));
  await Promise.all([encoder.ready, decoder.ready, simplifier.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco.createDecoderModule(), 'meshopt.decoder': decoder, 'meshopt.encoder': encoder
  });
  async function finalize(doc, file, ratio, error) {
    await doc.transform(prune({keepLeaves:false,keepAttributes:true}), simplify({simplifier,ratio,error,lockBorder:true}), reorder({encoder}));
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:'filter'});
    await io.write(path.join(P,file),doc);
    console.log(file,doc.getRoot().listMeshes().reduce((n,m)=>n+m.listPrimitives().reduce((k,p)=>k+p.getIndices().getCount()/3,0),0),'triangles');
  }
  const machine = await io.read('assets/اله الانتقال.glb');
  const machineRoot = machine.getRoot(), material = machineRoot.listMaterials()[0];
  machineRoot.listNodes()[0].setName('Transit_Machine');
  const base = material.getBaseColorTexture();
  // A violet-only emission mask keeps the baked relief visible behind the moving arcs.
  const {data,info}=await sharp(base.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const glow=Buffer.alloc(data.length);
  for(let i=0;i<data.length;i+=3){
    const [r,g,b]=[data[i],data[i+1],data[i+2]];
    const violet=Math.min(1,Math.max(0,(b-g-12)/91))*Math.min(1,Math.max(0,(r-g+5)/46));
    glow[i]=r*violet;glow[i+1]=g*violet;glow[i+2]=b*violet;
  }
  const emission=machine.createTexture('Machine violet energy').setImage(await sharp(glow,{raw:info}).png().toBuffer()).setMimeType('image/png');
  material.setEmissiveTexture(emission).setEmissiveFactor([.75,.68,.92]);
  let i=0;
  for(const texture of machineRoot.listTextures()) {
    const file=path.join(tmp,`machine-${i++}`), colour=texture===base||texture===emission;
    await sharp(texture.getImage()).png().toFile(file+'.png');
    const flags=colour ? ['-srgb','-q','245'] : ['-linear','-uastc','-uastc_level','2'];
    execFileSync(basis,['-ktx2','-mipmap','-mip_clamp','-output_file',file+'.ktx2',...flags,file+'.png']);
    texture.setImage(fs.readFileSync(file+'.ktx2')).setMimeType('image/ktx2').setURI('');
  }
  machineRoot.listExtensionsUsed().filter(x=>['KHR_draco_mesh_compression','EXT_texture_webp'].includes(x.extensionName)).forEach(e=>e.dispose());
  machine.createExtension(KHRTextureBasisu).setRequired(true);
  await finalize(machine,'transit-machine.glb',.28,.0045);

  const furnitureFile = fs.readdirSync('assets').find(f=>f.endsWith('.glb') && f.includes('اثاث_قصر_غازير'));
  const furniture = await io.read(path.join('assets',furnitureFile));
  const keep = new Map([
    ['Relic_01_Lapis_Colonnade_Pillar','Transit_Column'],
    ['Relic_03_Violet_Flame_Brazier','Transit_Brazier'],
    ['Relic_05_Obelisk_Lion_West','Transit_Obelisk'],
    ['Relic_13_Amethyst_Sacrificial_Altar','Transit_Console']
  ]);
  const furnitureRoot=furniture.getRoot();
  for(const n of furnitureRoot.getDefaultScene().listChildren()) {
    const name=keep.get(n.getName());
    if(!name) {n.dispose();continue;}
    n.setName(name).setTranslation([0,0,0]);
    if(name==='Transit_Brazier') n.listChildren().find(child=>child.getName().endsWith('Violet_Flame')).dispose();
  }
  await finalize(furniture,'transit-furniture.glb',.45,.006);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'transit-mesh-'));
main(tmp).catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
