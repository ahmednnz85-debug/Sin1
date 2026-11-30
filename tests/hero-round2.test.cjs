// Round 2 (combat): one-stick run, Kratos-style strings, full moves, rage, synthesized moves, frost / rage VFX.
// Static contract only; the in-game checks and contact sheets live in Sin1-loco-evidence/round2.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const ctx = { window: { THREE: {} }, performance: { now: () => 0 }, addEventListener() {}, console };
vm.runInNewContext(fs.readFileSync(path.join(root, 'sin-hero.js'), 'utf8'), ctx);
const C = ctx.window.SinHero.CONFIG;
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const glb = f => { const b = fs.readFileSync(path.join(root, 'assets', f + '.glb')); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))); };
const game = glb(/const HERO_FILE='([^']+)'/.exec(html)[1]);
const dur = Object.fromEntries(game.animations.map(a => [a.name, Math.max(...a.samplers.map(s => game.accessors[s.input].max[0]))]));

test('one stick: the rim runs, inside walks, with hysteresis', () => {
  assert.ok(C.STICK.run > C.STICK.walkBack && C.STICK.walkBack > C.STICK.dead && C.STICK.run < 1);
});

test('Kratos strings: L x5 ends in the whirlwind, L L L H = leaping cleave, H H H H = cleave > 360 > whirlwind > leaping cleave', () => {
  const G = C.AXE_GRAPH, walk = (k, seq) => seq.reduce((a, n) => G[a]?.[n] || C.COMBO.light[C.COMBO.light.indexOf(a) + 1], k);
  assert.equal(walk('atkR', ['light', 'light', 'light', 'light', 'light']), 'spin');
  assert.equal(walk('atkR', ['light', 'light', 'heavy']), 'finJ');
  assert.equal(walk(C.COMBO.heavy, ['heavy', 'heavy', 'heavy']), 'finJ');   // Mixamo round: H H H H = cleave > 360 > whirlwind > leap
  assert.equal(G[C.COMBO.heavy].heavy, 'm360h'); assert.equal(G.m360h.heavy, 'spin');
  assert.ok(C.PAUSE.from >= C.COMBO.grace && C.PAUSE.to > C.PAUSE.from, 'pause stance opens after the string grace');
});

test('#94 Axe_Spin_Attack and the leaping cleave play whole: no early cancel, no move-out before the clip ends', () => {
  const spin = C.AXE_ATTACKS.spin, finJ = C.ATTACKS.finJ;
  assert.equal(C.AXE_ATTACK_CLIPS.spin, 'Axe_Spin_Attack');
  for (const [A, clip] of [[spin, 'Axe_Spin_Attack'], [finJ, 'Finisher_Jump']]) {
    assert.ok(A.full, clip + ' full');
    assert.ok(A.end >= dur[clip] - 0.06 && A.end <= dur[clip], clip + ' ends at the clip end');
    assert.ok(A.move >= A.end - 1e-6 && A.cancel >= A.end - 0.08, clip + ' no early cut');
    assert.ok(!A.from, clip + ' starts at frame 0');
  }
  assert.ok(spin.rehit > spin.act[0] && spin.rehit < spin.act[1], 'the whirlwind cuts twice');
});

test('rage: #4 activation clip, meter, drain, multipliers', () => {
  assert.ok(['mxa_battlecry', 'monstertransformation_quaternius'].includes(C.RAGE_CLIPS.rageAct));
  assert.ok(dur.monstertransformation_quaternius > C.RAGE.burst, 'the aura lights inside the fallback clip');
  assert.ok(C.RAGE.dmg > 1.5 && C.RAGE.taken < 0.5 && C.RAGE.tempo > 1.15 && C.RAGE.drain > 0);
  const hero = fs.readFileSync(path.join(root, 'sin-hero.js'), 'utf8');
  assert.match(hero, /'rage'\]\) \{/, 'the HUD has a Rage button');
  assert.match(hero, /rage-ring/, 'the button carries the meter ring');
  const enc = fs.readFileSync(path.join(root, 'guardian-encounter.js'), 'utf8');
  assert.match(enc, /R \? R\.dmg : 1/); assert.match(enc, /multiplier: fighter\.combat\.rage \? fighter\.combat\.rage\(\)\.taken : 1/);
});

test('synthesized moves are cut inside their source takes', () => {
  for (const [k, U] of Object.entries(C.AXE_SYNTH)) {
    assert.ok(dur[U.src[0]] >= U.src[2], k + ' source window inside ' + U.src[0]);
    if (k === 'fistGuard') { assert.ok(U.src[2] - U.src[1] >= .5, 'bare-hand guard loop long enough to breathe'); continue; }   // a guard loop, not a strike
    const A = C.AXE_ATTACKS[k]; assert.ok(A && A.end <= U.src[2] - U.src[1] + 1e-6 && A.impact > A.act[0] && A.impact < A.act[1], k + ' windows');
  }
});

test('frost / rage VFX: every Sîn effect has a rage twin; the aura and activation exist; the main loop honours the combat slow-mo', () => {
  const set = JSON.parse(fs.readFileSync(path.join(root, 'vfx/effects/sin-axe.json'), 'utf8'));
  const ids = new Set(set.effects.map(e => e.id));
  for (const id of ids) if (!/_RAGE$/.test(id) && !/^SIN_RAGE/.test(id)) assert.ok(ids.has(id + '_RAGE'), id + '_RAGE');
  for (const id of ['SIN_RAGE_ACTIVATE', 'SIN_RAGE_AURA', 'SIN_SPIN_WHIRL', 'SIN_LEAP_TAKEOFF']) assert.ok(ids.has(id), id);
  assert.match(html, /\*\(window\.__sinCombatSlow\|\|1\)/);
});
