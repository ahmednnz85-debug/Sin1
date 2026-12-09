'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const S=require('../abzu-world.js'), A=require('../abzu-arrival.js'), L=require('../abzu-aquatic-layout.js');
let loaded;
const grid=()=>loaded||=S.buildGrid();
test('Abzu water dressing uses all seven approved pieces at authored shoals and reefs',async()=>{
  const g=await grid(), p=S.aquaticLayout(g);
  assert.deepEqual([...new Set(p.habitats.map(x=>x.species))].sort(),[0,1,2]);
  assert.deepEqual([...new Set(p.rocks.map(x=>x.kind))].sort(),[0,1,2,3]);
  assert.ok(p.rocks.length>=55 && p.rocks.length<=85);
  assert.ok(p.habitats.length>=28 && p.habitats.length<=36);
  assert.ok(p.habitats.reduce((n,h)=>n+h.count,0)<=185);
  for (const h of p.habitats) {
    assert.ok(!S.aquaticBlocked(g,h.x,-h.depth,h.z,.11),JSON.stringify(h));
    assert.ok(S.sampleGrid(g,h.x,h.z)<-.69);
  }
  for(const m of S.PLAN.moorings) {
    const near=(x,z)=>Math.hypot(x-m.b.cx,z-m.b.cz)<22;
    assert.ok(p.habitats.some(h=>near(h.x,h.z)),m.id+' ecology');
    assert.ok(p.rocks.some(h=>near(h.x,h.z)),m.id+' reef');
  }
});
test('stone templates lie under real water, do not enter boat berths and never change collision data',async()=>{
  const g=await grid(), collisions=S.PLAN.colliders.length, p=S.aquaticLayout(g);
  assert.equal(S.PLAN.colliders.length,collisions);
  for(const r of p.rocks) {
    assert.ok(L.clearBerths(S.PLAN.moorings,r.x,r.z,.32));
    const y=S.sampleGrid(g,r.x,r.z);
    assert.ok(y<-.64 && y+r.maxHeight<=-.115);
    assert.ok(!S.aquaticBlocked(g,r.x,y+.14,r.z,.08));
    if(y < -1.55) assert.ok(y+r.maxHeight<=-1.21);
  }
});
test('lakeside body probes reject surface, bed and Abzu architecture',async()=>{
  const g=await grid(), p=A.W(33.4,53.8), q=A.W(0,50), bed=S.sampleGrid(g,...p);
  assert.equal(S.aquaticBlocked(g,p[0],-.38,p[1],.13),false);
  assert.equal(S.aquaticBlocked(g,p[0],-.10,p[1],.13),true);
  assert.equal(S.aquaticBlocked(g,p[0],bed+.02,p[1],.13),true);
  assert.equal(S.aquaticBlocked(g,q[0],-.4,q[1],.13),true);
});
