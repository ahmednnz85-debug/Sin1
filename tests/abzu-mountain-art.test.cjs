'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const W=require('../abzu-world.js');
const M=require('../abzu-mountain-art.js');

test('Abzu mountain shaping is repeatable, keeps the collision height field and all protected nodes intact',async()=>{
  const g=await W.buildGrid(), original=g.h.slice();
  const {relief,plan}=W.mountainLayout(g);
  assert.deepEqual(g.h,original);
  assert.ok(relief.stats.points>15000 && relief.stats.deepest <= -5 && relief.stats.highest >= 4);
  assert.ok(relief.stats.deepest>=-10 && relief.stats.highest<=8);
  for(let k=0;k<g.h.length;k++){
    assert.ok(Number.isFinite(relief.height[k]));
    if(g.walk[k] || g.reserved[k] || g.zone[k]===W.ZONE.water)assert.equal(relief.height[k],g.h[k]);
  }
  assert.deepEqual(W.mountainLayout(g).plan,plan);
  assert.ok(plan.rocks.length>=55 && plan.rocks.length<=80);
  assert.ok(plan.trees.length>=48 && plan.trees.length<=105);
  assert.ok(plan.rocks.some(r=>r.x < -300 && r.z > 65)); // beach arc
  assert.ok(plan.rocks.some(r=>r.x > 295 && r.z > 0));   // city shoulders
  assert.ok(plan.rocks.some(r=>r.x < -300 && r.z < -100)); // falls
  assert.ok(plan.rocks.some(r=>r.z < -395 && r.x > 200)); // temple vista
  assert.ok(plan.rocks.some(r=>r.z < -295 && Math.abs(r.x) < 110)); // ridge
  for(const t of plan.trees){
    assert.ok(/^M1_Tree[123]$/.test(t.piece));
    assert.ok(t.y<relief.sample(t.x,t.z));
    assert.ok(g.zone[W.nodeOf(t.x,t.z)]===W.ZONE.barrier);
  }
});
test('mountains reference verified existing Meshopt/KTX2 scans, each with four LODs',()=>{
  const meta=JSON.parse(fs.readFileSync(path.join(__dirname,'../assets/irkalla/u2/kit/kit.json')));
  for(const file of M.FILES){
    const entry=meta.assets.find(x=>file.endsWith('/'+x.name+'.glb'));
    assert.match(entry.licence,/CC0.*Poly Haven/);
    const b=fs.readFileSync(path.join(__dirname,'..',file)),j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
    assert.ok(j.extensionsUsed.includes('EXT_meshopt_compression'));
    assert.ok(j.extensionsUsed.includes('KHR_texture_basisu'));
    for(let lv=0;lv<4;lv++)assert.ok(j.nodes.some(x=>x.name?.endsWith('_LOD'+lv)));
  }
});
