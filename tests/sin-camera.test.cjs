const test = require('node:test');
const assert = require('node:assert/strict');
const { create, modeFor, boxIndex, clearance, sweepBox, bodyDistance } = require('../sin-camera.js');
const three = import('../vendor/three/build/three.module.js');

const AABB = (minx,maxx,minz,maxz,miny=0,maxy=5) => ({minx,maxx,miny,maxy,minz,maxz,tag:'wall'});
const provider = (boxes, surface) => ({
  collect(x,y,z,reach,out) { out.push(...boxes); },
  surface(x,z,y,out) { out.y=0; out.ceiling=surface?.(x,z,y) ?? Infinity; }
});
const vec = (x,y,z) => ({x,y,z});

test('a sphere stops at a thin obstruction and clears rounded corners and touching starts', () => {
  const wall=AABB(-.03,.03,-1,1), a=vec(-4,2,0), b=vec(4,2,0);
  assert.ok(Math.abs(sweepBox(a,b,8,wall,.3)-3.67)<.01);
  assert.equal(sweepBox(vec(-.15,2,0),a,3.85,wall,.3),3.85);
  assert.equal(sweepBox(vec(-.15,2,0),b,4.15,wall,.3),0);
  const corner=AABB(0,1,0,1);
  assert.equal(sweepBox(vec(-.25,0,1.25),vec(-.25,5,1.25),5,corner,.3),5);
});

test('an oblique room wall keeps its narrow footprint for contact', () => {
  const slope=Math.SQRT1_2;
  const wall={...AABB(-6,6,-6,6),cameraOBB:true,cx:0,cz:0,c:slope,s:slope,hx:7,hz:.12};
  assert.ok(clearance(2,1,2,wall,.35)>2);
  assert.ok(sweepBox(vec(2,1,2),vec(-2,1,-2),Math.sqrt(32),wall,.35)>2);
  assert.ok(sweepBox(vec(2,1,2),vec(-2,1,-2),Math.sqrt(32),wall,.35)<3);
  const index=boxIndex(8), results=[];
  index([wall,AABB(30,40,30,40),{...AABB(0,4,0,4),cameraIgnore:true}],0,0,8,results);
  assert.deepEqual(results,[wall]);
});

test('camera finds an alternate orbit beside a moving wall and restores trailing distance', async () => {
  const T=await three, cam=new T.PerspectiveCamera(42,16/9,.25,1200), director=create(T,cam);
  const root=new T.Vector3(), wall=AABB(-5,5,-2,-.5), boxes=[wall];
  const settings={root,yaw:0,pitch:.2,world:provider(boxes),mode:'Walking',dt:1/60};
  director.follow({...settings,snap:true});
  for(let i=0;i<100;i++){
    director.follow({...settings,yaw:i*.03});
    const d=director.diagnostics();
    assert.ok(clearance(...cam.position.toArray(),wall,d.radius)>-.004, JSON.stringify(d));
    assert.ok(bodyDistance(cam.position,root)>=1.04);
    assert.equal(d.fallback,false);
  }
  boxes.length=0;
  for(let i=0;i<150;i++)director.follow(settings);
  assert.ok(cam.position.z < -3.4);
});

test('near-plane volume fits a low ceiling and frame-rate independent recovery', async () => {
  const T=await three;
  const results=[];
  for(const hz of [30,60,120]){
    const cam=new T.PerspectiveCamera(42,2.2,.25,1200);
    const director=create(T,cam),root=new T.Vector3(),boxes=[AABB(-5,5,-2,-.7)];
    const world=provider(boxes,()=>2.22),opts={root,yaw:0,pitch:.32,world,dt:1/hz};
    director.follow({...opts,snap:true});
    boxes.length=0;
    for(let i=0;i<hz;i++){
      director.follow({...opts,yaw:1.1,pitch:.1,mode:'Sprinting'});
      const d=director.diagnostics();
      assert.ok(cam.position.y+d.radius<=2.22);
      assert.ok(cam.position.y-d.radius>=0);
    }
    results.push(cam.position.toArray());
  }
  for(const position of results.slice(1)) {
    assert.ok(Math.hypot(...position.map((v,i)=>v-results[0][i]))<.06);
  }
});

test('backward and sideways intent never rotate the travel basis and manual input has priority', async () => {
  const T=await three, d=create(T,new T.PerspectiveCamera());
  for(let i=0;i<200;i++)assert.deepEqual(d.autoHeading(.7,.4,-.01,-.08,1/60,false,0,true,true),[.7,.4]);
  assert.deepEqual(d.autoHeading(.7,.4,.08,.04,1/60,true,1,true,true),[.7,.4]);
  assert.deepEqual(d.autoHeading(.7,.4,.08,.04,.5,false,1,true,true),[.7,.4]);
  assert.ok(d.autoHeading(.7,.4,.08,.04,.1,false,1,true,true)[0]>.7);
  assert.equal(modeFor({boat:true,cinematic:true,combat:true}),'Cinematic');
  assert.equal(modeFor({boat:true,combat:true}),'Boat');
  assert.equal(modeFor({dodging:true,airborne:true}),'Dodging');
  assert.equal(modeFor({lock:true,boss:true}),'Lock-On');
  assert.equal(modeFor({stairs:true,running:true}),'Stair Traversal');
});

