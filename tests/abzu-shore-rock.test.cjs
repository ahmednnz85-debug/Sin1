'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const A=require('../abzu-world.js');
const S=require('../abzu-shore-rock.js');

test('Abzu lake bedrock is distinct, rooted beneath the render cut, and outside authored boat and walk routes',async()=>{
  const grid=await A.buildGrid(), h0=grid.h.slice(), before=A.mountainLayout(grid).relief;
  const sample=before.sample, zone=(x,z)=>grid.zone[A.nodeOf(x,z)];
  const dry=(x,z)=>zone(x,z)===A.ZONE.barrier&&!A.walkable(grid,x,z);
  const allowed=(x,z)=>dry(x,z)&&A.PLAN.moorings.every(m=>Math.hypot(x-m.root[0],z-m.root[1])>16);
  const rock=S.plan({outer:A.WATER.outer,sample,isWater:(x,z)=>zone(x,z)===A.ZONE.water,isDry:dry,shoreAllowed:allowed});
  assert.ok(rock.strips.length>=25&&rock.strips.length<=34);
  assert.ok(rock.patches.length>55);
  assert.ok(new Set(rock.strips.map(s=>s.id)).size>=5);
  assert.equal(new Set(rock.strips.map(s=>s.pos.map(x=>x.toFixed(2)).join(','))).size,rock.strips.length);
  let toes=0, joints=0;
  for(const s of rock.strips){
    const cols=s.profile.length;
    assert.ok(s.idx.every(i=>i>=0&&i<s.pos.length/3));
    for(let i=0;i<s.rows.length;i++){
      const a=s.limits[i][0],b=s.limits[i][cols-1];
      const base=[a[0],a[2]], cap=[b[0],b[2]];
      const sub=allowed(...base)?Math.max(-2.35,sample(...base)-S.recess(s,...base)):sample(...base);
      assert.ok(a[1]<sub+.15,'seated rock toe');
      assert.ok(b[1]<=sample(...cap)+.10,'seated crest against original slope');
      toes++;
      for(const p of s.limits[i]){
        if(A.walkable(grid,p[0],p[2])||zone(p[0],p[2])===A.ZONE.water)
          assert.ok(p[1]<=sample(p[0],p[2])+.08);
      }
    }
    for(const q of rock.patches.filter(p=>p.kind==='ivy')){
      const hit=q.project(q.x,q.y-.8,q.z);
      if(hit&&Math.hypot(hit[0]-q.x,hit[2]-q.z)<3)joints++;
    }
  }
  assert.ok(toes>600&&joints>70);
  assert.deepEqual(grid.h,h0,'visual bedrock cannot move lakebed collision');
  const scout=A.rangeLandscape(grid,A.mountainLayout(grid).relief);
  assert.equal(scout.data.length,27);
  const n=scout.data.map(b=>{
    const p=b.pos.slice(9,12);
    return S.regionalFace(b,p[0],p[1]+3,p[2],1,0);
  }).filter(Boolean);
  assert.ok(n.length>=15,'regional ledge projection must hit physical faces');
});
