'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { create, entranceController, layout:L, RAISE } = require('../irkalla-u7.js');

test('the sill opens, pauses on obstruction and only latches after a full crossing', () => {
  let checkpoints = 0;
  const door = entranceController(false,()=>checkpoints++);
  const run = (duration,x,z,clear=true) => {
    for(let i=0;i<duration*60;i++)door.update(1/60,x,z,()=>clear);
  };
  run(1,0,-.9,false);
  assert.equal(door.progress,0);
  run(3,0,-3);
  assert.equal(door.progress,1);
  run(3,0,3.8);
  assert.equal(door.sealed,false,'body still inside the swept area');
  run(1,0,5);
  assert.ok(door.progress>0 && door.progress<1);
  run(3,0,2.1);
  assert.equal(door.progress,1,'reopens on reversal');
  run(3,0,-18);
  assert.equal(door.progress,0);
  assert.equal(checkpoints,0);
  run(3,0,-3);
  run(3,0,6);
  assert.equal(door.sealed,true);
  assert.equal(checkpoints,1);
  run(5,0,-2);
  assert.equal(door.progress,0,'one-way latch');
  assert.equal(checkpoints,1);
});

test('the walkable shell fits the hall, stairs, throne and developer-only wall', async () => {
  const T = await import('../vendor/three/build/three.module.js');
  const parent = new T.Group();
  const p = create(T,{x:5,y:58+RAISE,z:10,yaw:1.2},{ parent,developer:true,sealed:false,retired:()=>false });
  const world = (x,y,z)=>p.toWorld(x,y,z);
  const floor = (x,z)=>{ const [u,,v] = world(x,0,z); return p.floorAt(u,v); };
  const blocks = (x,y,z)=>{ const [u,h,v]=world(x,y,z); return p.blocks(u,h,v,.35); };
  assert.ok(Math.abs(floor(0,-22).y-58)<1e-9);
  assert.equal(floor(0,4).y,58+RAISE);
  assert.equal(floor(5.2,4),null,'vestibule width');
  for(let i=0;i<L.STEPS;i++) {
    const step=floor(0,L.STAIR_FRONT+(i+.5)*L.TREAD);
    assert.ok(step.steps);
    assert.ok(Math.abs(step.y-(58+RAISE+(i+1)*L.RISE))<1e-8);
  }
  assert.equal(floor(3,L.PARTITION-1).y,floor(3,L.PARTITION+1).y);
  assert.equal(blocks(0,L.DAIS_H,L.THRONE_Z),true);
  assert.equal(blocks(3.65,L.DAIS_H,L.THRONE_Z),false);
  assert.equal(blocks(0,L.DAIS_H,L.PARTITION-.1),true);
  assert.equal(p.toggleSecret(),true);
  const [x,y,z]=world(0,L.DAIS_H,L.PARTITION-1.4);
  for(let i=0;i<150;i++)p.nextFrame(1/60,x,y,z);
  assert.equal(p.state().secret,1);
  assert.equal(blocks(0,L.DAIS_H,L.PARTITION+.12),false);
  const [u,,v]=world(0,0,L.VEST+7);
  assert.ok(Math.abs(p.ceilingAt(u,v)-(58+RAISE+L.HALL_H))<1e-9);
  const columns=p.node.getObjectByName('U7_Columns');
  assert.ok(columns.children.some(c=>c.isInstancedMesh && c.count===12));
  const ringNames=['01','02','03'].map(i=>'U7_CosmicGate_Ring_'+i);
  const rings=ringNames.map(name=>p.node.getObjectByName(name));
  assert.equal(new Set(rings).size,3);
  assert.ok(rings.every(group=>group.parent.name==='U7_CosmicGate_Frame'));
  assert.ok(rings[2].children[0].geometry.parameters.radius*2-rings[2].children[0].geometry.parameters.tube*2>=4.5);
  p.dispose();
  assert.equal(parent.children.length,0);
});

