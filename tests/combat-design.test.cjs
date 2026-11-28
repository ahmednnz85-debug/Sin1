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

test('the Guardian uses a curated, readable moveset', () => {
  assert.deepEqual(moves.sort(), ['Attack_Claw_Left', 'Attack_Combo_01', 'Attack_Staff_Overhead', 'Attack_Staff_Swing_Left', 'Attack_Staff_Swing_Right',
    'Attack_Staff_Thrust', 'Counter_Attack', 'Special_Enraged_Combo', 'Special_Ground_Slam', 'Special_Leap_Slam', 'Special_Seal_Activation'].sort());
  for (const removed of ['Attack_Staff_Sweep', 'Attack_Staff_Spin_360', 'Attack_Kick', 'Special_Charge', 'Special_Energy_Release'])
    assert.ok(!moves.includes(removed), removed + ' removed');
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

test('the enraged phase adds moves; one unparryable heavy, area attacks are unblockable', () => {
  for (const n of ['Special_Leap_Slam', 'Special_Enraged_Combo', 'Special_Seal_Activation'])
    assert.ok(new RegExp("attack\\('" + n + "'[\\s\\S]*?phase: 2").test(block), n + ' is phase 2');
  assert.ok(/Attack_Staff_Overhead[\s\S]*?parryable: false/.test(block));
  assert.ok(/blockable: false/.test(enc), 'waves are unblockable (dodge or leave the ring)');
});

test('Sîn: charged heavy, dodge counter, critical blow, perfect dodge', () => {
  assert.ok(/finH: \{[^}]*charge: \{ at: 0\.5, full: 0\.85, max: 1\.6 \}/.test(hero), 'finH is chargeable');
  assert.ok(/const COUNTER = \{ after: 0\.9, damage: 1\.25 \}/.test(hero));
  assert.ok(/events\.emit\('combat:charge'/.test(hero) && /events\.emit\('combat:counter'/.test(hero));
  assert.ok(/charge: act\.charge, counter: act\.counter/.test(hero), 'hits carry charge and counter');
  assert.ok(/const BONUS = \{ charge: \.75, chargePosture: 1, guardBreakAt: \.95, counter: 1\.25, critical: 2, perfectDodge: \.2, slow: \.32, slowTime: \.9 \}/.test(enc));
  assert.ok(/const critical = broken && info\.heavy;/.test(enc) && /emit\('critical'/.test(enc));
  assert.ok(/emit\('perfect-dodge'\)/.test(enc) && /time\.advance\(dt \* slow\)/.test(enc));
  assert.ok(/heroStreak >= 2/.test(enc), 'repeated hits raise the Guardian\'s guard');
});
