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
    assert.ok(mesh.idx.length/3>1300 && mesh.idx.length/3<2200);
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
