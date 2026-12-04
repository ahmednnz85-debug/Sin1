/* Bake the photographed palace into the entrance frame and separate the door
   reliefs without baking or replacing the source texture atlas.
   NODE_PATH=… node tools/u7-ganzir-exterior.cjs
   Requires @gltf-transform/core, @gltf-transform/extensions, draco3dgltf, meshoptimizer. */
'use strict';
const fs = require('node:fs');
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS, EXTMeshoptCompression } = require('@gltf-transform/extensions');
const draco = require('draco3dgltf');

const SOURCE = 'assets/قصر غانزير.glb';
const OUTPUT = 'assets/irkalla/u7/ganzir.glb';
const SCALE = 1.5;
const SILL = [0.92,-13.50,.025]; // source metres: façade viewed from source +X
const LEAF = 3.5;
const channels = ['POSITION','NORMAL','TEXCOORD_0'];

function clip(poly, axis, threshold, greater) {
  const out = [];
  const inside = v => greater ? v[axis]>=threshold : v[axis]<=threshold;
  for (let i=0;i<poly.length;i++) {
    const a=poly[i], b=poly[(i+1)%poly.length], from=inside(a), to=inside(b);
    if (from) out.push(a);
    if (from!==to) {
      const t=(threshold-a[axis])/(b[axis]-a[axis]);
      const q=a.map((v,j)=>v+(b[j]-v)*t);
      q[axis]=threshold;
      out.push(q);
    }
  }
  return out;
}
function pack() {
  const data = [[],[],[]], ix=[], visited = new Map();
  function index(q) {
    const key=q.map(n=>Math.round(n*1e6)).join(',');
    const known=visited.get(key);
    if (known!==undefined) return known;
    const k=data[0].length/3;
    visited.set(key,k);
    data[0].push(...q.slice(0,3)); data[1].push(...q.slice(3,6)); data[2].push(...q.slice(6,8));
    return k;
  }
  function add(poly) {
    if (poly.length<3) return;
    const a=index(poly[0]);
    for (let k=1;k<poly.length-1;k++) {
      const b=index(poly[k]), c=index(poly[k+1]);
      if (a!==b && a!==c && b!==c) ix.push(a,b,c);
    }
  }
  return { data,ix,add };
}