test('an enclosed pocket falls back to a protected eye and resumes third person when it opens', async () => {
  const T=await three,cam=new T.PerspectiveCamera(42,2.2,.25,1200),d=create(T,cam);
  const root=new T.Vector3(), walls=[
    AABB(-2,-.52,-2,2),AABB(.52,2,-2,2),AABB(-2,2,-2,-.52),AABB(-2,2,.52,2)
  ];
  let ceiling=2.2;
  const world=provider(walls,()=>ceiling), opts={root,yaw:0,pitch:.21,distance:3.45,world,dt:1/120};
  d.follow({...opts,snap:true});
  assert.equal(d.diagnostics().solver,'adaptive');
  assert.equal(d.diagnostics().rig,'eye');
  for(let i=0;i<60;i++){
    d.follow({...opts,yaw:i*.04});
    const {radius, fallback}=d.diagnostics();
    assert.equal(fallback,true);
    assert.ok(cam.position.y+radius<=2.2);
    walls.forEach(w=>assert.ok(clearance(...cam.position.toArray(),w,radius)>0));
  }
  walls.length=0;ceiling=Infinity;
  for(let i=0;i<150;i++){
    const from=cam.position.clone();
    d.follow(opts);
    assert.ok(from.distanceTo(cam.position)<.24, 'opening an eye pocket does not teleport the lens');
  }
  assert.equal(d.diagnostics().rig,'open');
  assert.ok(bodyDistance(cam.position,root)>2);
});

test('validated wall-to-wall reposition does not drift across a narrow corner', async () => {
  const T=await three;
  for(const hz of [30,60,120]){
    const cam=new T.PerspectiveCamera(42,2.16,.25,1200),d=create(T,cam);
    const root=new T.Vector3(0,0,1.4);
    const walls=[AABB(-.99,-.72,-9,5),AABB(.72,.99,-9,.73),AABB(.72,6,.53,.78)];
    const world=provider(walls,(x,z)=>z>0&&z<.9?2.48:4.8);
    let anyConstrained=false;
    for(let j=0;j<hz*3;j++){
      const t=j/hz;
      root.z=1.4-1.12*t;
      const yaw=Math.max(0,Math.sin(t*1.35))*2.1+.2;
      d.follow({root,yaw,pitch:.26,distance:3.45,dt:1/hz,world,velocity:{x:0,z:-1.12},snap:j===0});
      const info=d.diagnostics();
      anyConstrained||=info.rig==='constrained';
      for(const w of walls)assert.ok(clearance(...cam.position.toArray(),w,info.radius)>-.003,JSON.stringify({hz,t,info}));
      if(!info.fallback)assert.ok(bodyDistance(cam.position,root)>=1.05);
    }
    assert.ok(anyConstrained);
  }
});

test('moving-door provider is consulted on the final lens move and authored/boat ownership is unchanged', async () => {
  const T=await three,cam=new T.PerspectiveCamera(42,16/9,.25,1200);
  const d=create(T,cam),root=new T.Vector3();
  let panel=AABB(-3,3,-2,-1.93);
  const world=provider([]);
  world.doorFraction=(a,b,r)=>{
    const l=a.distanceTo(b);
    return panel&&l>.001?sweepBox(a,b,l,panel,r)/l:1;
  };
  const base={root,yaw:0,pitch:.17,world,dt:1/60,distance:3.6};
  for(let i=0;i<90;i++){
    if(i===45)panel=AABB(-3,.45,-1.49,-1.42);
    d.follow({...base,yaw:.85*i/90,snap:i===0});
    assert.ok(clearance(...cam.position.toArray(),panel,d.diagnostics().radius)>-.009);
  }
  d.follow({...base,mode:'Boat',snap:true,focus:new T.Vector3(.3,.15,.5)});
  assert.equal(d.diagnostics().solver,'boat');
  const draft=d.capture();draft.position.set(10,8,6);draft.lookAt(0,2,0);
  d.adopt(draft);
  assert.equal(d.diagnostics().solver,'authored');
  assert.deepEqual(cam.position.toArray(),[10,8,6]);
  panel=null;
  d.follow({...base,snap:true});
  assert.equal(d.diagnostics().solver,'adaptive');
  assert.ok(cam.position.z < -3.4);
});


test('sharp look input keeps a continuous, safe path past a pillar and a one-sided tight bend', async () => {
  const T=await three;
  const layouts=[
    [AABB(.30,.68,-2,-1.4)],
    [AABB(-.99,-.72,-9,5),AABB(.72,.99,-9,.73),AABB(.72,6,.53,.78)]
  ];
  for(const boxes of layouts)for(const hz of [30,60,120]){
    const cam=new T.PerspectiveCamera(42,2.2,.25,1200);
    const d=create(T,cam), root=new T.Vector3();
    const world=provider(boxes), dt=1/hz;
    for(let i=0;i<hz*4;i++){
      const t=i/hz, speed=t>1.5?-1:0;
      root.z+=speed*dt;
      const last=cam.position.clone(), view=cam.quaternion.clone();
      d.follow({root,yaw:7*t,pitch:.22,distance:3.45,dt,world,velocity:{x:0,z:speed},snap:i===0});
      const info=d.diagnostics(), detail=JSON.stringify({hz,t,info});
      assert.ok(!info.fallback,detail);
      assert.ok(bodyDistance(cam.position,root)>=1.05,detail);
      for(const box of boxes)assert.ok(clearance(...cam.position.toArray(),box,info.radius)>=0,detail);
      if(i===0)continue;
      const travel=last.distanceTo(cam.position);
      assert.ok(travel<26*dt+.04, 'world position jumped: '+detail);
      assert.ok(view.angleTo(cam.quaternion)<13.001*dt,'view orientation jumped: '+detail);
      if(travel>.00001)
        for(const box of boxes)assert.ok(sweepBox(last,cam.position,travel,box,info.radius)>=travel-1e-8,detail);
    }
  }
});
