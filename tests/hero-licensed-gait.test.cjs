'use strict';
const {readFileSync} = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const root = path.join(__dirname, '..');
const read = name => readFileSync(path.join(root,name));
const expected = ['SinGait_Run_F','SinGait_Walk_B','SinGait_Walk_F','SinGait_Walk_L','SinGait_Walk_R'];
const support = ['pelvis','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r'];
test('licensed gait pack is small, self-contained and has five distinct roles on the Sîn rig',()=>{
 const bytes=read('assets/Sin_Locomotion_Anims.glb');
 assert.equal(bytes.toString('ascii',0,4),'glTF');
 assert.equal(bytes.readUInt32LE(8),bytes.length);
 assert.ok(bytes.length < 512 * 1024);
 const j=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)).trim());
 assert.deepEqual(j.animations.map(x=>x.name).sort(),expected);
 assert.ok(!j.meshes?.length && !j.images?.length && !j.textures?.length);
 assert.ok(j.buffers.every(b=>!b.uri));
 for (const a of j.animations) {
  const used=new Set();
  for(const c of a.channels) {
   const name=j.nodes[c.target.node].name;
   assert.ok(name&&!/^(root$|weapon_r|thumb_|index_|middle_|ring_|pinky_|Axe)/i.test(name),name);
   assert.ok(c.target.path==='rotation'||(name==='pelvis'&&c.target.path==='translation'));
   const key=name+':'+c.target.path;
   assert.ok(!used.has(key),key); used.add(key);
  }
  for(const n of support) assert.ok(used.has(n+':rotation'), n+' missing in '+a.name);
 }
});
test('credits are reachable inside the published game and separate the new asset from the original rig',()=>{
 const html=read('index.html').toString();
 assert.match(html,/href="motion-credits\.html"/);
 assert.match(html,/assets\/Sin_Locomotion_Anims\.glb/);
 const credits=read('motion-credits.html').toString();
 assert.match(credits,/creativecommons\.org\/licenses\/by\/4\.0/);
 assert.match(credits,/Ian Mason/);
 assert.match(credits,/RAI Institute/);
});

// Equal first/last pose is not enough. A frozen last key and full velocity on
// the first key reproduce the visible hitch even when both endpoints match.
test('all five gaits repeat without an isolated joint velocity jump at the wrap',()=>{
 const bytes=read('assets/Sin_Locomotion_Anims.glb');
 const size=bytes.readUInt32LE(12);
 const j=JSON.parse(bytes.toString('utf8',20,20+size));
 const angular = (a,b) => {
  const xyz = (q)=>q.slice(0,3);
  const cross = (p,q)=>[p[1]*q[2]-p[2]*q[1],p[2]*q[0]-p[0]*q[2],p[0]*q[1]-p[1]*q[0]];
  const c=cross(xyz(a),xyz(b)), d=a.reduce((s,v,i)=>s+v*b[i],0);
  const v=c.map((x,i)=>(a[3]*b[i]-a[i]*b[3]-x)*(d<0?-1:1));
  const mag=Math.hypot(...v);
  return v.map(x=>mag>1e-10?x*2*Math.atan2(mag,Math.abs(d))/mag:0);
 };
 const sub=(a,b)=>a.map((x,i)=>x-b[i]);
 const stride=(id,n)=>{
  const a=j.accessors[id],v=j.bufferViews[a.bufferView];
  return Array.from({length:a.count},(_,r)=>Array.from({length:n},(_,i)=>bytes.readFloatLE(28+size+(v.byteOffset||0)+(a.byteOffset||0)+r*(v.byteStride||n*4)+i*4)));
 };
 for(const a of j.animations){
  assert.equal(a.extras.sinGait.cycles,1,a.name);
  for(const c of a.channels){
   const s=a.samplers[c.sampler], t=stride(s.input,1).flat();
   if(t.length===2||c.target.path!=='rotation')continue;
   const q=stride(s.output,4); const end=q.length-1;
   assert.ok(t.length>=56,a.name+' motion curves must be baked at 120 Hz');
   assert.deepEqual(q[0],q[end],a.name+' pose seam');
   const step=(p,i,dt)=>angular(p,i).map(x=>x/dt);
   const v=q.slice(1).map((x,i)=>step(q[i],x,t[i+1]-t[i]));
   const wrap=step(q[0],q[end-1],t[end]-t[end-1]).map(x=>-x);
   const error=Math.hypot(...sub(v[0],wrap));
   const ordinary=v.slice(1).map((x,i)=>Math.hypot(...sub(x,v[i]))).sort((a,b)=>a-b);
   const p95=ordinary[Math.floor(ordinary.length*.95)];
   assert.ok(error<=2.05*p95+.018,`${a.name} ${j.nodes[c.target.node].name}: seam acceleration ${error} > ${p95}`);
  }
 }
});
