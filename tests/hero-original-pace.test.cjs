'use strict';
const {readFileSync} = require('node:fs');
const {resolve}=require('node:path');
const {runInNewContext}=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
const root=resolve(__dirname,'..');
const code=readFileSync(resolve(root,'sin-hero.js'),'utf8');
test('reviewed free-travel targets use the original measured gait and leave action pacing alone',()=>{
 const from=code.indexOf('  const PLAYER_PACE_MPS');
 const until=code.indexOf('\n  const ',code.indexOf('  function playerGaitRate',from));
 assert.ok(from>=0 && until>from);
 const rate=runInNewContext(code.slice(from,until)+'\nplayerGaitRate',{
  T:{MathUtils:{clamp:(x,a,b)=>Math.max(a,Math.min(x,b))}}
 });
 for(const [role,native,expected] of [['walk',1.276,1.13],['wL',1.06,1.03],['wR',1.06,1.03],['wB',.695,.85],['run',9.412,6.10]]){
  assert.ok(Math.abs(rate(role,native)*native-expected)<1e-8,role);
 }
 assert.equal(rate('run',NaN),.94);
 const pulse=runInNewContext(code.slice(from,until)+'\nmeasuredWalkPace',{});
 assert.equal(pulse({speed:.7,prof:[.4,1.3,1.4]}),.7*1.3);
 assert.equal(pulse({speed:.7}),.7);
 assert.match(code,/walk: 'walk_casual', run: 'sprint_loop_quaternius'/);
 assert.match(code,/const playerPace = !ctx\.paced && !owned && !pushing && !jump && !blocking && !charging/);
 assert.match(code,/locoWeights\(dt, walkCycle, walkRate, runRate\)/);
 assert.match(code,/loco\.w\.run \* V\.run \* runRate/);
 const html=readFileSync(resolve(root,'index.html'),'utf8');
 assert.doesNotMatch(html,/Sin_Locomotion_Anims|motion-credits/);
});
