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
