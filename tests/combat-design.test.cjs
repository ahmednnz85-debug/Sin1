// Combat design of the Guardian encounter and Sîn's moves (source-level checks).
//   node --test tests/combat-design.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const enc = fs.readFileSync(path.join(ROOT, 'guardian-encounter.js'), 'utf8');
const hero = fs.readFileSync(path.join(ROOT, 'sin-hero.js'), 'utf8');

const block = enc.slice(enc.indexOf('const ATTACKS = ['), enc.indexOf('];', enc.indexOf('const ATTACKS = [')));
const moves = [...block.matchAll(/attack\('([A-Za-z0-9_]+)'/g)].map(m => m[1]);
const option = (name, key) => { const m = block.match(new RegExp("attack\\('" + name + "'[\\s\\S]*?" + key + ": ([^,}]+(?:\\[[^\\]]*\\])?)")); return m && m[1]; };

test('the Guardian moveset: readable strikes, a low sweep, a wide spin, the enraged specials', () => {
  assert.deepEqual(moves.slice().sort(), ['Attack_Claw_Left', 'Attack_Combo_01', 'Attack_Staff_Overhead', 'Attack_Staff_Spin_360', 'Attack_Staff_Sweep',
    'Attack_Staff_Swing_Left', 'Attack_Staff_Swing_Right', 'Attack_Staff_Thrust', 'Counter_Attack', 'Special_Enraged_Combo', 'Special_Ground_Slam',
    'Special_Leap_Slam', 'Special_Seal_Activation',
    // round 3: the rest of the authored moveset, windows measured on the clips
    'Attack_Kick', 'Attack_Claw_Combo', 'Attack_Combo_02', 'Attack_Staff_Uppercut', 'Special_Charge', 'Special_Energy_Release',
    'Mace_Downward', 'Mace_Horizontal', 'Mace_Combo_1H', 'Mace_Heavy_Swing'].sort());
  assert.ok(/attack\('Attack_Staff_Sweep'[\s\S]*?low: true[\s\S]*?aim: 'legs', close: true/.test(block), 'the sweep is a low strike for a hero standing close');
  assert.ok(/attack\('Attack_Staff_Spin_360'[\s\S]*?wide: true/.test(block), 'the spin answers a hero circling the Guardian');
});

test('every move has a recovery (punish window); heavies recover longer than light strikes', () => {
  const recover = {};
  for (const m of block.matchAll(/attack\('([A-Za-z0-9_]+)'[\s\S]*?recover: ([0-9.]+)/g)) recover[m[1]] = +m[2];
  for (const name of moves) assert.ok(recover[name] > 0, name + ' recover');
  assert.ok(recover.Attack_Staff_Overhead > recover.Attack_Staff_Swing_Left);
  assert.ok(recover.Special_Ground_Slam > recover.Attack_Staff_Thrust);
  assert.ok(recover.Special_Seal_Activation >= Math.max(...Object.values(recover)));
  assert.ok(/recoverUntil = now \+ recover;/.test(enc) && /if \(now < recoverUntil/.test(enc), 'the Guardian stands open during the recovery');
});

test('phase retiming: playback rate per phase in clip time, windows untouched', () => {
  assert.ok(/tempo: \[1\.3, 1\.1, 1\.55\], aim: 'chest', \.\.\.options/.test(enc), 'default tempo: anticipation, active, recovery');
  assert.ok(/function moveRate\(move, t\)/.test(enc) && /attackTime \+= dt \* rate;/.test(enc) && /action\.setEffectiveTimeScale\(rate\)/.test(enc));
  // unparryable and area heavies keep a readable anticipation
  for (const n of ['Attack_Staff_Overhead', 'Special_Seal_Activation']) assert.ok(+option(n, 'tempo').slice(1).split(',')[0] <= 1.1, n);
  assert.ok(/rateAt\(A, act\.st\.time\)/.test(hero) && /tempo: \[\[0, 1\.2\], \[0\.25, 1\.0\], \[0\.42, 1\.7\]\]/.test(hero), 'Sîn: phase speed curves');
});

test('strings chain without idle; utility AI reads the visible state only; dead time reduced', () => {
  assert.ok(/chain: \{ at: 1\.16, next: \['Attack_Staff_Swing_Right'/.test(block));
  assert.ok(/function chainNext\(move, p\)/.test(enc) && /chainDepth >= 2/.test(enc), 'strings of at most three strikes');
  assert.ok(/function utility\(a, distance, angle\)/.test(enc) && /fighter\.combat\.state\(\)/.test(enc) && !/st\.held|input\.st/.test(enc), 'reads Sîn\'s state, never his input');
  assert.ok(/pause: \.32, enragedPause: \.18/.test(enc));
});

test('target-aware full-body height correction: pelvis + leg IK, spine chain, arm; aim locked at commit', () => {
  assert.ok(/const AIM = \{ head: \['head'/.test(enc) && /belly: \['spine_01'/.test(enc) && /legs: \['calf_l'/.test(enc));
  assert.ok(/strikeHeight = Math\.max\(fighter\.root\.position\.y \+ \.3, posedAim\.y \+ margin\)/.test(enc), 'locked on commit');
  assert.ok(/function legIK\(leg\)/.test(enc) && /model\.position\.y = modelBaseY - drop \* modelScale/.test(enc), 'pelvis drop, feet planted');
  assert.ok(/for \(const \[name, share\] of BODY\.chain\) turnBone/.test(enc), 'spine chain distribution');
  assert.ok(/UpperArm_L' : 'UpperArm_R'/.test(enc) && /!twoHanded/.test(enc), 'arm only for one-handed strikes (two-handed grip preserved)');
  assert.ok(!/function adaptStrikeHeight/.test(enc), 'the single-joint correction is gone');
});

test('Sîn: moveset, buffer, reactions, charged heavy, counters', () => {
  assert.ok(/atkD: 'km_attack_slash_sword'/.test(hero) && !/'Attack_Left'/.test(hero), 'the punch is replaced by the diagonal cut');
  assert.ok(/const COMBO = \{ grace: 0\.3, light: \['atkR', 'atkD', 'finH'\]/.test(hero), 'light string + a short grace after its last cut');
  assert.ok(/const BUFFER = 0\.16;/.test(hero));
  assert.ok(/const FLINCH = \{ lock: 0\.2/.test(hero) && /function applyFlinch\(\)/.test(hero), 'additive light reaction');
  assert.ok(/finH: \{[^}]*charge: \{ at: 0\.5, full: 0\.85, max: 1\.6 \}/.test(hero), 'finH is chargeable');
  assert.ok(/const COUNTER = \{ after: 0\.9, damage: 1\.25, parry: 0\.75 \}/.test(hero) && /parried: \(\) =>/.test(hero));
  assert.ok(/events\.emit\('combat:charge'/.test(hero) && /events\.emit\('combat:counter'/.test(hero));
  assert.ok(/charge: act\.charge, counter: act\.counter/.test(hero), 'hits carry charge and counter');
  assert.ok(/const BONUS = \{ charge: \.75, chargePosture: 1, guardBreakAt: \.95, counter: 1\.25, critical: 2, perfectDodge: \.2, slow: \.32, slowTime: \.9 \}/.test(enc));
  assert.ok(/const critical = broken && info\.heavy;/.test(enc) && /emit\('critical'/.test(enc));
  assert.ok(/emit\('perfect-dodge'\)/.test(enc) && /time\.advance\(dt \* slow\)/.test(enc));
  assert.ok(/heroStreak >= 2/.test(enc), 'repeated hits raise the Guardian\'s guard');
  assert.ok(/medium: hit\.type === 'heavy'/.test(enc), 'light / medium / heavy reactions on Sîn');
});