(async()=>{
  const { MeshoptEncoder, MeshoptSimplifier } = await import(require.resolve('meshoptimizer'));
  await Promise.all([MeshoptEncoder.ready,MeshoptSimplifier.ready]);
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder':await draco.createDecoderModule(),'meshopt.encoder':MeshoptEncoder
  });
  const doc=await io.read(SOURCE), root=doc.getRoot(), node=root.listNodes()[0];
  const prim=node.getMesh().listPrimitives()[0], material=prim.getMaterial();
  const [positions,normals,uvs]=channels.map(name=>prim.getAttribute(name).getArray());
  const indices=prim.getIndices().getArray();
  const [,qy]=node.getRotation(), [, , , qw]=node.getRotation(), cos=1-2*qy*qy, sin=2*qy*qw;
  const [sx,sy,sz]=node.getScale();
  const all=new Array(positions.length/3);
  for (let i=0;i<all.length;i++) {
    const p=i*3,t=i*2;
    const x=positions[p]*sx*cos+positions[p+2]*sz*sin, z=positions[p+2]*sz*cos-positions[p]*sx*sin;
    all[i]=[(z-SILL[2])*SCALE,(positions[p+1]*sy-SILL[1])*SCALE,(SILL[0]-x)*SCALE,
      normals[p+2]*cos-normals[p]*sin,normals[p+1],-normals[p]*cos-normals[p+2]*sin,uvs[t],uvs[t+1]];
  }
  const shell=pack(), left=pack(), right=pack();
  // The jamb is 2.4 m ahead of the sculpted leaf. Carve the leaf alone out of
  // the single baked mesh, retaining every triangle fragment around its outline.
  const planes=[[0,-LEAF,true],[0,LEAF,false],[1,-.025,true],[1,16.6,false],[2,-.34,true],[2,1.0,false]];
  for (let i=0;i<indices.length;i+=3) {
    let poly=[all[indices[i]],all[indices[i+1]],all[indices[i+2]]];
    if (planes.some(([axis,t,gt])=>poly.every(p=>gt?p[axis]<t:p[axis]>t))) { shell.add(poly); continue; }
    for (const [axis,threshold,greater] of planes) {
      shell.add(clip(poly,axis,threshold,!greater));
      poly=clip(poly,axis,threshold,greater);
      if (poly.length<3) break;
    }
    left.add(clip(poly,0,0,false));
    right.add(clip(poly,0,0,true));
  }
  const oldMesh=node.getMesh(), oldPrimitives=oldMesh.listPrimitives(), oldAccessors=root.listAccessors().slice();
  const scene=root.getDefaultScene(), buffer=root.listBuffers()[0];
  node.dispose(); oldMesh.dispose(); oldPrimitives.forEach(p=>p.dispose()); oldAccessors.forEach(a=>a.dispose());
  root.listExtensionsUsed().filter(e=>e.extensionName==='KHR_draco_mesh_compression').forEach(e=>e.dispose());
  const panels=material.clone().setDoubleSided(true).setName('Ganzir door relief');
  for (const [name,piece,pivot,mat] of [
    ['U7_AuthoredShell',shell,0,material],
    ['U7_Entrance_Door_Left',left,-LEAF,panels],
    ['U7_Entrance_Door_Right',right,LEAF,panels]
  ]) {
    const [p,n,t]=piece.data.map(a=>new Float32Array(a));
    for (let i=0;i<p.length;i+=3) {
      p[i]-=pivot;
      const l=Math.hypot(n[i],n[i+1],n[i+2])||1;
      n[i]/=l; n[i+1]/=l; n[i+2]/=l;
    }
    let ix=new Uint32Array(piece.ix);
    if (piece===shell) {
      // Keep the UV/material seams and sculpted silhouette. The error target is
      // relative to the full palace footprint, and limits the reduction.
      [ix]=MeshoptSimplifier.simplify(ix,p,3,Math.floor(ix.length*.46/3)*3,.0011,['LockBorder']);
      const remap=MeshoptEncoder.reorderMesh(ix,true);
      const reordered=[p,n,t].map((a,i)=>{
        const stride=i===2?2:3, out=new Float32Array(remap[1]*stride);
        for(let k=0;k<remap[0].length;k++) if(remap[0][k]<remap[1]) {
          const off=remap[0][k]*stride;
          for(let j=0;j<stride;j++)out[off+j]=a[k*stride+j];
        }
        return out;
      });
      for (let j=0;j<3;j++) piece.data[j]=reordered[j];
    } else { piece.data=[p,n,t]; }
    const mesh=doc.createMesh(name), primitive=doc.createPrimitive().setMaterial(mat);
    primitive.setIndices(doc.createAccessor().setType('SCALAR').setBuffer(buffer)
      .setArray(piece.data[0].length/3>65535 ? ix : new Uint16Array(ix)));
    channels.forEach((key,i)=>primitive.setAttribute(key,doc.createAccessor().setType(i===2?'VEC2':'VEC3')
      .setBuffer(buffer).setArray(piece.data[i])));
    mesh.addPrimitive(primitive);
    scene.addChild(doc.createNode(name).setMesh(mesh).setTranslation([pivot,0,0]));
    console.log(name,piece.data[0].length/3,'vertices',ix.length/3,'triangles');
  }
  doc.createExtension(EXTMeshoptCompression).setRequired(true);
  fs.mkdirSync('assets/irkalla/u7',{recursive:true});
  await io.write(OUTPUT,doc);
})().catch(e=>{console.error(e);process.exitCode=1;});
