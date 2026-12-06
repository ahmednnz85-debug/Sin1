'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const api=require('../tools/abzu-a1-ecosystem.cjs');
const world=require('../abzu-world.js');
const check=function check(api,region,dock,assert){
  const sample=(x,z)=>({height:1.8+.002*(x+250),slope:.12,waterDistance:Math.max(0,10+(z-340)*.3),reserved:x>-210&&x<-205,walkable:true});
  const args={region,dock,sample,heroAnchors:[{id:'hero-west',x:-245,z:367,radius:4},{id:'hero-on-path',x:region.path[0][0],z:region.path[0][1],radius:4}]};
  const a=api.buildPlacementPlan(args),b=api.buildPlacementPlan(args);
  assert(JSON.stringify(a)===JSON.stringify(b),'determinism');
  assert(a.placements.length>100,'nonempty distribution');
  assert(a.rejectedHeroes.includes('hero-on-path'),'invalid hero rejected');
  assert(new Set(a.placements.map(p=>p.id)).size===a.placements.length,'unique ids');
  for(const p of a.placements){assert(Number.isFinite(p.y)&&p.y===sample(p.x,p.z).height,'ground sampled');assert(!sample(p.x,p.z).reserved,'reserved exclusion');assert(p.chunk[0]===Math.floor(p.x/24),'chunk assignment');if(p.surfaceWeights)assert(p.surfaceWeights.every(v=>v>=0)&&Math.abs(p.surfaceWeights.reduce((x,y)=>x+y,0)-1)<1e-9,'normalised terrain weights');}
  const solid=a.placements.filter(p=>p.guild==='solid');for(let i=0;i<solid.length;i++)for(let j=i+1;j<solid.length;j++)assert(Math.hypot(solid[i].x-solid[j].x,solid[i].z-solid[j].z)>=solid[i].radius+solid[j].radius+.35,'solid spacing');
  assert(api.buildPlacementPlan({...args,sample:()=>({height:2,slope:0,waterDistance:10,reserved:true,walkable:true})}).placements.length===0,'all reserved exclusion');
  assert(api.buildPlacementPlan({...args,sample:()=>({height:2,slope:0,waterDistance:10,reserved:false,walkable:false})}).placements.length===0,'nonwalkable exclusion');
  assert(JSON.stringify(a)!==JSON.stringify(api.buildPlacementPlan({...args,seed:7})),'seed variation');
  assert(api.weights({pathDistance:0,slope:1,moisture:1,canopy:1,variation:.5})[1]===1,'path priority');
  return {count:a.placements.length,heroes:a.placements.filter(x=>x.kind==='heroTree').length,rejected:a.rejectedHeroes,solid:solid.length};
};
test('A1 deterministic placement with approved geometry and synthetic terrain',()=>{check(api,world.REGIONS.A1,world.DOCKS.find(d=>d.area==='A1'),(v,m)=>assert.ok(v,m));});
