'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Boat=require('../irkalla-boat.js');
const Runtime=require('../irkalla-boat-runtime.js');
const entries=[['Forward',0,'l'],['Left',Math.PI/2,'l'],['Right',-Math.PI/2,'r'],['Backward',Math.PI,'r']];
const epsilon=1e-9;

test('board heading and exit camera preference resolve four choices at either physical rail',()=>{
 const clips=new Set(['BoatBoard','BoatExit',...['Board','Exit'].flatMap(mode=>entries.map(([d])=>'Boat'+mode+d))]);
 for(const move of [-Math.PI*.74,-Math.PI/2,Math.PI/2,Math.PI*1.4]){
  for(const [direction,relative,lead] of entries){
   for(const state of ['board','exit']){
    const body=move-relative;
    assert.equal(Boat.transferDirection(body+Math.PI*2,move),direction);
    const clip=Boat.transitionClip(clips,state,direction);
    assert.equal(clip.name,(state==='board'?'BoatBoard':'BoatExit')+direction);
    assert.equal(clip.lead,lead);assert.notEqual(clip.trail,clip.lead);
    assert.ok(Math.abs(Boat.angle(move-clip.facingOffset-body))<epsilon);
   }
  }
 }
});

test('missing clips select the measured base step / hop instead of unsafe skeleton reflection',()=>{
 const old=new Set(['BoatRow','BoatBoard','BoatExit']);
 for(const [direction] of entries)for(const state of ['board','exit']){
  const a=Boat.transitionClip(old,state,direction);
  assert.equal(a.direction,'Forward');assert.equal(a.facingOffset,0);
  assert.equal(a.name,state==='board'?'BoatBoard':'BoatExit');
 }
});

test('same dry deck anchor on both rails and reversed berths; bow and stern remain inboard',()=>{
 for(const yaw of [0,.77,Math.PI-.23]){
  const m={yaw,b:{cx:15,cz:-14,hx:2.6,hz:7.7,c:Math.cos(yaw),s:Math.sin(yaw)}};
  for(const side of [-1,1])for(const reverse of [0,Math.PI])for(const along of [-7.65,0,7.65]){
   const [dx,dz]=Runtime.rot(yaw,side*4,along);
   const [x,z]=Runtime.deckTransferAnchor(m,m.b.cx+dx,m.b.cz+dz,yaw+reverse,-.7);
   assert.ok(Runtime.inBox(m.b,x,z));
   const [u,v]=Runtime.toBox(m.b,x,z);
   assert.ok(Math.abs(u-side*2.25)<epsilon);
   assert.ok(Math.abs(v)<=6.2+epsilon);
   if(along===0)assert.ok(Math.abs(v+(reverse?-.7:.7))<epsilon);
   assert.ok(!Runtime.inBox(m.b,m.b.cx+dx,m.b.cz+dz),'boat point is not itself standing on shore');
  }
 }
});

test('contact adaptation keeps requested torso stance and discloses the real source take',()=>{
 const old=new Set(['BoatRow','BoatBoard','BoatExit']);
 for (const state of ['board','exit']) for (const [direction, relative,lead] of entries.slice(1)) {
  const a=Boat.transitionClip(old,state,direction,true);
  assert.equal(a.direction,direction);
  assert.equal(a.source,'contact-adapted');assert.equal(a.adapted,true);
  assert.equal(a.name,state==='board'?'BoatBoard':'BoatExit','do not invent a new recorded clip');
  assert.equal(a.facingOffset,relative);assert.equal(a.lead,lead);
 }
});

test('a retargeted motion can specify its measured lead and trim independently',()=>{
 const clips=new Set(['BoatBoard','BoatBoardForward','BoatExit']);
 const profile=new Map([['BoatBoardForward',{lead:'r',start:.12,end:.87}]]);
 const front=Boat.transitionClip(clips,'board','Forward',true,profile);
 assert.equal(front.lead,'r');assert.equal(front.trail,'l');
 assert.equal(front.name,'BoatBoardForward');assert.equal(front.start,.12);assert.equal(front.end,.87);
 const aside=Boat.transitionClip(clips,'board','Left',true,profile);
 assert.equal(aside.lead,'l');assert.equal(aside.source,'contact-adapted');
 assert.equal(aside.name,'BoatBoard','do not feed a new forward clip into the tuned lateral pose');
 const exit=Boat.transitionClip(clips,'exit','Forward');
 assert.equal(exit.start,.07);assert.equal(exit.end,.70);
});

test('hull support raises only the active gunwale over the standing floor',()=>{
 for(const side of [-1,1]) {
  const h=(u,z=-.7)=>Runtime.bootHullSupport(u*.96*side,z,1.92,-.7,side,Boat.smoothStep);
  assert.ok(Math.abs(h(0)-.55)<epsilon);
  assert.ok(Math.abs(h(.83)-.94)<epsilon);
  assert.ok(Math.abs(h(-.83)-.55)<epsilon);
  assert.equal(h(1.3),0);
  assert.equal(h(.83,-1.8),0);
 }
});

test('boat hop releases both soles until a staggered catch then absorbs weight',()=>{
 for(const b of [true,false]) {
  const {push,catchAt}=Boat.transfer(0,b), apex=(push+catchAt)/2;
  assert.equal(Boat.transfer(0,b).cross,0);
  assert.equal(Boat.transfer(1,b).cross,1);
  assert.equal(Boat.transfer(1,b).lift,0);
  assert.ok(Boat.transfer(push-.065,b).lift<-.025);
  assert.ok(Boat.transfer(apex,b).lift>.35);
  assert.ok(Boat.transfer(catchAt+.066,b).lift<-.095);
  for(const lead of [true,false]) {
   assert.equal(Boat.hopFoot(0,Boat.transfer(0,b),lead,!b).lift,0);
   assert.ok(Boat.hopFoot(apex,Boat.transfer(apex,b),lead,!b).lift>.40);
   assert.equal(Boat.hopFoot(1,Boat.transfer(1,b),lead,!b).travel,1);
  }
  const landing=Boat.transfer(catchAt,b);
  assert.equal(Boat.hopFoot(catchAt,landing,true,!b).travel,1);
  assert.ok(Boat.hopFoot(catchAt,landing,false,!b).travel<1);
 }
});
