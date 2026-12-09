'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const W=require('../abzu-world.js');
const R=require('../abzu-range-sculpt.js');

test('each authored Abzu landform has an individual closed mesh and a rooted forest pocket',async()=>{
  const g=await W.buildGrid(), original=g.h.slice(), coverage=g.walk.slice(), boundary=g.zone.slice();
  const base=W.mountainLayout(g).relief;
  const before=base.height.slice();
  const result=W.rangeLandscape(g,base);
  assert.deepEqual(result.omitted,[]);
  assert.equal(result.data.length,R.SITES.length);
  assert.deepEqual(g.h,original);
  assert.deepEqual(g.walk,coverage);
  assert.deepEqual(g.zone,boundary);
  assert.ok(result.stats.nodes>=10000&&result.stats.up>10&&result.stats.down<-9);
  for(let k=0;k<g.h.length;k++){
    if(g.walk[k]||g.reserved[k]||g.zone[k]===W.ZONE.water)assert.equal(base.height[k],before[k]);
    assert.ok(Number.isFinite(base.height[k]));
  }
  for(const d of result.data){
    assert.ok(result.shrubs.some(s=>s[6]===d.id)||result.trees.some(t=>t.landform===d.id),'forest pocket for '+d.id);
    const y=d.pos.filter((_,i)=>i%3===1);
    assert.ok(Math.max(...y)-Math.min(...y)>19);
    assert.ok(d.clad.length===y.length*4);
    const edges=new Map();
    for(let j=0;j<d.idx.length;j+=3){
      const t=d.idx.slice(j,j+3), coords=t.map(n=>d.pos.slice(n*3,n*3+3));
      for(let e=0;e<3;e++){
        const a=t[e],b=t[(e+1)%3],key=Math.min(a,b)+':'+Math.max(a,b);
        edges.set(key,(edges.get(key)||0)+1);
      }
      for(let a=0;a<=12;a++)for(let b=0;b<=12-a;b++){
        const [x,y,z]=coords[0].map((v,k)=>(a*v+b*coords[1][k]+(12-a-b)*coords[2][k])/12);
        const k=W.nodeOf(x,z);
        if(g.walk[k]||g.zone[k]===W.ZONE.water)
          assert.ok(y<W.sampleGrid(g,x,z)+.06,d.id+' intersects a protected route');
      }
    }
    assert.ok([...edges.values()].every(n=>n===2),d.id+' must be closed');
  }
  assert.equal(new Set(result.data.map(d=>{
    const ys=d.pos.filter((_,i)=>i%3===1);
    const min=Math.min(...ys),span=Math.max(...ys)-min;
    return ys.map(y=>((y-min)/span).toFixed(3)).join(',');
  })).size,R.SITES.length);
  for(const [x,y,z] of result.shrubs){
    assert.ok(!W.walkable(g,x,z)&&g.zone[W.nodeOf(x,z)]!==W.ZONE.water);
    const top=Math.max(base.sample(x,z),...result.data.filter(b=>Math.hypot(x-b.origin[0],z-b.origin[1])<b.bound).map(b=>R.cast(b,x,z)));
    assert.ok(top-y>=.18&&top-y<2.9,'root must be below a surface seat');
  }
  assert.ok(result.trees.length>=12&&result.shrubs.length>=45);
});
