'use strict';
// U8: Ganzir transit machine activation and crossing (state machine, collision lane, beams).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const Transit = require('../irkalla-u7-transit.js');
const Activation = require('../irkalla-u8-transit-activation.js');

test('gate treads climb to the lower lip and the opening is bound to the machine state', () => {
  assert.equal(Transit.localSupport(0,8.6),.66);
  assert.equal(Transit.localSupport(0,10.0),1.58);
  assert.equal(Transit.localSupport(3,10.0),.40,'outside the lane the platform is unchanged');
  const shape=(cx,cz,hx,hz,y0,y1,yaw=0)=>({cx,cz,hx,hz,y0,y1,yaw});
  const boxes=Transit.hitVolumes(shape,0,0);
  const lane=(state)=>boxes.filter(b=>b.gate===state||!b.gate).some(b=>Math.abs(0-b.cx)<=b.hx&&Math.abs(Transit.GATE.plane-b.cz)<=b.hz&&b.y1>1.6);
  assert.equal(lane('sealed'),true,'the slab closes the ring before activation');
  assert.equal(lane('open'),false,'the lane through the surface is free after activation');
  assert.ok(boxes.some(b=>b.gate==='open'&&b.tag==='transit gate stopper'&&b.cz-b.hz>Transit.GATE.plane+.5));
});

test('activation runs once, four beams meet, control returns, the crossing fires once on the plane', async () => {
  const T = await import('../vendor/three/build/three.module.js');
  const room=new T.Group(); room.updateMatrixWorld(true);
  const gem=(x,y,z)=>({material:new T.MeshStandardMaterial(),box:new T.Box3(new T.Vector3(x-.2,y-.1,z-.2),new T.Vector3(x+.2,y,z+.2)),
    tip:new T.Vector3(x,y,z),centre:new T.Vector3(x,y-.05,z)});
  const anchors={room,gems:{altar:gem(-3.83,1.29,4.95),obelisks:[gem(-6.27,4.98,5.92),gem(6.27,4.98,5.92),gem(-5.79,3.8,8.83),gem(5.79,3.8,8.83)]},
    gate:{...Transit.GATE,centre:new T.Vector3(0,Transit.GATE.centreY,Transit.GATE.plane)},medallion:new T.Vector3(0,0,3.95),consoleYaw:.28,
    ornaments:new T.MeshStandardMaterial(),lights:{purple:{intensity:10.6}},filaments:{value:1},sheen:{value:1},setSurge(){}};
  let saved=0;
  const a=Activation.create(T,anchors,{onActive:()=>saved++});
  const hero=new T.Object3D(); room.add(hero);
  const camera=new T.PerspectiveCamera(50,2,.1,100);
  const ctx={hero,camera,setFacing:v=>{hero.rotation.y=v;},chapterCinematicAllowed:true};
  const step=(n=1,dt=1/30)=>{for(let i=0;i<n;i++){a.update(dt,ctx,hero.position.x,hero.position.y,hero.position.z);a.frame(camera,()=>{});}};
  hero.position.set(0,0,3.8); step(30);
  assert.equal(a.inspect().phase,'idle','far from the altar');
  hero.position.set(-2.4,0,3.9); step();
  assert.equal(a.inspect().phase,'walk'); assert.equal(a.active(),true);
  let four=0, sawMain=false;
  for(let i=0;i<30*20&&a.inspect().phase!=='open';i++){ step(); const s=a.inspect(); if(s.beams.every(b=>b>.5)) four++; if(s.main>.5) sawMain=true; }
  const s=a.inspect();
  assert.equal(s.phase,'open'); assert.equal(a.active(),false,'control returns');
  assert.ok(four>10,'all four beams lit together'); assert.ok(sawMain);
  assert.deepEqual(s.beams,[0,0,0,0]); assert.equal(s.main,0); assert.equal(s.node,false);
  assert.equal(s.surface,1); assert.equal(a.gateState(),'open'); assert.equal(saved,1);
  const st=new T.Vector3(...s.stance); assert.ok(Math.hypot(hero.position.x-st.x,hero.position.z-st.z)<.4);
  // walking away keeps the gate awake and never re-triggers the activation
  hero.position.set(-2.4,0,3.9); step(60); assert.equal(a.inspect().activations,1); assert.equal(a.gateState(),'open');
  // stairs and frame do not start the crossing
  hero.position.set(0,.93,9.0); step(20); hero.position.set(1.6,1.58,9.9); step(20);
  assert.equal(a.inspect().crossings,0);
  hero.position.set(0,1.58,9.70); step(); hero.position.z=9.85; step();
  assert.equal(a.inspect().phase,'cross'); assert.equal(a.active(),true);
  for(let i=0;i<30*8&&a.inspect().phase!=='done';i++) step();
  const e=a.inspect(); assert.equal(e.phase,'done'); assert.equal(e.crossings,1); assert.equal(a.gateState(),'sealed');
  hero.position.set(0,1.58,9.7); step(); hero.position.z=9.9; step(10);
  assert.equal(a.inspect().crossings,1,'the end shot fires once');
  a.dispose();
});
