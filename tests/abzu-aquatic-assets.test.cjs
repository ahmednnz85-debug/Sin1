'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const M = require('../vendor/meshopt_decoder.js');
const dir = path.resolve(__dirname, '..', 'assets', 'abzu', 'aquatic');
const read = n => fs.readFileSync(path.join(dir, n));

function parse(file) {
  const bin = read(file), h = bin.readUInt32LE(12);
  assert.equal(bin.readUInt32LE(0), 0x46546c67);
  assert.equal(bin.readUInt32LE(8), bin.length);
  return { json: JSON.parse(bin.subarray(20,20+h)), bytes: bin.subarray(28+h), size: bin.length };
}
function decode({json,bytes}, id, channels) {
  const a=json.accessors[id], v=json.bufferViews[a.bufferView], ext=v.extensions?.EXT_meshopt_compression;
  assert.ok(ext,'attribute stays Meshopt-compressed');
  const view=new Uint8Array(v.byteLength), start=ext.byteOffset||0;
  M.decodeGltfBuffer(view,ext.count,ext.byteStride,bytes.subarray(start,start+ext.byteLength),ext.mode,ext.filter);
  const d=new DataView(view.buffer);
  const [getter,size,div] = {
    5120:['getInt8',1,127], 5121:['getUint8',1,255], 5122:['getInt16',2,32767],
    5123:['getUint16',2,65535], 5125:['getUint32',4,4294967295], 5126:['getFloat32',4,1]
  }[a.componentType];
  return Array.from({length:a.count},(_,i)=>Array.from({length:channels},(_,k)=>{
    const n=d[getter](i*ext.byteStride+(a.byteOffset||0)+k*size,true);
    return a.normalized ? Math.max(-1,n/div) : n;
  }));
}

test('exact original fish and rock counts, separately named and valid decoded Meshopt LODs', async () => {
  await M.ready;
  const profiles = [
    { file:'fish.glb', base:'ABZU_Fish', span:[.65,1.15,1.85], height:[.29,.71,.963], maxBytes:1300000 },
    { file:'rocks.glb', base:'ABZU_Rock', span:[.94,1.17,.98,1.22], height:[.43,.633,.484,.632], maxBytes:1700000 }
  ];
  for (const p of profiles) {
    const pack=parse(p.file), {json:j,size}=pack;
    assert.ok(size < p.maxBytes, p.file+' mobile package budget');
    assert.ok(j.extensionsRequired.includes('EXT_meshopt_compression'));
    assert.ok(j.extensionsRequired.includes('KHR_mesh_quantization'));
    assert.equal(j.nodes.length,p.span.length * 2);
    assert.equal(j.materials.length,1, 'reuse one original material atlas');
    assert.equal(j.images.length,3,'base, normal, metallic/roughness retained');
    assert.ok(j.images.every(i=>i.mimeType==='image/jpeg'),'compatible texture encoding');
    assert.ok(j.materials[0].normalTexture);
    for (let k=0;k<p.span.length;k++) {
      const levels=[];
      for (const suffix of ['','_LOD1']) {
        const name=p.base+k+suffix, n=j.nodes.find(n=>n.name===name);
        assert.ok(n, name);
        assert.ok(!n.rotation&&!n.scale&&!n.translation&&!n.matrix, name+' transform baked into geometry');
        const prim=j.meshes[n.mesh].primitives[0];
        const positions=decode(pack,prim.attributes.POSITION,3), normal=decode(pack,prim.attributes.NORMAL,3);
        const texcoord=decode(pack,prim.attributes.TEXCOORD_0,2), tangent=decode(pack,prim.attributes.TANGENT,4);
        const indices=decode(pack,prim.indices,1), cap=p.base.endsWith('Fish')?6500:3800;
        assert.ok(indices.length % 3 === 0 && indices.length / 3 > 500 && indices.length / 3 <= cap, name+' triangle budget');
        assert.ok(indices.every(([i])=>Number.isInteger(i)&&i>=0&&i<positions.length));
        assert.ok(positions.every(v=>v.every(Number.isFinite))&&texcoord.every(v=>v.every(Number.isFinite)));
        assert.ok(normal.every(v=>Math.abs(Math.hypot(...v)-1)<.075), name+' valid normalized normals');
        assert.ok(tangent.every(v=>Math.abs(Math.hypot(...v.slice(0,3))-1)<.075&&Math.abs(Math.abs(v[3])-1)<.03), name+' authored tangent handedness');
        const mn=[Infinity,Infinity,Infinity],mx=[-Infinity,-Infinity,-Infinity];
        for(const v of positions)for(let a=0;a<3;a++){mn[a]=Math.min(mn[a],v[a]);mx[a]=Math.max(mx[a],v[a]);}
        const spans=mx.map((v,a)=>v-mn[a]);
        if(p.base.endsWith('Fish')){
          assert.ok(mn[2]<0 && mx[2]>0 && Math.abs(spans[2]-p.span[k])<.035, name+' +Z head and longitudinal extent');
          assert.ok(mn[1]<0&&mx[1]>0&&Math.abs(spans[1]-p.height[k])<.035, name+' centered body height');
          assert.ok(Math.abs(mx[2]/spans[2]-[.39,.36,.30][k])<.03, name+' pivot stays over body rather than fins');
        }else {
          assert.ok(Math.abs(mn[1])<1e-5&&Math.abs(spans[1]-p.height[k])<.035, name+' real base sits on Y=0');
          assert.ok(Math.abs(Math.max(spans[0],spans[2])-p.span[k])<.055, name+' bed footprint');
          assert.ok(Math.abs(mn[0]+mx[0])<.05&&Math.abs(mn[2]+mx[2])<.05, name+' rock centered horizontally');
        }
        levels.push(indices.length);
      }
      assert.ok(levels[1] <= levels[0]*.5, 'far actually reduces mesh cost');
    }
  }
});