test('the measured stair, the open aperture and the sprint-through checkpoint share a frame', async () => {
  const T = await import('../vendor/three/build/three.module.js');
  const parent = new T.Group();
  const scene = new T.Group();
  for (const name of ['U7_AuthoredShell','U7_Entrance_Door_Left','U7_Entrance_Door_Right']) {
    const o = new T.Group();
    o.name=name;
    scene.add(o);
  }
  let seals=0, retired=false, clipped=false;
  const p = create(T,{x:4,y:17,z:25,yaw:1.2},{
    parent,retired:()=>retired,onSeal(){seals++;retired=true;},
    loadExterior:async()=>({scene}),releaseExterior(){},
    enablePortalClipping(){clipped=true;}
  });
  await p.ready();
  const floor = (x,z)=>{ const [u,,v] = p.toWorld(x,0,z); return p.floorAt(u,v)?.y-17; };
  for(const [z,y] of [[-22,-12.76],[-17,-9.47],[-16,-8.21],[-9,-2.92],[-6,-.71],[-4,.56],[-1,.54],[0,L.SILL_Y]]) {
    assert.ok(Math.abs(floor(0,z)-y)<.001,'support at '+z);
  }
  assert.ok(Math.abs(floor(4.9,-18)-floor(0,-18))<1e-6,'off-axis approach is supported');
  const [edgeX,edgeY,edgeZ]=p.toWorld(6.79,floor(0,-18),-18);
  assert.equal(p.blocks(edgeX,edgeY,edgeZ,.32),true,'side of stairs physically stops the capsule');
  const [sillX,sillY,sillZ]=p.toWorld(0,L.SILL_Y,-.12);
  assert.equal(p.blocks(sillX,sillY,sillZ,.32),true,'the shut leaves stop the player');
  const step = (u,v,y,dt)=>{
    const [x,h,z]=p.toWorld(u,y,v);
    p.nextFrame(dt,x,h,z);
  };
  const lookThrough = () => {
    const camera = new T.Vector3(...p.toWorld(0,2,-3));
    p.view(camera.x,camera.z,camera);
    return p.node.getObjectByName('U7_ThroneHall');
  };
  assert.equal(lookThrough().visible,false,'outside with the door shut');
  for(let i=0;i<180;i++)step(0,-3,.55,1/60);
  assert.equal(p.state().open,1);
  assert.equal(lookThrough().visible,true,'the hall can be seen while standing outside');
  assert.equal(clipped,true);
  assert.equal(scene.getObjectByName('U7_AuthoredShell').visible,true,'the facade stays in view');
  assert.equal(p.blocks(sillX,sillY,sillZ,.32),false);
  assert.equal(retired,false);
  step(0,4.6,0,1/60);
  for(let i=0;i<150;i++)step(0,22,0,1/60);
  assert.equal(p.state().sealed,true,'the closure still finishes far beyond the vestibule');
  assert.equal(seals,1);
  assert.equal(p.blocks(sillX,sillY,sillZ,.32),true,'the sealed sill blocks return');
  p.dispose();
});

test('the GLB keeps the authored maps and separate hinge nodes', () => {
  const glb = readFileSync(new URL('../assets/irkalla/u7/ganzir.glb','file://' + __filename));
  assert.equal(glb.toString('ascii',0,4),'glTF');
  const doc = JSON.parse(glb.toString('utf8',20,20+glb.readUInt32LE(12)));
  assert.ok(doc.extensionsRequired.includes('EXT_meshopt_compression'));
  assert.equal(doc.images.length,3);
  assert.ok(doc.images.every(i=>i.mimeType==='image/webp' && !i.uri));
  const names = ['U7_AuthoredShell','U7_Entrance_Door_Left','U7_Entrance_Door_Right'];
  const nodes=names.map(name=>doc.nodes.find(n=>n.name===name));
  assert.ok(nodes.every(Boolean));
  assert.deepEqual(nodes.slice(1).map(n=>n.translation),[[-3.5,0,0],[3.5,0,0]]);
});
