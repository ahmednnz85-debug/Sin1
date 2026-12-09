'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {createSimulation,FISH,FILES} = require('../abzu-aquatic.js');
const rooms=[
  {x:0,z:0,rx:7,rz:8,species:0,count:12,seed:2,depth:.6},
  {x:7,z:3,rx:7,rz:9,species:1,count:3,depth:1.15},
  {x:3,z:8,rx:8,rz:11,species:2,count:2,depth:1.8}
];
const floor=(x,z)=>-3.5 + .7*Math.sin(x*.16+z*.1);
const wall=(x,y,z,r)=>x>2-r && x<3+r && z<3+r && z>-3-r;
const rock={x:-2,z:-2,y:-3,top:-1.1,radius:1.1};
const scene=()=>createSimulation({habitats:rooms,bottom:floor,blocked:wall,rocks:[rock]});
const dt=1/24, view={x:0,z:0};
const angle=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));

test('authored habitats use all three asset species, not display geometry',()=>{
  assert.deepEqual(FILES,['assets/abzu/aquatic/fish.glb','assets/abzu/aquatic/rocks.glb']);
  const s=scene();assert.deepEqual(FISH.map((_,i)=>s.fish.filter(f=>f.species===i).length),[12,3,2]);
});
test('swept by seabed, architectural margin and rock volume, with bounded turns and readable changes in depth',()=>{
  const s=scene(), initial=s.fish.map(f=>({...f})), moved=[];
  let depthTravel=0, worstOverlap=1;
  for(let i=0;i<980;i++){
    const before=s.fish.map(f=>f.yaw);
    const old=s.fish.map(f=>f.y);
    const boat=i>330&&i<415?{x:-1,z:-2,yaw:.15,speed:5}:null;
    s.tick(dt,view,boat);
    for(const [j,f] of s.fish.entries()){
      assert.ok(s.open(f,f.x,f.y,f.z),'fish crossed surface, bed or solid');
      assert.ok(angle(before[j],f.yaw)<=f.spec.turn*dt*1.42+1e-6,'yaw snap');
      moved[j] = Math.max(moved[j]||0,Math.hypot(f.x-initial[j].x,f.z-initial[j].z));
      depthTravel += Math.abs(old[j]-f.y);
      for (let k=0;k<j;k++) {
        const o=s.fish[k];
        const min=(f.spec.radius*f.scale+o.spec.radius*o.scale)*.87;
        worstOverlap=Math.min(worstOverlap,Math.hypot(f.x-o.x,f.z-o.z,(f.y-o.y)*1.8)/min);
      }
    }
  }
  assert.ok(moved.filter(d=>d>3).length>=14);
  assert.ok(depthTravel>18);
  assert.ok(worstOverlap>.82,'body overlap: '+worstOverlap);
});
test('boat approach produces a fugitive response that decays without teleporting',()=>{
  const sx=createSimulation({habitats:[{...rooms[0],count:1}],bottom:()=>-4});
  const f=sx.fish[0], start={x:f.x,z:f.z};
  for(let n=0;n<30;n++)sx.tick(dt,view,{...start,speed:2.5,yaw:f.yaw});
  assert.ok(f.panic>.6);
  for(let n=0;n<240;n++)sx.tick(dt,view,null);
  assert.ok(f.panic<.04);
  assert.ok(Math.hypot(f.x-start.x,f.z-start.z)>1);
});
test('shallow pocket constrains life to permitted scale and unfocused habitat sleeps',()=>{
  const a=createSimulation({habitats:[{...rooms[0],count:8,scale:.83,depth:.38},{...rooms[2]}],bottom:()=>-.81,mobile:true});
  assert.equal(a.fish.length,8);
  assert.ok(a.fish.every(f=>f.species===0 && f.y<-.2 && f.y>-.66));
  const prev=a.fish.map(f=>[f.x,f.y,f.z]);
  assert.equal(a.tick(dt,{x:250,z:250},null),0);
  assert.deepEqual(a.fish.map(f=>[f.x,f.y,f.z]),prev);
  assert.equal(a.tick(dt,view,null),8);
  for (let n=0;n<500;n++) {
    a.tick(dt,view,n<100?{x:0,z:0,yaw:1,speed:4}:null);
    for (const f of a.fish) {
      const extent=f.scale*(f.spec.halfY + f.spec.tail*Math.abs(Math.sin(f.pitch)) + f.spec.radius*Math.abs(Math.sin(f.roll)));
      assert.ok(f.y+extent<-.025);
      assert.ok(f.y-extent>-.785);
    }
  }
});
test('mount caps crystal height without discarding the selected asset, culls far, and disposes both sources and batches',async()=>{
  const Q=require('node:path'), {pathToFileURL}=require('node:url');
  const X=await import(pathToFileURL(Q.join(process.env.THREE_DIR || Q.join(__dirname,'../vendor/three'),'build/three.module.js')));
  let disposed=0;
  class MockLoader {
    async loadAsync(file) {
      const a=new X.Group(), first=file.endsWith('fish.glb'), count=first?3:4;
      for(let i=0;i<count;i++)for(const suffix of ['', '_LOD1']){
        const g=new X.BoxGeometry(.9,.66,1), m=new X.MeshStandardMaterial();
        if(!first)g.translate(0,.33,0);
        for(const o of [g,m])o.addEventListener('dispose',()=>{disposed++;});
        const mesh=new X.Mesh(g,m);mesh.name='ABZU_'+(first?'Fish':'Rock')+i+suffix;a.add(mesh);
      }
      return {scene:a};
    }
  }
  const P=new X.Group(), {mount}=require('../abzu-aquatic.js'), F=await mount({...X,GLTFLoader:MockLoader},{
    parent:P,mobile:true,bottom:()=>-1.6,
    habitats:[{x:0,z:0,species:0,count:7,depth:.43,rx:4,rz:4}],
    rocks:[{x:1,z:0,kind:2,scale:1,maxHeight:.26}]
  });
  const r=F.snapshot().rockPositions[0];
  assert.ok(r.scale<.42 && r.top<-1.34);
  assert.equal(F.snapshot().fishVisible,7);
  assert.ok(F.group.children.filter(v=>v.visible).every(v=>v.material.depthWrite&&!v.material.transparent));
  F.update(.05,{x:180,z:180},null);
  assert.equal(F.snapshot().fishVisible,0);
  assert.equal(F.snapshot().rocksVisible,0);
  F.dispose();F.dispose();
  assert.equal(P.children.length,0);
  assert.equal(disposed,28);
});
