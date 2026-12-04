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
