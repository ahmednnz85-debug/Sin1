'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const A=require('../abzu-world');
const F=require('../abzu-f3-sculpt');

test('F3 is a local, deterministic art layer; bank and lake shoulder leave reserved routes clear',async()=>{
  const grid=await A.buildGrid(), original=grid.h.slice(), f=A.REGIONS.A6.falls.find(r=>r.id==='F3');
  const sample=(x,z)=>A.sampleGrid(grid,x,z);
  const walk=(x,z)=>A.walkable(grid,x,z);
  const water=(x,z)=>grid.zone[A.nodeOf(x,z)]===A.ZONE.water;
  const visual=A.mountainLayout(grid).relief.sample;
  const data=F.shape(f,sample,walk,visual,water);
  assert.equal(data.length,3);
  assert.deepEqual(data,F.shape(f,sample,walk,visual,water));
  assert.deepEqual(grid.h,original);
  for(const mesh of data){
    assert.ok(mesh.pos.every(Number.isFinite));
    const n=mesh.pos.length/3;
    assert.equal(mesh.clad.length,n*4);
    assert.ok(mesh.idx.length/3>1300 && mesh.idx.length/3<(mesh.side===0?3100:2200));
    assert.ok(mesh.idx.every(i=>i>=0&&i<n));
    let exposed=0;
    for(let i=0;i<mesh.idx.length;i+=3){
      const p=mesh.idx.slice(i,i+3).map(j=>mesh.pos.slice(j*3,j*3+3));
      for(let a=0;a<=5;a++)for(let b=0;b<=5-a;b++){
        const [x,y,z]=p[0].map((v,k)=>(a*v+b*p[1][k]+(5-a-b)*p[2][k])/5);
        const clearance=y-sample(x,z);
        if(walk(x,z))assert.ok(clearance<=.05001);
        if(water(x,z))assert.ok(clearance<=.12001);
        if(y>visual(x,z)+.3)exposed++;
      }
    }
    assert.ok(exposed>400,'each bank should expose more than a thin line');
  }
  assert.equal(F.recess(f,...f.top),0);
  assert.equal(F.recess(f,...f.bottom),0);
  assert.equal(F.recess(f,0,0),0);
  assert.deepEqual(F.shape(A.REGIONS.A6.falls.find(r=>r.id==='F1'),sample,walk),[]);
  for(const route of [[-119,-149],[-145,-176],[-154,-122],[-133,-175],[-140,-159]]) {
    assert.equal(A.blocked(grid,...route,...route,sample(...route)),null);
  }
});

test('the F3 crown has three closed, buried masses and a local crest cut',async()=>{
  const g=await A.buildGrid(), relief=A.mountainLayout(g).relief;
  const h0=g.h.slice(), sample=(x,z)=>A.sampleGrid(g,x,z), walk=(x,z)=>A.walkable(g,x,z);
  const water=(x,z)=>g.zone[A.nodeOf(x,z)]===A.ZONE.water;
  const rim=F.crown(sample,walk,relief.sample,water);
  const n=rim.pos.length/3, edges=new Map(), parent=Array.from({length:n},(_,k)=>k);
  const root=i=>i===parent[i]?i:(parent[i]=root(parent[i]));
  assert.ok(rim.idx.length/3>=960&&rim.idx.length/3<=1100);
  for(let i=0;i<rim.idx.length;i+=3){
    const ids=rim.idx.slice(i,i+3), p=ids.map(j=>rim.pos.slice(j*3,j*3+3));
    for(let t=0;t<3;t++){
      const a=ids[t], b=ids[(t+1)%3], key=Math.min(a,b)+','+Math.max(a,b);
      parent[root(a)]=root(b);
      edges.set(key,(edges.get(key)||0)+1);
    }
    for(let a=0;a<=20;a++)for(let b=0;b<=20-a;b++){
      const [x,y,z]=p[0].map((v,k)=>(a*v+b*p[1][k]+(20-a-b)*p[2][k])/20);
      const delta=y-sample(x,z);
      if(walk(x,z))assert.ok(delta<=.05001);
      if(water(x,z))assert.ok(delta<=.12001);
    }
  }
  assert.ok([...edges.values()].every(x=>x===2),'all crown pieces must be closed');
  const depths=new Map();
  for(let i=0;i<n;i++){
    const [x,y,z]=rim.pos.slice(i*3,i*3+3),k=root(i);
    const q=depths.get(k)||[0,0], d=y-relief.sample(x,z);
    depths.set(k,[Math.min(d,q[0]),Math.max(d,q[1])]);
  }
  assert.equal(depths.size,3);
  for(const [buried,exposed] of depths.values())assert.ok(buried<-1.8&&exposed>6);
  assert.ok(F.crownRecess(-98,-184,39)>3);
  assert.equal(F.crownRecess(-98,-173,39),0);
  assert.equal(F.crownRecess(0,0,100),0);
  assert.deepEqual(g.h,h0);
});
