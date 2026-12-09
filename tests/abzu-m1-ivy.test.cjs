'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), { pathToFileURL }=require('node:url');
const A=require('../abzu-arrival.js'), Ivy=require('../abzu-m1-ivy.js');
const bytes=fs.readFileSync(path.join(__dirname,'..',Ivy.FILE));
const length=bytes.readUInt32LE(12), doc=JSON.parse(bytes.toString('utf8',20,20+length));
let T;
before(async()=>{ T=process.env.THREE_DIR ? await import(pathToFileURL(path.join(process.env.THREE_DIR,'build/three.module.js'))) : await import('three'); });
test('the original ivy silhouettes are shipped as a compact cutout atlas and five UV-mapped pieces',()=>{
  assert.deepEqual(doc.nodes.map(n=>n.name),Ivy.VARIANTS);
  assert.ok(bytes.length<800*1024);
  assert.equal(doc.materials[0].alphaMode,'MASK');
  const png=doc.bufferViews[doc.images[0].bufferView].byteOffset+28+length;
  assert.equal(bytes.readUInt32BE(png+16),1024); assert.equal(bytes.readUInt32BE(png+20),512);
  assert.equal(bytes[png+25],6,'retained RGBA transparency');
  assert.match(fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),/abzu-m1-ivy\.js.+\n.+abzu-world\.js/);
});
test('all ivy vertices contour the actual visible rock, keeping the reliefs and water paths clear',()=>{
  const scene=new T.Scene(), rock=A.build(T).get('cliff');
  function acc(k) {
    const a=doc.accessors[k], v=doc.bufferViews[a.bufferView];
    const size={VEC3:3,VEC2:2,SCALAR:1}[a.type];
    const fmt={5123:[2,'readUInt16LE',Uint16Array],5125:[4,'readUInt32LE',Uint32Array],5126:[4,'readFloatLE',Float32Array]}[a.componentType];
    const start=28+length+(v.byteOffset||0)+(a.byteOffset||0);
    return new T.BufferAttribute(fmt[2].from({length:a.count*size},(_,i)=>bytes[fmt[1]](start+i*fmt[0])),size);
  }
  const material=new T.MeshLambertMaterial({map:new T.Texture()});
  for(const n of doc.nodes) {
    const p=doc.meshes[n.mesh].primitives[0], g=new T.BufferGeometry();
    g.setAttribute('position',acc(p.attributes.POSITION)); g.setAttribute('uv',acc(p.attributes.TEXCOORD_0)); g.setIndex(acc(p.indices));
    const m=new T.Mesh(g,material); m.name=n.name; scene.add(m);
  }
  const ivy=Ivy.build(T,A,rock,{scene}), sample=Ivy.cliffSampler(A,rock);
  assert.ok(ivy.stats.patches>=32 && ivy.stats.batches<=12,JSON.stringify(ivy.stats));
  assert.ok(ivy.stats.triangles>1500 && ivy.stats.triangles<45000,JSON.stringify(ivy.stats));
  let count=0;
  for(const mesh of ivy.group.children) {
    const p=mesh.geometry.attributes.position;
    for(let j=0;j<p.count;j++) {
      const [u,v]=A.UV(p.getX(j),p.getZ(j)), y=p.getY(j), sg=Math.sign(u), hit=sample(sg,v,y);
      assert.ok(Ivy.safe(A,sg,v,y),'water and relief openings');
      assert.ok(Number.isFinite(hit),'surface hit');
      assert.ok((hit-u)*sg>=.025 && (hit-u)*sg<=.281,'leaf hugs rock');
      count++;
    }
  }
  assert.ok(count>2500);
  ivy.dispose();
});
