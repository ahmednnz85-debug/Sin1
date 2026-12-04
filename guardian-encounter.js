/* Guardian of the Covenant, U1-03. The timings below were measured on the
 * compressed GLB's contact socket trajectories at 60 samples per second. */
(function (root) {
  'use strict';

  const VITALS = { health: 1500, posture: 100, recovery: 18 };
  const HERO_DAMAGE = { atkR: [48, 14], atkD: [58, 19], finH: [106, 38], finJ: [122, 45], spin: [64, 24], m360h:[80,30], m360l:[62,26], mBack:[44,16], mDown:[96,36], mHoriz:[70,24], mKick:[30,40], mLunge:[56,18], mRunJump:[130,50] , axeThrow: [55, 18], axeThrowH: [92, 34], axeRip: [18, 8], axeRecall: [40, 14] };   // spin: per cut, it cuts twice
  const TUNING = { scale: .87, radius: .98, phaseAt: .5, activate: 10.1, pause: .32, enragedPause: .18,
    arenaRadius: 16.5, hearingRadius: 17, staggerGrace: 3.25, standOffset: -4.5, save: 'sin:irkalla-covenant:v1' };
  // m/s. authored = planted-foot speed of each loop at TUNING.scale (Run_Forward 1.98, Walk_Forward .66,
  // Walk_Backward .45, strafes .58 m/s on the unscaled rig).
  const GAIT = { pursue: 3.1, approach: 1.0, retreat: .62, strafe: .78,
    authored: { Run_Forward: 1.72, Walk_Forward: .57, Walk_Backward: .39, Strafe_Left: .5, Strafe_Right: .5 } };
  // s of spacing between strings (phase 1 / enraged), random part, and extra per chained strike
  const CADENCE = { space: [.8, .45], vary: .7, perChain: .35, farRate: 2.2 };
  const DIALOG = 'عبرتَ طريق الموتى وأنت تحمل نبض الأحياء… لن تُفتح أبواب إركالا لمن لم يُكتب اسمه بين الموتى.';
  function strike(from, to, socket, damage, posture, options = {}) {
    return { from, to, socket, damage, posture, ...options };
  }
  // tempo = [anticipation, active, recovery] playback rates (clip time keeps every window on its pose);
  // aim = the body point of Sîn the strike is shaped toward (locked when the move commits).
  function attack(name, range, hits, options = {}) {
    return { name, range, hits, tempo: [1.3, 1.1, 1.55], aim: 'chest', ...options };
  }
  const shock = (from, socket, damage, wave) => strike(from, from + (socket === 'ground_impact' ? .22 : .01), socket, damage, 0, {
    wave, type: 'spirit', blockable: false
  });
  // Moveset. Light strings chain into each other (`chain`: from clip time `at`, one of `next`) without a return
  // to idle; each move ends with a recovery (`recover`, s) in which the Guardian stands open: the punish window.
  // Low Sweep answers a hero standing close, the wide Spin a hero circling him; the enraged phase adds a leap,
  // a three-hit string and the seal. Ranges are the measured reach of the striking staff end at game scale.
  const ATTACKS = [
    attack('Attack_Staff_Swing_Left', [1.5, 2.9], [strike(.48, 1.06, 'blade', 13, 24)],
      { cooldown: 2.4, recover: .45, chain: { at: 1.16, next: ['Attack_Staff_Swing_Right', 'Attack_Claw_Left', 'Attack_Staff_Thrust'] } }),
    attack('Attack_Staff_Swing_Right', [1.3, 2.4], [strike(.56, 1.2, 'crown', 14, 27)],
      { cooldown: 3, yawOffset: -.38, recover: .45, aim: 'shoulders', chain: { at: 1.3, next: ['Attack_Staff_Swing_Left', 'Attack_Staff_Overhead', 'Attack_Staff_Sweep'] } }),
    attack('Attack_Staff_Thrust', [2, 3], [strike(.29, .59, 'blade', 17, 31)],
      { cooldown: 3, recover: .6, aim: 'belly', chain: { at: .8, next: ['Attack_Staff_Swing_Left', 'Attack_Staff_Sweep', 'Attack_Staff_Uppercut'] } }),
    attack('Attack_Staff_Sweep', [1.05, 2.3], [strike(.65, 1.32, 'blade', 16, 30, { low: true })],
      { cooldown: 4, recover: .6, aim: 'legs', close: true, chain: { at: 1.45, next: ['Attack_Staff_Overhead', 'Attack_Staff_Thrust', 'Attack_Kick'] } }),
    attack('Attack_Staff_Spin_360', [2.5, 3.5], [strike(.82, 1.62, 'blade', 20, 38, { type: 'heavy' })],
      { cooldown: 6, angle: 2.8, recover: .9, wide: true, armor: true, tempo: [1.2, 1.05, 1.5] }),
    attack('Attack_Claw_Left', [1, 1.95], [strike(.64, .96, 'claw_l', 11, 20)],
      { cooldown: 2.5, yawOffset: .48, recover: .35, close: true, chain: { at: 1.05, next: ['Attack_Staff_Swing_Left', 'Attack_Staff_Sweep'] } }),
    attack('Attack_Combo_01', [1.55, 2.95],
      [strike(.49, .9, 'blade', 10, 20), strike(1.89, 2.27, 'blade', 15, 27)], { cooldown: 6, recover: .7 }),
    attack('Attack_Staff_Overhead', [1.85, 3], [strike(1.1, 1.44, 'blade', 23, 52, { type: 'heavy', parryable: false })],
      { cooldown: 4, armor: true, recover: 1.05, aim: 'head', tempo: [1.05, 1, 1.4] }),
    attack('Special_Ground_Slam', [1.5, 3.6], [shock(1.62, 'ground_impact', 19, 3.15)],
      { cooldown: 7, armor: true, recover: 1.3, tempo: [1.1, 1, 1.3] }),
    attack('Counter_Attack', [1.25, 2.45], [strike(.5, .87, 'crown', 15, 27)],
      { cooldown: 4, counter: true, yawOffset: -.34, recover: .5, tempo: [1.4, 1.1, 1.55] }),
    attack('Special_Leap_Slam', [2.7, 5.5], [shock(1.84, 'ground_impact', 24, 4.25)],
      { cooldown: 8, phase: 2, armor: true, advance: [.77, 1.85, 1.65], recover: 1.2, tempo: [1.1, 1, 1.3] }),
    attack('Special_Enraged_Combo', [1.45, 3.15],
      [strike(.63, 1.13, 'blade', 13, 24), strike(1.69, 2.01, 'crown', 13, 25),
        strike(3.03, 3.47, 'blade', 22, 43, { type: 'heavy' })], { cooldown: 8, phase: 2, armor: true, recover: 1 }),
    // round 3: the rest of the Guardian's authored moveset. Windows measured on the clips (striking socket speed
    // relative to the hips, 30 Hz): Kick left foot 0.50-0.72; Claw Combo three rakes peaking 0.73 / 1.00 / 1.33;
    // Combo 02 staff 1.50-1.75 then the heavy 2.30-2.65; Uppercut rising blade 0.85-1.10; Charge: the stamping run
    // 1.1-2.0 (in place in the clip, carried by `advance`) into the swing 2.0-2.3; Energy Release: staff into the
    // floor 1.00-1.27, a spirit wave.
    attack('Attack_Kick', [.9, 1.9], [strike(.5, .74, 'foot_l', 9, 24)],
      { cooldown: 4, recover: .4, close: true, aim: 'belly', tempo: [1.25, 1.05, 1.45], chain: { at: .95, next: ['Attack_Staff_Swing_Left', 'Attack_Claw_Combo'] } }),
    attack('Attack_Claw_Combo', [1, 1.95], [strike(.6, .82, 'claw_l', 8, 14), strike(.92, 1.08, 'claw_l', 8, 14), strike(1.24, 1.42, 'claw_l', 11, 20)],
      { cooldown: 6, recover: .55, close: true, yawOffset: .4, aim: 'chest' }),
    attack('Attack_Combo_02', [1.55, 2.95], [strike(1.5, 1.76, 'blade', 12, 22), strike(2.3, 2.66, 'blade', 20, 40, { type: 'heavy' })],
      { cooldown: 7, recover: .75, armor: true, tempo: [1.3, 1.05, 1.5] }),
    attack('Attack_Staff_Uppercut', [1.2, 2.4], [strike(.85, 1.12, 'blade', 17, 34, { type: 'heavy', low: true })],
      { cooldown: 5, recover: .7, aim: 'belly', tempo: [1.2, 1.05, 1.45] }),
    attack('Special_Charge', [3, 5.2], [strike(2.0, 2.32, 'blade', 21, 40, { type: 'heavy' })],
      { cooldown: 9, armor: true, advance: [1.05, 2.05, 2.6], recover: 1, tempo: [1.15, 1, 1.35] }),
    attack('Special_Energy_Release', [1.2, 3.4], [shock(1.02, 'ground_impact', 17, 3.6)],
      { cooldown: 9, phase: 2, armor: true, recover: 1.1, tempo: [1.1, 1, 1.35] }),
    attack('Special_Seal_Activation', [2.5, 5.5], [shock(2.26, 'chest_seal', 18, 5.25)],
      { cooldown: 10, phase: 2, recover: 1.6, tempo: [1, 1, 1.2] }),
    // round 5: Mixamo mace/club attacks on the existing staff. Windows measured on staff_blade
    // speed relative to the hips at game scale (0.87), 30 Hz, ignoring the first 0.15 s of mixer settle.
    // Downward: the smash 0.80-1.02, reach 2.44 m; Horizontal: the sweep 0.80-1.20, reach 1.83 m;
    // Combo 1H: three cuts 0.60-0.85 / 1.10-1.57 / 2.00-2.47 and a heavier close 2.63-2.93;
    // Heavy Swing: long telegraph, the blow 2.40-2.70. 2H idle was not used (one-handed staff grip).
    attack('Mace_Downward', [1.6, 3.0], [strike(.8, 1.02, 'blade', 22, 48, { type: 'heavy', parryable: false })],
      { cooldown: 5, recover: .8, aim: 'head', tempo: [1.05, 1, 1.4] }),
    attack('Mace_Horizontal', [1.3, 2.5], [strike(.8, 1.2, 'blade', 16, 30)],
      { cooldown: 3.5, recover: .55, aim: 'shoulders', chain: { at: 1.35, next: ['Attack_Staff_Swing_Left', 'Mace_Downward', 'Attack_Staff_Thrust'] } }),
    attack('Mace_Combo_1H', [1.4, 2.6],
      [strike(.6, .85, 'blade', 12, 22), strike(1.1, 1.57, 'blade', 13, 24),
        strike(2.0, 2.47, 'blade', 16, 30), strike(2.63, 2.93, 'blade', 18, 34, { type: 'heavy' })],
      { cooldown: 7, recover: .65, advance: [.2, 3.2, 2.2], tempo: [1.15, 1.05, 1.4] }),
    attack('Mace_Heavy_Swing', [1.2, 2.4], [strike(2.4, 2.7, 'blade', 24, 50, { type: 'heavy', parryable: false })],
      { cooldown: 8, armor: true, recover: 1.05, aim: 'chest', tempo: [1, 1, 1.3] })
  ];
  // Body points of Sîn (bone, metres of margin above it) a strike is shaped toward.
  const AIM = { head: ['head', .02], shoulders: ['upperarm_r', 0], chest: ['spine_03', 0], belly: ['spine_01', 0], legs: ['calf_l', .05] };
  // Full-body height correction limits: pelvis drop (m, feet stay planted by leg IK), spine-chain pitch (rad,
  // two-handed / one-handed strike), arm pitch (rad), and the share of the spine angle the neck gives back.
  const BODY = { pelvis: .39, pelvisShare: .32, spine2h: .66, spine1h: .36, arm: .55, neck: .45, chain: [['Spine_01', .4], ['Spine_02', .35], ['Chest', .25]] };
  // Sîn's damage bonuses: charged heavy (hold), dodge counter, critical blow on a broken guard.
  const BONUS = { charge: .75, chargePosture: 1, guardBreakAt: .95, counter: 1.25, critical: 2, perfectDodge: .2, slow: .32, slowTime: .9 };
  const LOCKED = new Set(['awakening', 'intro', 'heroFalling', 'lost', 'deathKneel', 'deathFinal', 'opening', 'return']);
  const BODILESS = new Set(['deathKneel', 'deathFinal', 'opening', 'return', 'won']);
  const LOOPS = new Set(['Idle', 'Combat_Idle', 'Enraged_Idle', 'Walk_Forward', 'Run_Forward',
    'Walk_Backward', 'Strafe_Left', 'Strafe_Right', 'Block_Idle', 'Death_Idle', 'Stun_Loop']);
  const SCRIPTS = ['Cinematic_Awakening', 'Cinematic_Intro', 'Phase_Transition', 'Stagger',
    'Guard_Break', 'Parry', 'Knockdown', 'Get_Up', 'Stun_Recovery', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Special_Roar',
    'Block_Impact', 'Hit_Light_Front', 'Hit_Light_Back', 'Hit_Light_Left', 'Hit_Light_Right', 'Hit_Heavy',
    'Death_Kneel', 'Death_Final'];
  const SOCKETS = {
    blade: ['staff_base', 'staff_blade', .28], crown: ['staff_crown', 'staff_tip', .32],
    claw_l: ['Hand_L', 'claw_l', .28], foot_l: ['Foot_L', 'foot_l', .29]
  };
  const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  const wrap = t => Math.atan2(Math.sin(t), Math.cos(t));
  const mix = (a, b, t) => a + (b - a) * t;

  function presentation(retry, skip, toggleLock) {
    const element = document.createElement('section');
    element.className = 'covenant';
    element.dir = 'rtl';
    element.dataset.view = 'dormant';
    const bar = (name, marker = '') => `<div class="covenant-life ${name}" role="meter" aria-label="${name === 'sin' ? 'صحة سين' : 'صحة حارس العهد'}" aria-valuemin="0" aria-valuemax="100"><i></i><b></b>${marker}</div>`;
    element.innerHTML = `<div class="covenant-hero"><span aria-hidden="true">☾</span>${bar('sin')}</div>
      <div class="covenant-boss"><strong>حارس العهد</strong>${bar('guardian', '<em></em>')}<div class="covenant-posture"><i></i></div>
      <small></small></div><button class="covenant-lock" type="button" aria-pressed="false" aria-label="تثبيت الكاميرا على الحارس">◎</button><button class="covenant-skip" type="button">تخطي المشهد</button>
      <p class="covenant-dialog">${DIALOG}</p><div class="covenant-defeat"><strong>سقط سين</strong>
      <button type="button">إعادة المحاولة</button></div><p class="covenant-objective">اعبر بوابة إركالا</p>`;
    document.body.append(element);
    const values = ['.sin', '.guardian'].map(selector => {
      const el = element.querySelector(selector);
      return { el, lag: el.firstElementChild, fill: el.children[1], value: 1, target: 1, wait: 0 };
    });
    const post = element.querySelector('.covenant-posture i');
    const hint = element.querySelector('small');
    element.querySelector('.covenant-defeat button').addEventListener('click', retry);
    element.querySelector('.covenant-skip').addEventListener('click', skip);
    const lock = element.querySelector('.covenant-lock');
    lock.addEventListener('click', toggleLock);
    return {
      update(dt, state, hero, boss, move, objective, lockedOn) {
        const focus = state === 'awakening' || state === 'intro' || state === 'deathKneel' || state === 'deathFinal' ||
          state === 'opening' || state === 'return' || state === 'heroFalling' || state === 'lost';
        document.body.classList.toggle('covenant-cutscene', focus);
        const view = state === 'phase' ? 'active' : state;
        if (element.dataset.view !== view) element.dataset.view = view;
        const pressed = String(lockedOn);
        if (lock.getAttribute('aria-pressed') !== pressed) lock.setAttribute('aria-pressed', pressed);
        element.classList.toggle('has-objective', objective);
        element.classList.toggle('critical', hero.state.health / hero.maximum <= .25);
        element.classList.toggle('broken', boss.state.broken);
        element.classList.toggle('unblockable', !!move?.hits.some(hit => hit.blockable === false || hit.parryable === false));
        const label = move?.hits.some(hit => hit.blockable === false) ? 'موجة روحية — ابتعد أو راوغ' :
          move?.hits.some(hit => hit.parryable === false) ? 'ضربة ساحقة — راوغ' : boss.state.broken ? 'انكسر دفاع الحارس' : '';
        if (hint.textContent !== label) hint.textContent = label;
        for (let i = 0; i < values.length; i++) {
          const row = values[i], unit = i ? boss : hero, fraction = unit.state.health / unit.maximum;
          if (fraction !== row.target) {
            row.wait = .28;
            row.target = fraction;
            row.fill.style.transform = 'scaleX(' + fraction + ')';
            row.el.setAttribute('aria-valuenow', String(Math.ceil(fraction * 100)));
          }
          row.wait -= dt;
          if (row.wait <= 0 || row.value < fraction) row.value = mix(row.value, fraction, 1 - Math.exp(-dt * 6));
          row.lag.style.transform = 'scaleX(' + row.value + ')';
        }
        post.style.transform = 'scaleX(' + (boss.state.posture / boss.postureMaximum) + ')';
      },
      remove() { element.remove(); document.body.classList.remove('covenant-cutscene'); }
    };
  }

  function mount({ T, model, animations, world, arena, checkpoint, hero, gate, architecture, renderer }) {
    const C = root.SinCombat, vitals = C.createVitals(VITALS);
    const actor = new T.Group();
    actor.name = 'U1_Guardian_of_the_Covenant';
    actor.scale.x = -1; // U1's reflection is cancelled for the authored character.
    const stand = arena.clone();
    stand.x += TUNING.standOffset;
    actor.position.copy(stand);
    const space = new T.Group();
    space.name = 'U1_Covenant_Effects';
    // Compute the authored feet in model space before the skin inherits the
    // mirrored chapter transform and the underworld's large elevation offset.
    model.updateMatrixWorld(true);
    const rigMesh = model.getObjectByName('Guardian_Skinned_Body');
    const skinBounds = new T.Box3().setFromObject(rigMesh, true);
    model.scale.setScalar(TUNING.scale);
    model.position.y = -skinBounds.min.y * TUNING.scale;
    world.add(actor, space);
    actor.add(model);
    actor.rotation.y = Math.PI / 2; // the mirrored arena is approached from world -X.
    model.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });

    const nodes = new Map();
    model.traverse(o => { if (o.name) nodes.set(o.name, o); });
    const required = ['Guardian_Staff', 'weapon_r', 'weapon_l', 'staff_blade', 'staff_crown', 'staff_tip', 'staff_base',
      'chest_seal', 'body_hit', 'head_hit', 'Pelvis', 'ground_impact', 'Foot_L', 'Foot_R', 'foot_l', 'claw_l', 'Hand_L'];
    if (required.some(name => !nodes.has(name))) throw new Error('Guardian sockets missing: ' + required.filter(name => !nodes.has(name)).join(', '));
    const staff = nodes.get('Guardian_Staff'), grip = nodes.get('weapon_r');
    const gripLocal = staff.position.clone(), gripRotation = staff.quaternion.clone(), gripScale = staff.scale.clone();
    const mixer = new T.AnimationMixer(model), actions = new Map(), clips = new Map(animations.map(clip => [clip.name, clip]));
    // round 5 Mixamo clips (optional): light / heavy hit reactions, knockback fall, get-up
    const MIX = ['React_Light_Head', 'React_Big_Head', 'React_Big_Stomach', 'Fall_Back', 'Rise_Getting_Up_A',
      'Mace_Combo_1H', 'Mace_Heavy_Swing', 'Mace_Downward', 'Mace_Horizontal'];
    for (const name of MIX) if (clips.has(name)) {
      const a = mixer.clipAction(clips.get(name)); a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; actions.set(name, a);
    }
    const hasMix = name => actions.has(name);
    for (const name of [...LOOPS, ...SCRIPTS, ...ATTACKS.map(a => a.name)]) {
      if (actions.has(name)) continue;
      const clip = clips.get(name);
      if (!clip && MIX.includes(name)) continue;
      if (!clip) throw new Error('Guardian clip missing: ' + name);
      const a = mixer.clipAction(clip);
      if (!LOOPS.has(name)) { a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; }
      actions.set(name, a);
    }
    // Skinned vertex geometry stays shared and is never reauthored.
    const emission = new Map();
    model.traverse(o => {
      if (o.isMesh && o.material?.name?.endsWith('_Emission')) emission.set(o.material, o.material.emissiveIntensity);
    });
    let clipName, action, animationTime, actionComplete, phase = 'dormant', phaseNumber = 1;
    let fighter, exitTarget, lastContext, hud, paused = false, seen = false, defeated = false, objective = false;
    let attackTime = 0, timer = 0, now = 0, cooldown = 0, staggerUntil = 0, lockOn = false;
    let selected, hitStop = 0, impulse = 0, flash = 0, strikeBody = 'watch', lastAttacks = [], decision = 0;
    let motionTotal = 0, guardUntil = 0, pendingCounter = false, retryPolicy = false;
    let recoverUntil = 0, heroStreak = 0, lastHeroHit = -9, slowTime = 0, guardHold = 0;
    // round 3 reactions: knockdown / get-up after a critical, stun after a posture break, a sway-dodge read off
    // Sîn's wind-up, the enraged roar between strings
    let evadeReady = 0, evadeSide = 0, roarReady = 0, stunUntil = 0;
    const REACTING = new Set(['stagger', 'recoil', 'guardImpact', 'down', 'rise', 'stun', 'evade', 'taunt']);
    let chainDepth = 0, orbit = 0, lastBearing = null, chainsOn = true;
    const trace = { on: false, path: [], aim: null };            // combat lab: weapon path + locked aim point
    const nextReady = new Map(), log = [], seenStrikes = new Set(), vector = () => new T.Vector3();
    const [heroLocal, playerWorld, bossWorld, contact, contactLocal, desired, direction, chest, gateGlow] = Array.from({ length: 9 }, vector);
    const velocity = vector(), localVelocity = vector(), normal = vector(), axeLast = vector(), axePoint = vector();
    const trauma = vector(), floorTip = vector(), pointOffset = vector(), localInversion = new T.Matrix4();
    let bladeEvent = null, axeHeight = Infinity, hasAxeSample = false;
    let groundVelocity = vector(), groundPrev = vector(), groundCurr = vector();
    const previousA = vector(), previousB = vector(), currentA = vector(), currentB = vector(), shaft = vector();
    const sweepStartA = vector(), sweepStartB = vector(), sweepEndA = vector(), sweepEndB = vector();
    const pathStart = vector(), pathStop = vector(), staffPrev = vector(), staffVelocity = vector();
    const staffRest = new T.Quaternion().setFromAxisAngle(new T.Vector3(.4, 0, 1).normalize(), Math.PI / 2);
    const restTip = vector(), restBlade = vector();
    const wave = { position: vector(), variant: 'spirit', age: 0, maximum: 0, old: 0, radius: 0, strike: null, hit: false };
    // Sîn Advanced VFX Engine (vfx/sin-vfx-combat.js) when it is loaded; the original layer otherwise.
    const gfxTier = () => root.SinGfx?.tier() || 'high';
    const fx = root.SinVFXCombat && renderer ? root.SinVFXCombat.create(T, space, gfxTier, { renderer }) : root.SinCombatVFX.create(T, space, gfxTier);
    fx.guardian?.(actor, nodes);
    fx.bindWeapon(staff, ['blade', 'crown']);
    const axe = root.SinHero?.resolveRig(hero).axe;
    if (axe) fx.bindWeapon(axe, ['axe']);
    const cameraFrom = vector(), cameraTo = vector(), aimFrom = vector(), aimTo = vector(), cameraDirection = vector();
    const cameraPosition = vector(), cameraAim = vector(), cameraPivot = vector();
    let deathYawFrom = 0, deathYawTo = 0;
    const guardianBox = { minx: 0, maxx: 0, miny: 0, maxy: 0, minz: 0, maxz: 0 };
    let frameNear = 0;
    // round 2 combat camera (GoW over-the-shoulder): close behind Sîn's right shoulder, Sîn on the left third, the
    // Guardian framed past him; the bearing eases toward the Guardian (soft lock). Finishers and rage punch in and
    // slow the whole game for a beat (window.__sinCombatSlow, read by the main loop).
    // round 5b: the round-2 framing is back (whole Guardian in view, pull-back up close, aim between Sîn and him), but
    // every speed is the base follow camera's: position 8/s, yaw 10/s while the player steers, blend and dolly 4/s
    // (CAM_ZOOM), auto-turn at the base run-follow 3.4/s capped at its 3.9 rad/s, and only once the Guardian drifts
    // outside the middle of the frame. The player's camera drag always wins; the assist resumes after the base 0.9 s.
    const SAME_CAMERA = false;
    const CAMSPD = { blend: 4, follow: 8, steer: 10, turn: 3.4, maxTurn: 3.9, dead: .32, near: 2.2 };
    const OTS = { back: 2.55, backNear: .75, up: 1.5, upNear: .32, side: 1.2, lead: .62, aim: .34, aimLock: .46, turn: 2.4, follow: 6.5, punchIn: .26 };
    const ots = { w: 0, yaw: null, pos: new T.Vector3(), aim: new T.Vector3(), fresh: true, punch: 0, slow: 0, slowFor: 0, slowScale: 1 };
    function cinematicBeat(kind) {
      // round 3: the beat is a short accent, not a slowdown (the old .25-.42 x for up to .45 s, on every whirlwind and
      // leap, read as the fight dragging): whirlwind no slow-mo, leap .7 x for 80 ms, rage .55 x for .2 s
      const B = { spin: [1, 0, .5], leap: [.7, .08, .8], rage: [.55, .2, 1] }[kind] || [1, 0, .35];
      ots.slowScale = Math.min(ots.slowScale, B[0]); ots.slowFor = Math.max(ots.slowFor, B[1]); ots.punch = Math.max(ots.punch, B[2]);
      impulse = Math.max(impulse, kind === 'rage' ? .2 : .15);
    }
    function cinematicStep(realDt) {
      ots.punch *= Math.exp(-realDt * 2.6);
      if (ots.slowFor > 0) ots.slowFor -= realDt;
      else ots.slowScale += (1 - ots.slowScale) * (1 - Math.exp(-realDt * 14));
      if (ots.slowScale > .995 && ots.slowFor <= 0) ots.slowScale = 1;
      root.__sinCombatSlow = ots.slowScale === 1 ? 1 : ots.slowScale;
    }
    let revealed = 0, cameraBlend = 0, cinematic = false, dropTime = -1;

    const volume = (name, a, b, radius) => ({ name, start: a, end: b, a: vector(), b: vector(), radius });
    const bossVolumes = [volume('seal', 'chest_seal', 'chest_seal', .27), volume('head', 'head_hit', 'head_hit', .38),
      volume('torso', 'Pelvis', 'body_hit', .68), volume('torsoTabard', 'Tabard_01', 'Tabard_03', .36),
      volume('torsoCoat', 'Coat_Back_01', 'Coat_Back_02', .36), volume('leftLeg', 'Foot_L', 'Thigh_L', .38),
      volume('rightLeg', 'Foot_R', 'Thigh_R', .38), volume('leftArm', 'Hand_L', 'UpperArm_L', .28),
      volume('rightArm', 'Hand_R', 'UpperArm_R', .28)];
    for (const v of bossVolumes) v.boss = true;
    const heroVolumes = [volume('torso', 'pelvis', 'spine_03', .32),
      volume('head', 'head', 'head', .24), volume('legL', 'calf_l', 'thigh_l', .22),
      volume('legR', 'calf_r', 'thigh_r', .22), volume('armL', 'hand_l', 'upperarm_l', .17),
      volume('armR', 'hand_r', 'upperarm_r', .17)];
    const heroNodes = new Map();
    const radius = TUNING.radius;
    // ---- full-body pose layer (height correction + additive hit reactions), solved in the model's own space:
    // the actor is mirrored (scale.x = -1), the model below it is not, so every rotation here stays proper.
    const touched = new Map(), modelBaseY = model.position.y, modelScale = TUNING.scale;
    for (const n of ['Spine_01', 'Spine_02', 'Chest', 'Neck', 'Head', 'UpperArm_R', 'UpperArm_L',
      'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R']) touched.set(nodes.get(n), { q: new T.Quaternion(), on: false });
    const legs = ['L', 'R'].map(s => ({ thigh: nodes.get('Thigh_' + s), shin: nodes.get('Shin_' + s), foot: nodes.get('Foot_' + s), goal: vector(), q: new T.Quaternion() }));
    const strikeOrigin = vector(), strikeReach = vector(), strikeAxis = vector();
    const strikeLocalAxis = vector(), offHand = vector(), shaftStart = vector(), shaftEnd = vector();
    const parentRotation = new T.Quaternion(), strikeRotation = new T.Quaternion(), qA = new T.Quaternion(), qB = new T.Quaternion();
    const ikA = vector(), ikB = vector(), ikC = vector(), ikN = vector(), ikD = vector(), ikK = vector(), UP = new T.Vector3(0, 1, 0);
    let strikeHeight = 0, strikeAim = 'chest';
    const bodyFlinch = { t: 9, axis: vector(), amp: 0 };
    const posedAim = vector();
    const physicalContacts = { heroHits: 0, guardianHits: 0, heightAdjusted: 0, lastWeaponHeight: null };
    const at = (node, out) => nodes.get(node).getWorldPosition(out);
    const local = (node, out) => space.worldToLocal(at(node, out));
    function refresh(volumes, rig) {
      for (const v of volumes) {
        rig.get(v.start).getWorldPosition(v.a);
        rig.get(v.end).getWorldPosition(v.b);
      }
      return volumes;
    }
    function restorePose() {
      for (const [bone, saved] of touched) if (saved.on) { bone.quaternion.copy(saved.q); saved.on = false; }
      model.position.y = modelBaseY;
    }
    function keep(bone) {
      const saved = touched.get(bone);
      if (saved && !saved.on) { saved.q.copy(bone.quaternion); saved.on = true; }
    }
    // model-space helpers (positions in model units, rotations of the bone chain below the model)
    function modelPoint(bone, out) { return model.worldToLocal(bone.getWorldPosition(out)); }
    function modelRotation(bone, out) {
      out.identity();
      for (let o = bone; o && o !== model; o = o.parent) out.premultiply(o.quaternion);
      return out;
    }
    // rotate `bone` by `angle` about a model-space axis
    function turnBone(bone, axis, angle) {
      if (Math.abs(angle) < 1e-5) return;
      keep(bone);
      modelRotation(bone.parent, parentRotation).invert();
      strikeLocalAxis.copy(axis).applyQuaternion(parentRotation).normalize();
      bone.quaternion.premultiply(strikeRotation.setFromAxisAngle(strikeLocalAxis, angle));
      bone.updateMatrixWorld(true);
    }
    // swing `bone` so that the direction `from` (model space) points along `to`
    function aimBone(bone, from, to) {
      qA.setFromUnitVectors(from.normalize(), to.normalize());
      keep(bone);
      modelRotation(bone.parent, parentRotation);
      qB.copy(parentRotation).invert().multiply(qA).multiply(parentRotation);
      bone.quaternion.premultiply(qB);
      bone.updateMatrixWorld(true);
    }
    // analytic two-bone leg IK: the foot returns to `goal` (model space), the knee keeps its bend plane,
    // the foot keeps its authored orientation
    function legIK(leg) {
      modelRotation(leg.foot, leg.q);
      modelPoint(leg.thigh, ikA); modelPoint(leg.shin, ikB); modelPoint(leg.foot, ikC);
      const l1 = ikA.distanceTo(ikB), l2 = ikB.distanceTo(ikC);
      ikD.subVectors(leg.goal, ikA);
      const d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, ikD.length()));
      ikN.crossVectors(ikK.subVectors(ikB, ikA), strikeReach.subVectors(ikC, ikA));
      if (ikN.lengthSq() < 1e-8) ikN.set(1, 0, 0);
      ikN.normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
      // n = (knee - hip) x (foot - hip): the knee lies at a negative turn about n from the hip-to-foot line
      ikD.normalize().applyAxisAngle(ikN, -angle);                                              // new knee direction
      aimBone(leg.thigh, ikK.subVectors(ikB, ikA), ikD);
      modelPoint(leg.shin, ikB); modelPoint(leg.foot, ikC);
      aimBone(leg.shin, ikK.subVectors(ikC, ikB), ikD.subVectors(leg.goal, ikB));
      // restore the authored foot orientation (world sole stays on the floor)
      keep(leg.foot);
      modelRotation(leg.foot.parent, parentRotation).invert();
      leg.foot.quaternion.copy(parentRotation.multiply(leg.q));
      leg.foot.updateMatrixWorld(true);
    }
    function sampleAttack(name, blend = .18, offset = 0) {
      restorePose();
      if (clipName === name && LOOPS.has(name)) return;
      const next = actions.get(name);
      if (action === next) action.stop();
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      next.time = offset;
      if (action && action !== next) next.crossFadeFrom(action, blend, false);
      action = next;
      clipName = name;
      animationTime = offset;
      actionComplete = false;
    }
    // Locomotion loops play at the rate that keeps the planted foot still at the speed the body travels.
    function locomote(name, speed) {
      sampleAttack(name);
      action.setEffectiveTimeScale(Math.min(2, Math.max(.6, speed / GAIT.authored[name])));
    }
    function transition(state, name, blend) {
      timer = 0;
      phase = state;
      if (name) sampleAttack(name, blend);
    }
    function emit(type, result, attackName = clipName) {
      const event = { type, at: +now.toFixed(3), attack: attackName, damage: result?.damage || 0,
        result: result?.kind || null, region: result?.region || null, hp: fighter?.vitals.state.health, bossHP: vitals.state.health };
      log.push(event);
      if (log.length > 120) log.shift();
      // The same real contact event can later trigger sound and haptics.
      fighter?.events.emit('covenant:' + type, event);
    }
    function save() {
      try {
        const pose = defeated ? { actor: actor.position.toArray(), yaw: actor.rotation.y,
          staff: staff.position.toArray(), rotation: staff.quaternion.toArray(), scale: staff.scale.toArray() } : null;
        localStorage.setItem(TUNING.save, JSON.stringify({ defeated, seen, health: fighter?.vitals.state.health || 100, pose }));
      }
      catch (_) { /* Continue playing if storage is disabled. */ }
    }
    function read() {
      try { return JSON.parse(localStorage.getItem(TUNING.save)) || {}; }
      catch (_) { return {}; }
    }
    function restoreStaff() {
      if (staff.parent !== grip) grip.add(staff);
      staff.position.copy(gripLocal);
      staff.quaternion.copy(gripRotation);
      staff.scale.copy(gripScale);
      dropTime = -1;
    }
    function releaseStaff() {
      local('Guardian_Staff', staffVelocity).sub(staffPrev).multiplyScalar(64);
      staffVelocity.y = Math.max(.45, Math.min(1.4, staffVelocity.y));
      staffVelocity.x *= .32;
      staffVelocity.z *= .32;
      space.attach(staff);
      dropTime = 0;
      emit('weapon_release');
    }
    function updateDrop(dt) {
      if (dropTime < 0) return;
      dropTime += dt;
      staffVelocity.y -= dt * 9.8;
      staff.position.addScaledVector(staffVelocity, dt);
      const weight = 1 - Math.exp(-dt * (dropTime < .55 ? 2 : 7));
      staff.quaternion.slerp(staffRest, weight);
      const foot = Math.min(local('staff_tip', restTip).y, local('staff_blade', restBlade).y);
      if (foot < stand.y + .14) {
        staff.position.y += stand.y + .14 - foot;
        staffVelocity.multiplyScalar(.6);
        staffVelocity.y = 0;
      }
    }
    function reset(place = true) {
      restoreStaff();
      fx.clear();
      fighter?.combat.reset();
      fighter?.combat.fight(null);
      fighter?.vitals.reset();
      vitals.reset();
      actor.position.copy(stand);
      actor.visible = true;
      paused = false;
      actor.rotation.y = Math.PI / 2;
      defeated = objective = false;
      selected = wave.strike = null;
      bladeEvent = null;
      axeHeight = Infinity;
      hasAxeSample = false;
      wave.radius = wave.old = 0;
      phaseNumber = 1;
      now = cooldown = staggerUntil = hitStop = impulse = flash = guardUntil = 0;
      recoverUntil = heroStreak = slowTime = guardHold = 0; lastHeroHit = -9;
      chainDepth = orbit = 0; lastBearing = null; bodyFlinch.t = 9;
      fx.cancelMove?.();
      physicalContacts.heroHits = physicalContacts.guardianHits = physicalContacts.heightAdjusted = 0;
      physicalContacts.lastWeaponHeight = null;
      revealed = cameraBlend = 0; ots.w = 0; ots.fresh = true; ots.punch = ots.slowFor = 0; ots.slowScale = 1; root.__sinCombatSlow = 1;
      cinematic = retryPolicy = pendingCounter = false;
      lockOn = false;
      strikeBody = 'watch';
      nextReady.clear();
      seenStrikes.clear();
      lastAttacks = [];
      decision = 0;
      time.reset();
      log.length = 0;
      gate()?.encounterPose(0);
      mixer.stopAllAction();
      action = null;
      clipName = null;
      sampleAttack('Cinematic_Awakening', 0);
      action.paused = true;
      mixer.update(0);
      for (const mat of emission.keys()) mat.emissiveIntensity = 0;
      transition('dormant');
      if (place && lastContext) {
        lastContext.onEncounterInput?.();
        world.localToWorld(fighter.root.position.copy(checkpoint));
        lastContext.setFacing(Math.PI / 2);
        lastContext.resetEncounterCamera?.();
      }
    }
    function bind(current) {
      if (fighter === current) return;
      if (!current?.vitals) return;
      fighter = current;
      fighter.model.traverse(o => { if (o.name) heroNodes.set(o.name, o); });
      for (const v of heroVolumes) {
        if (!heroNodes.has(v.start)) heroNodes.set(v.start, fighter.root);
        if (!heroNodes.has(v.end)) heroNodes.set(v.end, heroNodes.get(v.start));
      }
      exitTarget = fighter.combat.registerTarget({
        position: () => actor.getWorldPosition(bossWorld),
        alive: () => phase === 'active' && !!vitals.state.health,
        volumes: () => refresh(bossVolumes, nodes),
        validate: canContact,
        onHit: playerHit,
        // round 6: the bone a thrown axe rides when it bites into this volume (the volume's own start node)
        node: region => { const v = bossVolumes.find(x => x.name === region); return (v && nodes.get(v.start)) || actor; }
      });
      // round 2: Sîn's full moves and rage drive their own VFX (whirlwind ring, leap take-off, rage burst + aura)
      fighter.events.on('combat:finisher', e => { if (phase === 'active') { fx.heroMove?.(e.kind, e.phase, fighter.root.getWorldPosition(vector())); if (e.phase === 'impact' && e.kind === 'spin') cinematicBeat('spin'); } });
      fighter.events.on('combat:land', e => { if (phase === 'active' && (e.key === 'finJ' || e.key === 'mRunJump')) cinematicBeat('leap'); });
      fighter.events.on('hero:rage', e => { if (e.phase !== 'start') fx.rage?.(e.phase === 'burst', { root: fighter.root, model: fighter.model }); if (e.phase === 'burst' && phase === 'active') cinematicBeat('rage'); emit('rage', e.phase); });
      hud = presentation(retry, skip, toggleLock);
      const saved = read();
      seen = saved.seen === true;
      if (saved.defeated === true) {
        defeated = objective = true;
        vitals.reset(0);
        fighter.vitals.reset(saved.health);
        gate()?.encounterPose(1);
        sampleAttack('Death_Idle', 0);
        const pose = saved.pose;
        const valid = (values, size) => Array.isArray(values) && values.length === size && values.every(Number.isFinite);
        if (pose && valid(pose.actor, 3) && valid(pose.staff, 3) && valid(pose.rotation, 4) &&
            valid(pose.scale, 3) && Number.isFinite(pose.yaw)) {
          actor.position.fromArray(pose.actor);
          actor.rotation.y = pose.yaw;
          space.add(staff);
          staff.position.fromArray(pose.staff);
          staff.quaternion.fromArray(pose.rotation);
          staff.scale.fromArray(pose.scale);
        } else {
          actor.visible = false;
        }
        mixer.update(0);
        transition('won');
      }
    }
    function heroPosition() {
      fighter.root.getWorldPosition(playerWorld);
      return world.worldToLocal(heroLocal.copy(playerWorld));
    }
    function aiming() {
      const distance = actor.position.distanceTo(heroPosition());
      return distance <= TUNING.hearingRadius ? actor.getWorldPosition(bossWorld) : null;
    }
    function startCombat() {
      seen = true;
      save();
      revealed = 1;
      lastContext?.onEncounterInput?.();
      fighter.combat.fight({ aim: aiming, locked: () => lockOn && phase === 'active' });
      fighter.weapon.equip();
      cooldown = .85;
      transition('active', 'Combat_Idle');
      cameraBlend = .65;
      emit('start');
    }
    function skip() {
      if (phase !== 'intro' && phase !== 'awakening') return false;
      startCombat();
      return true;
    }
    function retry() {
      if (phase !== 'lost') return false;
      reset();
      retryPolicy = true;
      return true;
    }
    function turn(yaw, dt, speed = 2.7) {
      actor.rotation.y += Math.max(-speed * dt, Math.min(speed * dt, wrap(yaw - actor.rotation.y)));
    }
    function shift(dx, dz, p) {
      const x = actor.position.x + dx, z = actor.position.z + dz;
      if (Math.hypot(x - arena.x, z - arena.z) > TUNING.arenaRadius ||
          x < arena.x - 13.4 || Math.hypot(x - p.x, z - p.z) < radius + .5 ||
          !architecture(x, z, actor.position, radius * .7)) return false;
      actor.position.x = x;
      actor.position.z = z;
      return true;
    }
    function lineClear(a, b, pad = .08) {
      pathStart.copy(a);
      pathStop.copy(b);
      // Collision space is sampled sparingly along plausible melee paths.
      const length = Math.hypot(pathStop.x - pathStart.x, pathStop.z - pathStart.z);
      const steps = Math.max(1, Math.ceil(length / .65));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (!architecture(mix(pathStart.x, pathStop.x, t), mix(pathStart.z, pathStop.z, t), pathStart, pad)) return false;
      }
      return true;
    }
    function canContact(point) {
      heroPosition();
      world.worldToLocal(contactLocal.copy(point));
      return Math.hypot(contactLocal.x - heroLocal.x, contactLocal.z - heroLocal.z) < 2.7 &&
        lineClear(heroLocal, contactLocal);
    }
    function localDirection(out, from) {
      return out.copy(from).transformDirection(localInversion.copy(space.matrixWorld).invert());
    }
    function contactImpulse(point, amount) {
      // Lateral recoil on the actual blow vector, with no camera vibration in idle.
      trauma.set(point.x - fighter.root.position.x,0,point.z - fighter.root.position.z);
      if (trauma.lengthSq() > .002) trauma.normalize();
      impulse = amount;
    }
    function playerHit(info) {
      if (phase !== 'active') return null;
      const [damage, pressure] = HERO_DAMAGE[info.attack] || [info.damage, info.heavy ? 22 : 9];
      const broken = vitals.state.broken;
      const dx = heroLocal.x - actor.position.x, dz = heroLocal.z - actor.position.z;
      const alignment = (Math.sin(actor.rotation.y) * dx + Math.cos(actor.rotation.y) * dz) / (Math.hypot(dx, dz) || 1);
      const charge = info.charge || 0, guardBreak = charge >= BONUS.guardBreakAt;
      const critical = broken && info.heavy;                   // a heavy blow into a broken guard
      const guarded = (strikeBody === 'guard' || strikeBody === 'guardImpact') && !guardBreak;
      const R = fighter.combat.rage ? fighter.combat.rage() : null;   // Sîn's rage: x dmg, x posture
      const multiplier = (1 + BONUS.charge * charge) * (info.counter ? BONUS.counter : 1) * (R ? R.dmg : 1) *
        (critical ? BONUS.critical : broken && info.region === 'seal' ? 1.65 : 1);
      const push = pressure * (R ? R.posture : 1) * (1 + BONUS.chargePosture * charge) * (guardBreak && (strikeBody === 'guard' || strikeBody === 'guardImpact') ? 2.2 : 1);
      const result = C.resolveDamage(vitals, { damage, pressure: now < staggerUntil ? 0 : push,
        posture: now < staggerUntil ? 0 : push * 1.2, type: info.heavy ? 'heavy' : 'normal', parryable: false }, {
        invulnerable: strikeBody === 'down', blocking: guarded, alignment, multiplier
      }, info.point);
      if (!result) return null;
      result.region = info.region;
      result.critical = critical; result.charge = +charge.toFixed(2); result.counter = !!info.counter;
      physicalContacts.heroHits++;
      heroStreak = now - lastHeroHit < 1.6 ? heroStreak + 1 : 1;
      lastHeroHit = now;
      const surface = result.kind === 'block' ? 'metal' : info.region === 'seal' ? 'spirit' :
        /torso|head|Arm/.test(info.region) ? 'armor' : 'flesh';
      localDirection(localVelocity, info.weaponVelocity || info.dir);
      if (!info.ranged) fx.impact(space.worldToLocal(contactLocal.copy(info.point)), {   // the thrown axe brings its own grounded impact (sin-axe-fx)
        surface, velocity: localVelocity, normal: localDirection(normal, info.dir),
        strength: (info.attack === 'finJ' ? 1.52 : info.heavy ? 1.28 : .85) * (1 + .4 * charge), moon: !info.foot, floor: stand.y,
        kind: critical ? 'critical' : charge > .6 ? 'charged' : info.counter ? 'counter' : undefined
      });
      const knockdownHit = critical || (info.heavy && (charge >= .6 || /^(finH|finJ|mDown|mRunJump|axeThrowH)$/.test(info.attack)));
      if (critical) {
        // the critical blow ends the break: the Guardian recovers from it, the window is spent
        emit('critical', result, info.attack);
        staggerUntil = Math.min(staggerUntil, now + .35);
        vitals.recover(.2);
      }
      if (!result.killed && knockdownHit && strikeBody !== 'down' && strikeBody !== 'rise') {
        selected = wave.strike = null; fx.cancelMove?.();
        sampleAttack(hasMix('Fall_Back') ? 'Fall_Back' : 'Knockdown', .1);
        strikeBody = 'down';
        staggerUntil = now + 3.4;                              // no posture / flinch; invulnerable while down
        pendingCounter = false;
      }
      contactImpulse(info.point, info.heavy ? .135 : .055);
      hitStop = critical ? .08 : info.heavy ? .062 : .031;
      // local reaction on the contact frame, also through super armour: the torso gives along the blow
      localInversion.copy(model.matrixWorld).invert();
      bodyFlinch.axis.copy(info.dir).transformDirection(localInversion);
      bodyFlinch.axis.crossVectors(UP, bodyFlinch.axis.setY(0).normalize()).normalize();
      bodyFlinch.amp = result.kind === 'block' ? .05 : critical ? .3 : info.heavy ? .2 : .11;
      bodyFlinch.t = 0;
      flash = .22;
      emit('guardian-hit', result, info.attack);
      if (result.killed) {
        win();
      } else if (strikeBody === 'down' || strikeBody === 'rise') {
        // on the floor / getting up: the blow lands (damage, flinch), the clip goes on
      } else if (result.broken) {
        stagger();
      } else if (guardBreak && (strikeBody === 'guard' || strikeBody === 'guardImpact')) {
        // a full charge smashes the raised guard: the authored guard break, then he stands open
        selected = null; fx.cancelMove?.();
        sampleAttack('Guard_Break', .07);
        strikeBody = 'recoil';
        guardUntil = now + 1.5;
        recoverUntil = now + .5;
        pendingCounter = false;
      } else if (result.kind === 'block') {
        // a light blow is turned aside with the staff (Parry) every other time, a heavy one taken on the guard;
        // both lead into the counter
        const deflect = !info.heavy && decision % 2 === 0;
        sampleAttack(deflect ? 'Parry' : 'Block_Impact', deflect ? .06 : .075);
        strikeBody = 'guardImpact';
        pendingCounter = true;
      } else if ((!selected || info.heavy && !selected.armor && attackTime < selected.hits[0].from) &&
          !vitals.state.broken && now >= staggerUntil && now > guardUntil) {
        if (selected) {
          selected = null;
          cooldown = .8;
          fx.cancelMove?.();
        }
        const loc = wrap(Math.atan2(dx, dz) - actor.rotation.y);
        const frontal = Math.abs(loc) < .85;
        const name = frontal && info.heavy && hasMix('React_Big_Head') ? (decision % 2 ? 'React_Big_Stomach' : 'React_Big_Head') :
          frontal && !info.heavy && hasMix('React_Light_Head') && decision % 2 ? 'React_Light_Head' :
          info.heavy ? 'Hit_Heavy' : Math.abs(loc) < .85 ? 'Hit_Light_Front' :
          Math.abs(loc) > 2.28 ? 'Hit_Light_Back' : loc > 0 ? 'Hit_Light_Left' : 'Hit_Light_Right';
        sampleAttack(name, .08);
        strikeBody = 'recoil';
        guardUntil = now + 1.5;
      }
      return result;
    }
    function stagger() {
      selected = wave.strike = null;
      fx.cancelMove?.();

      strikeBody = 'stagger';
      sampleAttack('Stagger', .1);
      impulse = .17;
      staggerUntil = now + TUNING.staggerGrace;
      pendingCounter = false;
      cooldown = .58;
      emit('stagger');
    }
    function enemyHit(hit, point, along) {
      const p = fighter.root.position;
      const origin = world.localToWorld(bossWorld.copy(actor.position));
      direction.subVectors(p, origin);
      direction.y = 0;
      const range = direction.length();
      direction.normalize();
      const yaw = fighter.root.rotation.y;
      const alignment = -Math.sin(yaw) * direction.x - Math.cos(yaw) * direction.z;
      const result = C.resolveDamage(fighter.vitals, hit, {
        invulnerable: fighter.combat.invulnerable(), blocking: fighter.combat.blocking(), alignment,
        guardAge: fighter.combat.guardAge(), multiplier: fighter.combat.rage ? fighter.combat.rage().taken : 1
      }, point);
      if (!result) {
        // a dodge whose invulnerable frames had only just begun: perfect dodge, the Guardian slows briefly
        const tl = fighter.combat.timeline();
        if (tl.dodge && fighter.combat.invulnerable() && (tl.time ?? 9) <= tl.dodge[0] + BONUS.perfectDodge && slowTime <= 0) {
          slowTime = BONUS.slowTime;
          fx.perfectDodge?.(at('chest_seal', vector()).lerp(fighter.root.getWorldPosition(vector()).setY(fighter.root.position.y + 1.1), .85));
          emit('perfect-dodge');
        }
        emit('evaded');
        return;
      }
      if (!hit.wave) physicalContacts.guardianHits++;
      const impactType = result.kind === 'parry' ? 'parry' : result.kind === 'block' ? 'metal' :
        hit.type === 'spirit' ? 'spirit' : hit.socket === 'crown' ? 'armor' : 'flesh';
      const focusPoint = result.kind === 'parry' || result.kind === 'block' ? parryPoint(point) : point;
      fx.impact(space.worldToLocal(contactLocal.copy(focusPoint)), {
        surface: impactType, velocity: localDirection(localVelocity, along || direction),
        normal: localDirection(normal,direction), strength: hit.wave ? 1.32 : hit.socket === 'crown' || hit.type === 'heavy' ? .88 : .74, floor: stand.y
      });
      contactImpulse(focusPoint, result.kind === 'parry' ? .11 : hit.type === 'heavy' || hit.type === 'spirit' ? .17 : .085);
      emit('sin-hit', result);
      if (result.kind === 'parry') {
        fighter.combat.parried?.();                          // Sîn holds a counter-ready guard: the next cut counters
        if (now >= staggerUntil) {
          vitals.pressure(35);
          // A perfect parry always creates an opening; a full break exposes the seal.
          stagger();
        }
      } else if (result.killed) {
        selected = wave.strike = null;
        fx.clear();
        lastContext?.onEncounterInput?.();
        fighter.combat.die(direction);
        transition('heroFalling');
      } else {
        if (result.kind === 'block') fighter.combat.guardImpact(hit.type === 'heavy');
        else {
          // light strikes: additive flinch; heavy staff blows and waves: stumble; guard break / close heavy: knockdown
          fighter.combat.hit({ dir: direction, heavy: result.kind === 'break' || hit.type === 'heavy' && range < 2.4 || hit.wave > 4,
            medium: hit.type === 'heavy' || !!hit.wave, strength: Math.min(1.5, (hit.damage || 12) / 13) });
          if (result.broken) fighter.vitals.recover(.4);
        }
        hitStop = hit.type === 'heavy' ? .055 : .027;
      }
    }
    function parryPoint(point) {
      // round 4: on Sîn's shield the sparks fly off its face (between the boss and the blow's contact)
      const shield = fighter.combat.shieldPoint?.();
      if (shield) return axePoint.copy(shield).lerp(point, .25);
      const [base, tip] = fighter.combat.axeContact();
      axePoint.subVectors(tip,base);
      const t = axePoint.dot(pointOffset.subVectors(point,base)) / Math.max(.0001,axePoint.lengthSq());
      axePoint.multiplyScalar(Math.max(0,Math.min(1,t))).add(base);
      return point.distanceToSquared(axePoint) < .31 ? axePoint.lerp(point,.38) : point;
    }
    function waveStart(hit) {
      const earth = hit.socket === 'ground_impact';
      local(earth ? 'staff_blade' : hit.socket,wave.position);
      contactLocal.copy(wave.position);
      wave.position.y = stand.y + .045;
      wave.age = wave.old = wave.radius = 0;
      wave.maximum = hit.wave;
      wave.strike = hit;
      wave.hit = false;
      wave.variant = earth ? 'ground' : 'spirit';
      if (earth) {
        if (fx.groundStrike) fx.groundStrike(wave.position, { strength: hit.wave > 4 ? 1.52 : 1.27, waveRadius: hit.wave, leap: selected?.name === 'Special_Leap_Slam', floor: stand.y });
        else fx.impact(wave.position,{surface:'stone',velocity:groundVelocity,strength:hit.wave>4?1.52:1.27,fracture:true});
        world.localToWorld(contact.copy(wave.position));
        contactImpulse(contact,hit.wave>4?.21:.17);
        hitStop = hit.wave>4?.055:.04;
        emit('ground-impact');
        if (selected?.name === 'Special_Leap_Slam') emit('leap_land');
      } else {
        fx.impact(contactLocal,{surface:'spirit',strength:1.36,floor:stand.y});
        emit('seal-release');
      }
    }
    function advanceWave(dt,p) {
      if (!wave.strike) { fx.shockwave(null); return; }
      wave.old = wave.radius;
      wave.age += dt;
      wave.radius = Math.min(wave.maximum,wave.age*12);
      fx.shockwave(wave.position,wave.radius,wave.maximum,wave.variant);
      const d = Math.hypot(p.x-wave.position.x,p.z-wave.position.z);
      if (!wave.hit && d+.33>=wave.old && d-.33<=wave.radius && p.y-wave.position.y<.95 &&
          lineClear(wave.position,p)) {
        wave.hit = true;
        world.localToWorld(contact.copy(p));
        enemyHit(wave.strike,contact);
      }
      if (wave.radius>=wave.maximum) wave.strike=null;
    }
    function startMove(move, chained = false) {
      selected = move;
      strikeBody = 'attack';
      chainDepth = chained ? chainDepth + 1 : 0;
      // Lock the body point of Sîn this strike is shaped toward at commitment (height only: a later dodge
      // never drags the strike after him, and the contact volumes never widen).
      const [bone, margin] = AIM[move.aim] || AIM.chest;
      (heroNodes.get(bone) || fighter.root).getWorldPosition(posedAim);
      strikeAim = move.aim;
      strikeHeight = Math.max(fighter.root.position.y + .3, posedAim.y + margin);
      if (trace.on) { trace.path.length = 0; trace.aim = [posedAim.x, strikeHeight, posedAim.z]; }
      attackTime = motionTotal = 0;
      seenStrikes.clear();
      nextReady.set(move, now + move.cooldown);
      lastAttacks.unshift(move);
      lastAttacks.length = Math.min(3, lastAttacks.length);
      sampleAttack(move.name, chained ? .2 : .15);
      fx.attack?.(move, phaseNumber);
      emit('telegraph');
    }
    // Utility selection. Every candidate in reach scores on how well the hero's distance fits its range, on
    // what Sîn visibly does (his animation state, never his input), on how he moves around the Guardian, and
    // against repetition; a small deterministic variety term breaks ties so patterns do not loop.
    function utility(a, distance, angle) {
      const ideal = (a.range[0] + a.range[1]) / 2, heroState = fighter.combat.state();
      const recent = lastAttacks.indexOf(a);
      let score = -Math.abs(distance - ideal) * .8 + (a.phase === 2 ? .45 : 0) + (a.counter ? 2 : 0);
      if (recent === 1) score -= .9; else if (recent === 2) score -= .4;
      if (a.close && distance < 1.9) score += 1.1;                       // Sîn inside the staff: claws, low sweep
      if (a.wide && orbit > .75) score += 1.5;                           // Sîn circling: the wide spin
      if (heroState === 'block' && (a.armor || a.hits.some(h => h.parryable === false || h.low))) score += .9;
      if (/^(atk|fin)/.test(heroState) && a.armor) score += .6;          // trades through a committed swing
      if (heroState === 'dodge' && a.range[1] > 2.8) score += .5;        // long reach punishes a retreat
      if (Math.abs(angle) > .7 && a.angle) score += .8;
      return score + Math.sin(decision * 2.39996 + ATTACKS.indexOf(a) * 1.618) * .45;
    }
    function available(a, distance, angle, gate = true) {
      return !(phaseNumber < (a.phase || 1) || a.counter && !pendingCounter || gate && (nextReady.get(a) || 0) > now ||
        Math.abs(angle) > (a.angle ?? .95) || distance < a.range[0] || distance > a.range[1]);
    }
    function pickMove(distance, angle, grounded) {
      if (!grounded) return null;
      let best = null, highest = -Infinity;
      for (const a of ATTACKS) {
        if (!actions.has(a.name) || !available(a, distance, angle) || lastAttacks[0] === a) continue;
        const score = utility(a, distance, angle);
        if (score > highest) { best = a; highest = score; }
      }
      decision++;
      return best;
    }
    // continue a string: only while Sîn is still in reach of a follow-up, at most three strikes, more often enraged
    function chainNext(move, p) {
      if (chainDepth >= 2 || now < staggerUntil) return false;
      const roll = (Math.sin(decision * 12.9898 + now * 78.233) * 43758.5453) % 1;
      decision++;
      if (Math.abs(roll) > (phaseNumber === 2 ? .85 : .65)) return false;
      const dx = p.x - actor.position.x, dz = p.z - actor.position.z;
      const distance = Math.hypot(dx, dz), angle = wrap(Math.atan2(dx, dz) - actor.rotation.y);
      let best = null, highest = -Infinity;
      for (const name of move.chain.next) {
        const a = ATTACKS.find(x => x.name === name);
        if (!a || !available(a, distance, Math.min(Math.abs(angle), .9), false)) continue;
        const score = utility(a, distance, angle);
        if (score > highest) { best = a; highest = score; }
      }
      if (!best) return false;
      startMove(best, true);
      emit('chain');
      return true;
    }
    function sampleSocket(socket, outA, outB) {
      const [a, b] = SOCKETS[socket];
      at(a, outA);
      at(b, outB);
      if (socket === 'blade') outA.addScaledVector(at('staff_crown', shaft).sub(outB).normalize(), .32);
    }
    // Target-aware, full-body strike correction. The striking staff end (or claw) is brought down to the body
    // point of Sîn locked at commit: first the pelvis drops with both feet planted (knees bend through leg IK),
    // then the spine chain pitches forward over the hips (shoulders, arms and both hands on the staff follow, so
    // the grip is untouched), and only a one-handed strike adds shoulder pitch for what is left. The neck gives
    // part of the spine angle back so the head stays on the target. The envelope starts in the anticipation.
    function strikeWindow() {
      if (!selected) return null;
      for (const hit of selected.hits) if (!hit.wave && attackTime >= hit.from - .36 && attackTime <= hit.to + .3) return hit;
      return null;
    }
    function adaptBody(hit) {
      if (!hit) return;
      const socket = SOCKETS[hit.socket][1];
      const envelope = smooth((attackTime - hit.from + .36) / .3) * (1 - smooth((attackTime - hit.to - .05) / .25));
      if (envelope < .002) return;
      // heights in model units (the model is uniformly scaled; its y axis is the world's)
      const target = (strikeHeight - model.getWorldPosition(strikeOrigin).y) / modelScale;
      modelPoint(nodes.get(socket), strikeReach);
      const excess = (strikeReach.y - target) * envelope, authored = strikeReach.y;
      if (excess <= .01) return;
      let twoHanded = false;
      if (hit.socket === 'blade' || hit.socket === 'crown') {
        modelPoint(nodes.get('staff_blade'), shaftStart);
        modelPoint(nodes.get('staff_crown'), shaftEnd).sub(shaftStart);
        modelPoint(nodes.get('weapon_l'), offHand).sub(shaftStart);
        const f = Math.max(0, Math.min(1, offHand.dot(shaftEnd) / Math.max(.001, shaftEnd.lengthSq())));
        twoHanded = offHand.addScaledVector(shaftEnd, -f).lengthSq() < (.33 / modelScale) ** 2;
      }
      // 1. pelvis drop, feet pinned where the clip put them
      // Blade and crown share both hands once the off hand closes on the
      // shaft. Move the body first in this case so the correction comes
      // from knee flexion instead of breaking the two-handed grip.
      const crouchShare = twoHanded ? BODY.pelvisShare + .14 : BODY.pelvisShare;
      let drop = Math.min(excess * crouchShare, BODY.pelvis / modelScale);
      if (drop <= .004) drop = 0;
      if (drop) {
        for (const leg of legs) modelPoint(leg.foot, leg.goal).y += drop;
        model.position.y = modelBaseY - drop * modelScale;
        model.updateMatrixWorld(true);
        for (const leg of legs) legIK(leg);
      }
      // the socket's goal in the (possibly lowered) model frame: the authored height minus the full correction
      const goal = authored - excess + drop;
      // 2. spine chain pitch about the hips
      modelPoint(nodes.get(socket), strikeReach);
      const pivot = modelPoint(nodes.get('Spine_01'), strikeOrigin);
      const reach = strikeReach.sub(pivot), horizontal = Math.hypot(reach.x, reach.z);
      if (horizontal < .14 / modelScale) return;
      const remaining = Math.max(0, excess - drop), length = reach.length();
      const pitch = v => Math.atan2(v.y, Math.hypot(v.x, v.z));
      const wanted = Math.asin(Math.max(-1, Math.min(1, (reach.y - remaining) / length)));
      const total = Math.max(0, pitch(reach) - wanted);
      const spine = Math.min(total, twoHanded || hit.socket === 'foot_l' ? BODY.spine2h : BODY.spine1h);
      strikeAxis.set(reach.z, 0, -reach.x).normalize();          // up x reach: pitches the reach downward
      for (const [name, share] of BODY.chain) turnBone(nodes.get(name), strikeAxis, spine * share);
      turnBone(nodes.get('Neck'), strikeAxis, -spine * BODY.neck);
      // 3. one-handed strikes: the shoulder takes what the spine could not
      if (!twoHanded && total - spine > .01 && hit.socket !== 'foot_l') {
        const shoulder = nodes.get(hit.socket === 'claw_l' ? 'UpperArm_L' : 'UpperArm_R');
        modelPoint(nodes.get(socket), strikeReach);
        strikeReach.sub(modelPoint(shoulder, strikeOrigin));
        const rest = Math.max(0, strikeReach.y - (goal - strikeOrigin.y));
        const want = Math.asin(Math.max(-1, Math.min(1, (strikeReach.y - rest) / strikeReach.length())));
        turnBone(shoulder, strikeAxis.set(strikeReach.z, 0, -strikeReach.x).normalize(), Math.min(BODY.arm, Math.max(0, pitch(strikeReach) - want)));
      }
      physicalContacts.heightAdjusted++;
      physicalContacts.lastWeaponHeight = +(at(socket, strikeOrigin).y - fighter.root.position.y).toFixed(3);
    }
    // additive hit reaction: the spine and neck give along the blow and spring back (no clip, any state)
    function flinchBody() {
      if (bodyFlinch.t >= .42) return;
      const t = bodyFlinch.t, e = Math.sin(Math.min(1, t / .06) * Math.PI / 2) * Math.exp(-Math.max(0, t - .06) * 8) * (1 - smooth((t - .34) / .08));
      turnBone(nodes.get('Spine_02'), bodyFlinch.axis, bodyFlinch.amp * .45 * e);
      turnBone(nodes.get('Chest'), bodyFlinch.axis, bodyFlinch.amp * .35 * e);
      turnBone(nodes.get('Neck'), bodyFlinch.axis, bodyFlinch.amp * .2 * e);
    }
    const poseCost = { ms: 0, frames: 0, max: 0 };                // CPU cost of the pose layer (combat lab / tests)
    function postPose(hit) {
      const t0 = performance.now();
      model.updateWorldMatrix(true, true);
      adaptBody(hit);
      flinchBody();
      const ms = performance.now() - t0;
      poseCost.ms += ms; poseCost.frames++; poseCost.max = Math.max(poseCost.max, ms);
    }
    // phase playback rate of a move at clip time t: anticipation, active (around every hit), recovery
    function moveRate(move, t) {
      const [anticipation, active, recovery] = move.tempo, hits = move.hits;
      if (t < hits[0].from - .06) return anticipation;
      if (t > hits[hits.length - 1].to + .04) return recovery;
      for (const hit of hits) if (t >= hit.from - .06 && t <= hit.to + .04) return active;
      return (anticipation + recovery) / 2;                  // between two hits of a string
    }
    function attacksStep(dt, p, yaw) {
      const move = selected, previous = attackTime, rate = moveRate(move, attackTime);
      attackTime += dt * rate;
      action.setEffectiveTimeScale(rate);
      if (previous < Math.min(.27, move.hits[0].from - .065)) {
        turn(yaw + (move.yawOffset || 0), dt, 3.3);
      }
      const oldSocket = move.hits.find(h => h.to >= previous && !h.wave)?.socket;
      if (oldSocket) sampleSocket(oldSocket, previousA, previousB);
      local('staff_blade', groundPrev);
      if (move.advance) {
        const [begin, end, meters] = move.advance;
        const walk = smooth((attackTime - begin) / (end - begin)) * meters;
        const step = walk - motionTotal;
        motionTotal = walk;
        if (step > 0) shift(Math.sin(actor.rotation.y) * step, Math.cos(actor.rotation.y) * step, p);
      }
      restorePose();
      mixer.update(dt);
      animationTime = action.time;
      postPose(strikeWindow());
      if (trace.on) {
        const live = move.hits.find(h => !h.wave && attackTime >= h.from - .3 && attackTime <= h.to + .25);
        if (live) { trace.path.push(at(SOCKETS[live.socket][1], vector()).toArray()); if (trace.path.length > 160) trace.path.shift(); }
      }
      local('staff_blade', groundCurr);
      groundVelocity.subVectors(groundCurr,groundPrev).multiplyScalar(1/dt);
      for (const hit of move.hits) {
        if (seenStrikes.has(hit) || attackTime < hit.from || previous >= hit.to) continue;
        if (hit.wave) {
          // A marker narrows the search. Ground effects wait for the blade to
          // reach the visible surface within that authored contact window.
          if (hit.socket === 'ground_impact' && groundCurr.y > stand.y + .28) continue;
          seenStrikes.add(hit);
          waveStart(hit);
          continue;
        }
        const [, , r] = SOCKETS[hit.socket];
        sampleSocket(hit.socket, currentA, currentB);
        const span = attackTime - previous;
        const begin = Math.max(0, (hit.from - previous) / span);
        const end = Math.min(1, (hit.to - previous) / span);
        const continuous = oldSocket === hit.socket;
        sweepStartA.lerpVectors(continuous ? previousA : currentA, currentA, begin);
        sweepStartB.lerpVectors(continuous ? previousB : currentB, currentB, begin);
        sweepEndA.lerpVectors(continuous ? previousA : currentA, currentA, end);
        sweepEndB.lerpVectors(continuous ? previousB : currentB, currentB, end);
        if (C.sweep(sweepStartA, sweepStartB, sweepEndA, sweepEndB,
          r, refresh(heroVolumes, heroNodes), contact)) {
          world.worldToLocal(contactLocal.copy(contact));
          if (lineClear(actor.position, contactLocal)) {
            seenStrikes.add(hit);
            enemyHit(hit, contact, velocity.subVectors(currentB,previousB));
            if (selected !== move) return;
          }
        }
      }
      // a string continues from the follow-through into the next strike, never through idle
      if (chainsOn && move.chain && previous < move.chain.at && attackTime >= move.chain.at && chainNext(move, p)) return;
      if (attackTime >= action.getClip().duration - .012) {
        selected = null;
        const strung = chainDepth;
        chainDepth = 0;
        const recover = (move.recover || 0) * (phaseNumber === 2 ? .8 : 1);
        // tempo: after a string the Guardian sizes Sîn up (circles, guards, steps back) before committing again,
        // longer after a long string and shorter enraged: without it he attacked again the instant the punish
        // window closed (~0.5 s between strings, busy ~80% of the time)
        const vary = Math.abs(Math.sin(decision * 7.31 + strung * 1.7)) * CADENCE.vary;
        cooldown = Math.max(phaseNumber === 1 ? TUNING.pause : TUNING.enragedPause,
          recover + CADENCE.space[phaseNumber === 1 ? 0 : 1] + vary + strung * CADENCE.perChain);
        recoverUntil = now + recover;                          // punish window: the Guardian stays open
        strikeBody = 'recover';
        sampleAttack(phaseNumber === 1 ? 'Combat_Idle' : 'Enraged_Idle');
      }
    }
    function ai(dt, p) {
      const actorX = actor.position.x, actorZ = actor.position.z;
      const dx = p.x - actorX, dz = p.z - actorZ;
      const distance = Math.hypot(dx,dz), yaw = Math.atan2(dx,dz);
      const angle = wrap(yaw - actor.rotation.y);
      // how fast Sîn circles the Guardian (rad/s, smoothed): strafing invites the wide spin
      if (lastBearing !== null) orbit += (Math.min(4, Math.abs(wrap(yaw - lastBearing)) / Math.max(dt, 1e-3)) - orbit) * (1 - Math.exp(-dt * 4));
      lastBearing = yaw;
      if (selected) { attacksStep(dt, p, yaw); return; }
      if (now < recoverUntil && !REACTING.has(strikeBody)) {
        strikeBody = 'recover';
        sampleAttack(phaseNumber === 1 ? 'Combat_Idle' : 'Enraged_Idle');
        return;
      }
      if (vitals.state.health <= VITALS.health * TUNING.phaseAt && phaseNumber === 1 && !REACTING.has(strikeBody)) {
        phaseNumber = 2;
        wave.strike = null;
        transition('phase', 'Phase_Transition');
        fx.phase?.(actions.get('Phase_Transition').getClip().duration);
        emit('phase');
        return;
      }
      if (strikeBody === 'down') {                             // felled: lies for the clip, then the authored get-up
        if (!actionComplete) return;
        sampleAttack(clipName === 'Fall_Back' && hasMix('Rise_Getting_Up_A') ? 'Rise_Getting_Up_A' : 'Get_Up', .2);
        action.setEffectiveTimeScale(1.3);
        strikeBody = 'rise';
        return;
      }
      if (strikeBody === 'stun') {                             // dazed after the break, then shakes it off
        if (now < stunUntil) return;
        sampleAttack('Stun_Recovery', .2);
        strikeBody = 'recoil';
        return;
      }
      if (strikeBody === 'evade') {                            // the sway carries him a step off Sîn's line
        if (animationTime > .18 && animationTime < .5) {
          const ux = dx / (distance || 1), uz = dz / (distance || 1), sp = 1.5 * dt;
          if (evadeSide === 0) shift(-ux * sp, -uz * sp, p); else shift(uz * evadeSide * sp, -ux * evadeSide * sp, p);
        }
        if (!actionComplete) return;
        strikeBody = 'watch';
        cooldown = Math.min(cooldown, .15);                    // out of the sway straight into the answer
      }
      if (REACTING.has(strikeBody) && strikeBody !== 'watch') {
        if (!actionComplete) return;
        if (strikeBody === 'stagger' && vitals.state.broken) vitals.recover(.18);
        if (strikeBody === 'stagger') { sampleAttack('Stun_Loop', .2); strikeBody = 'stun'; stunUntil = now + .9; return; }
        if (strikeBody === 'rise') cooldown = Math.max(cooldown, .6);
        strikeBody = 'watch';
      }
      const idle = phaseNumber === 1 ? 'Combat_Idle' : 'Enraged_Idle';
      if (distance > TUNING.hearingRadius || Math.abs(p.y - stand.y) > .65) {
        strikeBody = 'watch';
        sampleAttack(idle);
        return;
      }
      // spacing runs faster while Sîn is out of reach: the closing run is part of it
      if (cooldown > 0 && distance > 4) cooldown -= dt * (CADENCE.farRate - 1);
      if (cooldown <= 0) {
        const candidate = pickMove(distance, angle, lineClear(actor.position, p));
        if (candidate) {
          pendingCounter = false;
          startMove(candidate);
          return;
        }
      }
      turn(yaw, dt);
      if (distance > 2.07 && cooldown <= .05 && Math.abs(angle) < 1.1) {
        // closes in at a run from mid range; the walk is only the last step into reach
        const running = distance > (strikeBody === 'pursue' ? 3.1 : 3.7);
        const speed = running ? GAIT.pursue : GAIT.approach;
        if (shift(dx / distance * speed * dt, dz / distance * speed * dt, p)) {
          strikeBody = running ? 'pursue' : 'approach';
          locomote(running ? 'Run_Forward' : 'Walk_Forward', speed);
          return;
        }
      }
      if (distance < 1.66 && cooldown > 0) {
        if (shift(-dx / distance * GAIT.retreat * dt, -dz / distance * GAIT.retreat * dt, p)) {
          strikeBody = 'retreat';
          locomote('Walk_Backward', GAIT.retreat);
          return;
        }
      }
      // Sîn winds up a blow in reach: now and then the Guardian sways out of it (back, or to the side away from
      // the swing) instead of taking it, then answers at once
      const heroAct = fighter.combat.timeline?.();
      if (heroAct && heroAct.key && heroAct.window && heroAct.time < heroAct.window[0] - .08 && distance < 2.7 &&
          now > evadeReady && now >= staggerUntil && (heroAct.heavy || decision % 3 === 2)) {
        evadeReady = now + (phaseNumber === 2 ? 4 : 6);
        evadeSide = decision % 3 === 0 ? 0 : decision % 3 === 1 ? 1 : -1;
        decision++;
        sampleAttack(evadeSide === 0 ? 'Dodge_Backward' : evadeSide === 1 ? 'Dodge_Left' : 'Dodge_Right', .1);
        strikeBody = 'evade';
        return;
      }
      // enraged, with Sîn standing off: the roar (a taunt between strings, at most every 18 s)
      if (phaseNumber === 2 && distance > 4.5 && cooldown > .9 && now > roarReady) {
        roarReady = now + 18;
        sampleAttack('Special_Roar', .2);
        strikeBody = 'taunt';
        return;
      }
      // repeated hits raise the guard (then a block leads into the counter); otherwise an occasional guard
      const pressed = heroStreak >= 2 && now - lastHeroHit < 1.3;
      if (distance < 3.4 && (pressed && guardHold < 1.1 || cooldown > .45 && lastAttacks.length >= 2 && decision % 3 === 1)) {
        guardHold += dt;
        strikeBody = 'guard';
        sampleAttack('Block_Idle');
        return;
      }
      guardHold = 0;
      // between strings he circles Sîn once the punish window is over (sizing up, not standing idle)
      if (distance > 1.8 && distance < 3.9 && cooldown > .32 && lastAttacks.length && (decision % 2 === 0 || now > recoverUntil + .2)) {
        const side = decision % 4 ? 1 : -1;
        if (shift(dz / distance * side * dt * GAIT.strafe, -dx / distance * side * dt * GAIT.strafe, p)) {
          strikeBody = 'strafe';
          locomote(side === 1 ? 'Strafe_Left' : 'Strafe_Right', GAIT.strafe);
          return;
        }
      }
      strikeBody = cooldown > 0 ? 'recover' : Math.abs(angle) > .75 ? 'turn' : 'watch';
      sampleAttack(idle);
    }

    function win() {
      selected = wave.strike = null;
      fx.clear();
      deathYawFrom = actor.rotation.y;
      deathYawTo = deathYawFrom;
      let clearance = -Infinity;
      const hero = heroPosition();
      for (const offset of [0, .9, -.9, 1.45, -1.45, 2.2, -2.2]) {
        const candidate = deathYawFrom + offset;
        const x = actor.position.x + Math.sin(candidate) * 2.8;
        const z = actor.position.z + Math.cos(candidate) * 2.8;
        if (!architecture(x, z, actor.position, .8)) continue;
        const score = Math.hypot(x - hero.x, z - hero.z) - Math.abs(offset) * .68;
        if (score > clearance) { clearance = score; deathYawTo = candidate; }
      }
      fighter.combat.fight(null);
      lastContext?.onEncounterInput?.();
      transition('deathKneel', 'Death_Kneel', .23);
      emit('defeat');
    }
    function weaponFrame(dt) {
      const heroAttack = fighter.combat.timeline();
      const time = heroAttack.time ?? 0, window = heroAttack.window;
      const drawn = window && !heroAttack.foot && fighter.weapon.seat() === 'hand' && phase === 'active';
      const heavy = heroAttack.heavy;
      const active = drawn && time >= window[0] - .09 && time <= window[1] + .12;
      fx.weapon('axe', active ? heavy ? 1.32 : .82 : 0, dt);
      fx.heroCharge?.(heroAttack.charge || 0, !!heroAttack.charging && phase === 'active');
      const tip = drawn && fx.lowest('axe',floorTip);
      if (tip) {
        space.worldToLocal(axePoint.copy(tip));
        const h = axePoint.y - stand.y;
        const realFloor = architecture(axePoint.x, axePoint.z, actor.position,.06);
        if (hasAxeSample && heroAttack.groundStrike && active && h <= .12 && axeHeight > .12 && realFloor && bladeEvent !== heroAttack.started) {
          bladeEvent = heroAttack.started;
          const delta = localVelocity.subVectors(axePoint,axeLast);
          axePoint.y = stand.y + .02;
          fx.impact(axePoint,{surface:'stone',velocity:delta,strength:1.15,moon:true,fracture:true,clip:heroAttack.clip,floor:stand.y});
          contactImpulse(tip,.105);
          emit('axe-ground-contact',null,heroAttack.clip);
        }
        axeHeight = h;
        axeLast.copy(axePoint);
      } else axeHeight = Infinity;
      hasAxeSample = !!tip;

      let blade = 0, crown = 0;
      for (const hit of selected?.hits || []) {
        const isSlam = hit.socket === 'ground_impact';
        const name = isSlam ? 'blade' : hit.socket;
        if (name !== 'blade' && name !== 'crown') continue;
        const lead = isSlam ? .68 : .21;
        const activeUntil = isSlam ? hit.from + .09 : hit.to + .07;
        const glow = smooth((attackTime - hit.from + lead) / lead) *
          (1 - smooth((attackTime - activeUntil) / .21)) * (isSlam ? 1.3 : .91);
        if (name === 'blade') blade = Math.max(glow,blade);
        else crown = Math.max(glow,crown);
      }
      const heat = phaseNumber === 2 ? 1.22 : 1;
      fx.weapon('blade',blade*heat,dt);
      fx.weapon('crown',crown*heat,dt);
    }
    function step(dt) {
      if (!fighter) return;
      now += dt;
      timer += dt;
      hitStop = Math.max(0, hitStop - dt);
      bodyFlinch.t += dt;
      impulse *= Math.exp(-dt * 11);
      flash *= Math.exp(-dt * 7);
      fighter.vitals.step(dt);
      vitals.step(dt);
      cooldown -= dt;
      const p = heroPosition();
      const active = phase === 'active';
      const movingClip = active && selected;
      if (!movingClip && hitStop <= 0) {
        restorePose();
        if (clipName === 'Death_Final' && dropTime < 0) local('Guardian_Staff', staffPrev);
        mixer.update(dt);
        postPose(null);
        animationTime = action.time;
        actionComplete = !LOOPS.has(clipName) && animationTime >= action.getClip().duration - .01;
      }
      if (dropTime >= 0 && dropTime < 2.5) updateDrop(dt);
      if (phase === 'dormant') {
        if (Math.abs(p.y - stand.y) <= .65 && Math.hypot(p.x - stand.x, p.z - stand.z) < TUNING.activate) {
          if (seen || retryPolicy) startCombat();
          else {
            lastContext?.onEncounterInput?.();
            fighter.combat.reset();
            action.paused = false;
            transition('awakening');
            emit('awakening');
          }
        }
      } else if (phase === 'awakening') {
        revealed = smooth(timer / 4.8);
        if (actionComplete) transition('intro', 'Cinematic_Intro', .25);
      } else if (phase === 'intro') {
        if (actionComplete) startCombat();
      } else if (active) {
        if (hitStop <= 0) ai(dt, p);
        if (phase === 'active') advanceWave(dt, p);
      } else if (phase === 'phase') {
        if (timer > 1.47 && timer - dt <= 1.47) fx.impact(local('chest_seal', chest),{surface:'spirit',strength:1.64});
        if (timer > 2.64 && timer - dt <= 2.64) fx.impact(local('chest_seal', chest),{surface:'spirit',strength:.76});
        if (actionComplete) {
          cooldown = 1.05;
          transition('active', 'Enraged_Idle');
        }
      } else if (phase === 'heroFalling') {
        if (timer >= 1.9) transition('lost');
      } else if (phase === 'deathKneel') {
        actor.rotation.y = mix(deathYawFrom, deathYawTo, smooth(timer / 1.3));
        revealed = mix(1.65, .7, smooth(timer / 3));
        if (actionComplete) transition('deathFinal', 'Death_Final', .23);
      } else if (phase === 'deathFinal') {
        revealed = mix(.7, 0, smooth(timer / 3.6));
        if (animationTime > 1.74 && dropTime < 0) releaseStaff();
        if (actionComplete) transition('opening', 'Death_Idle', .22);
      } else if (phase === 'opening') {
        const delay = 1.3, period = gate()?.state.duration || 5.2;
        local('chest_seal', chest);
        chest.y = Math.max(stand.y + .14, chest.y);
        fx.beam(timer <= delay + .34 ? chest : null, gateGlow);
        gate()?.encounterPose(Math.max(0, (timer - delay) / period),
          smooth(timer / delay) * (1 - smooth((timer - delay) / (period * .65))));
        if (timer >= delay + period) {
          fx.beam(null);
          defeated = objective = true;
          save();
          transition('return');
          emit('gate-open');
        }
      } else if (phase === 'return' && timer >= .85) {
        transition('won');
        lastContext?.onEncounterInput?.();
      }
      if (objective && p.x < stand.x - 14) objective = false;
      const anger = phaseNumber === 2 && (phase === 'phase' ? smooth(timer / 2.3) : 1);
      const brightness = phase === 'deathKneel' || phase === 'deathFinal' || phase === 'opening' || defeated ? revealed :
        revealed * (1 + .75 * (anger || 0) + flash);
      for (const [mat, intensity] of emission) mat.emissiveIntensity = intensity * brightness;
      weaponFrame(dt);
      fx.update(dt,0);
    }

    const time = C.clock(step);
    if (gate()) {
      const g = gate().model.getWorldPosition(gateGlow);
      space.worldToLocal(g);
      g.y += 3.5;
    }
    reset(false);
    function toggleLock() {
      if (phase !== 'active') return false;
      lockOn = !lockOn;
      return true;
    }
    function locked() {
      return LOCKED.has(phase);
    }
    const framedGuardian = new T.Vector3(), framedEncounter = {target:framedGuardian,locked:false};
    function cameraFrame(hero) {
      if (phase !== 'active' && phase !== 'phase') return null;
      actor.getWorldPosition(framedGuardian);
      const range = Math.hypot(hero.x-framedGuardian.x,hero.z-framedGuardian.z);
      if (range >= TUNING.hearingRadius) return null;
      framedGuardian.y += 1.95 + Math.max(0,1-range/7)*.8;
      framedEncounter.locked = lockOn;
      return framedEncounter;
    }
    function frameCamera(camera, hero, dt, manual, follow, clipCamera) {
      fx.camera?.(camera);
      if (!fighter || phase === 'lost') return false;
      const shot = locked() && phase !== 'heroFalling' && phase !== 'return';
      const active = phase === 'active' || phase === 'phase';
      const p = actor.getWorldPosition(bossWorld);
      const combat = active && Math.hypot(hero.x - p.x, hero.z - p.z) < TUNING.hearingRadius;
      if (!shot && !combat && !cinematic && cameraBlend <= .003) return false;
      if (shot && !cinematic) {
        cameraFrom.copy(camera.position);
        aimFrom.copy(cameraFrom).addScaledVector(camera.getWorldDirection(cameraDirection), 5.5);
        cinematic = true;
      }
      if (shot) {
        const intro = phase === 'awakening' || phase === 'intro';
        const gateShot = phase === 'opening';
        const p = actor.getWorldPosition(bossWorld);
        cameraTo.set(p.x - (gateShot ? 10 : intro ? 4.8 : 6.7), p.y + (gateShot ? 4.6 : intro ? 1.08 : 2.35),
          p.z + (gateShot ? 3.5 : intro ? 2.65 : -2.3));
        if (gateShot) space.localToWorld(aimTo.copy(gateGlow));
        else aimTo.copy(p).y += intro ? 2.05 : 1.25;
        const entered = phase === 'awakening' || phase === 'deathKneel' ? smooth(timer / 1.35) : 1 - Math.exp(-dt * 3.8);
        if (phase === 'awakening' || phase === 'deathKneel') {
          cameraPosition.lerpVectors(cameraFrom, cameraTo, entered);
          cameraAim.lerpVectors(aimFrom, aimTo, entered);
        } else {
          cameraPosition.lerp(cameraTo, entered);
          cameraAim.lerp(aimTo, entered);
        }
        camera.position.copy(cameraPosition);
        clipCamera(camera, hero);
        camera.lookAt(cameraAim);
        return true;
      }
      // a giant at arm's length: the lens backs off and lifts its aim as he closes, so his head and staff stay in frame
      // (smoothed, so a lunge does not pump the dolly)
      const close = combat ? Math.max(0, Math.min(1, (7 - Math.hypot(hero.x - p.x, hero.z - p.z)) / 4.5)) : 0;
      frameNear += (close - frameNear) * (1 - Math.exp(-dt * CAMSPD.near));
      // round 5: the fight uses the exploration camera itself (same distance, height, lens and follow rules); only the
      // shot cinematics, the shake kick and the collision fits below still act on it
      follow(combat && !manual && !SAME_CAMERA ? 1.1 + .95 * frameNear : 0);
      cameraPivot.copy(hero).y += 1.45;
      camera.getWorldDirection(cameraDirection);
      aimTo.copy(camera.position).addScaledVector(cameraDirection, camera.position.distanceTo(cameraPivot));
      if (cinematic) {
        cameraBlend = Math.max(cameraBlend, .95);
        cinematic = false;
      }
      cameraBlend *= Math.exp(-dt * 5.6);
      if (cameraBlend > .003) {
        camera.position.lerp(cameraPosition, cameraBlend);
        aimTo.lerp(cameraAim, cameraBlend);
      }
      // GoW over-the-shoulder framing (replaces the arena framing while the fight is on and the camera is not held)
      {
        const b = actor.getWorldPosition(bossWorld), gap = Math.hypot(b.x - hero.x, b.z - hero.z);
        const want = combat && !shot && !SAME_CAMERA && cameraBlend < .35 ? Math.max(0, Math.min(1, (11 - gap) / 3)) : 0;
        ots.w += (want - ots.w) * (1 - Math.exp(-dt * CAMSPD.blend));
        const wE = ots.w * ots.w * (3 - 2 * ots.w);
        if (ots.w > .002) {
          camera.getWorldDirection(cameraDirection);
          if (ots.yaw === null || ots.fresh) ots.yaw = Math.atan2(cameraDirection.x, cameraDirection.z);
          const bearing = gap > .4 ? Math.atan2(b.x - hero.x, b.z - hero.z) : ots.yaw;
          if (manual) {
            // the player steers: follow his yaw at the base camera's turn rate, no pull toward the Guardian
            const own = Math.atan2(cameraDirection.x, cameraDirection.z);
            let dm = own - ots.yaw; dm = Math.atan2(Math.sin(dm), Math.cos(dm));
            ots.yaw += dm * (1 - Math.exp(-dt * CAMSPD.steer));
          } else {
            let dy = bearing - ots.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            const ex = Math.abs(dy) - CAMSPD.dead;
            if (ex > 0) ots.yaw += Math.sign(dy) * Math.min(ex * (1 - Math.exp(-dt * CAMSPD.turn)), CAMSPD.maxTurn * dt);
          }
          const fx_ = Math.sin(ots.yaw), fz_ = Math.cos(ots.yaw), rx = -fz_, rz = fx_;
          const near = frameNear, punch = ots.punch;
          const back = (OTS.back + OTS.backNear * near) * (1 - OTS.punchIn * punch), side = OTS.side * (1 - .35 * punch), up = OTS.up + OTS.upNear * near - .15 * punch;
          aimFrom.set(hero.x - fx_ * back + rx * side, hero.y + up, hero.z - fz_ * back + rz * side);
          cameraAim.set(hero.x + rx * OTS.lead, hero.y + 1.42, hero.z + rz * OTS.lead).lerp(b.setY(b.y + 1.9 + .4 * near), lockOn ? OTS.aimLock : OTS.aim);
          if (ots.fresh) { ots.pos.copy(camera.position); ots.aim.copy(aimTo); ots.fresh = false; }
          const k = 1 - Math.exp(-dt * CAMSPD.follow);
          ots.pos.lerp(aimFrom, k); ots.aim.lerp(cameraAim, k);
          camera.position.lerp(ots.pos, wE); aimTo.lerp(ots.aim, wE);
        } else ots.fresh = true;
      }
      if (combat && !manual && !SAME_CAMERA && cameraBlend < .2 && ots.w < .5) {
        actor.getWorldPosition(bossWorld).y += 1.85;
        const distance = bossWorld.distanceTo(cameraPivot);
        if (distance < 12) {
          cameraDirection.copy(bossWorld).sub(camera.position).normalize();
          const forward = camera.getWorldDirection(aimFrom);
          const influence = forward.dot(cameraDirection) > .25 ? lockOn ? .62 : .27 + .2 * frameNear : lockOn ? .49 : 0;
          cameraAim.copy(cameraPivot).lerp(bossWorld, influence);
          aimTo.lerp(cameraAim, 1 - cameraBlend);
        }
      }
      // Fit the camera outside the guardian and reuse the sealed world's cast.
      actor.getWorldPosition(bossWorld);
      if (combat && Math.hypot(camera.position.x - bossWorld.x, camera.position.z - bossWorld.z) < 1.44 &&
          camera.position.y < bossWorld.y + 3.65) camera.position.y = bossWorld.y + 3.7;
      const shake = Math.sin(now * 86) * impulse;
      camera.position.y += shake*.66;
      camera.position.x -= trauma.z*shake*.42;
      camera.position.z += trauma.x*shake*.42;
      if (cameraBlend > .003 || combat) clipCamera(camera, hero);
      camera.lookAt(aimTo);
      return true;
    }

    return {
      prepare: fx.prepare,
      tick(dt, ctx) {
        lastContext = ctx;
        bind(ctx.fighter);
        if (!fighter) return;
        cinematicStep(dt / Math.max(.05, root.__sinCombatSlow || 1));
        heroPosition();
        fx.frame(dt);
        const distance = actor.position.distanceTo(heroLocal);
        if (phase === 'dormant' && distance > 24) return;
        // perfect dodge: the Guardian's world runs slower for a moment (Sîn keeps full speed)
        const slow = slowTime > 0 ? (slowTime > .3 ? BONUS.slow : mix(1, BONUS.slow, slowTime / .3)) : 1;
        slowTime = Math.max(0, slowTime - dt);
        if (!paused) time.advance(dt * slow);
        const view = phase === 'active' && distance > TUNING.hearingRadius ? 'dormant' : phase;
        hud.update(dt, view, fighter.vitals, vitals, selected, objective, lockOn);
      },
      locked, skip, frameCamera, cameraFrame, cameraYaw: () => ots.w > .5 && ots.yaw !== null ? ots.yaw : null,
      cameraBox(x, z) {
        if (BODILESS.has(phase)) return null;
        const p = actor.getWorldPosition(bossWorld);
        if (Math.hypot(p.x - x, p.z - z) > 10) return null;
        guardianBox.minx = p.x - .65; guardianBox.maxx = p.x + .65;
        guardianBox.miny = p.y; guardianBox.maxy = p.y + 3.25;
        guardianBox.minz = p.z - .65; guardianBox.maxz = p.z + .65;
        return guardianBox;
      },
      blocks(x, z, previous, margin) {
        if (BODILESS.has(phase) || Math.abs(previous.y - stand.y) > .65) return false;
        const next = Math.hypot(x - actor.position.x, z - actor.position.z);
        return next < radius + margin && next + .001 < Math.hypot(previous.x - actor.position.x, previous.z - actor.position.z);
      },
      debug() {
        return { phase, ai: strikeBody, phaseNumber, clip: clipName, time: animationTime, attack: selected?.name, attackTime,
          windows: selected?.hits.map(({ from, to, socket }) => ({ from, to, socket })), guardian: { ...vitals.state },
          hero: fighter && { ...fighter.vitals.state }, sinClip: fighter?.combat.timeline(), parryAge: fighter?.combat.guardAge(),
          invulnerable: fighter?.combat.invulnerable(), blocking: fighter?.combat.blocking(), saved: defeated,
          staffDetached: staff.parent !== grip, heroPosition: fighter?.root.position.toArray(),
          guardianPosition: actor.getWorldPosition(bossWorld).toArray(),
          camera: { ots: +ots.w.toFixed(3), yaw: ots.yaw == null ? null : +ots.yaw.toFixed(3), punch: +ots.punch.toFixed(2), slow: +ots.slowScale.toFixed(2), frameNear: +frameNear.toFixed(2), blend: +cameraBlend.toFixed(3) },
          vfx: fx.stats(), physicalContacts: { ...physicalContacts }, recoverUntil, heroStreak, slowTime, hits: log.slice(),
          body: { poseMs: +(poseCost.ms / Math.max(1, poseCost.frames)).toFixed(3), poseMaxMs: +poseCost.max.toFixed(3), aim: strikeAim, aimHeight: +strikeHeight.toFixed(3), pelvisDrop: +(modelBaseY - model.position.y).toFixed(3), chainDepth, orbit: +orbit.toFixed(2), rate: selected ? moveRate(selected, attackTime) : 1, flinch: bodyFlinch.t < .42 }, clips: [...actions.keys()], attacks: ATTACKS.map(a => a.name) };
      },
      toggleLock,
      dispose() { exitTarget?.(); fighter?.combat.fight(null); hud?.remove(); mixer.stopAllAction(); fx.dispose(); },
      lab: {
        weapons: (part) => fx.surface(part),
        preview(part) { fx.preview(part); weaponFrame(.2); fx.update(.016,0); },
        effects(on) { fx.enable(on); },
        vfxQuality(tier) { fx.setTier(tier); },
        pause(on) { paused = Boolean(on); },
        chains(on) { chainsOn = Boolean(on); },
        trace(on) { if (on !== undefined) { trace.on = Boolean(on); if (!trace.on) { trace.path.length = 0; trace.aim = null; } } return trace; },
        single() { if (paused) time.single(); },
        attack(name) {
          const move = ATTACKS.find(a => a.name === name);
          if (move && phase === 'active') { paused = false; startMove(move); return true; }
          return false;
        },
        // reactions on demand (dev lab / tests): down | stun | evade | guardBreak | parry | roar
        react(kind) {
          if (phase !== 'active') return false;
          selected = wave.strike = null; fx.cancelMove?.();
          const clip = { down: 'Knockdown', stun: 'Stagger', evade: 'Dodge_Backward', guardBreak: 'Guard_Break', parry: 'Parry', roar: 'Special_Roar' }[kind];
          if (!clip) return false;
          sampleAttack(clip, .1);
          strikeBody = { down: 'down', stun: 'stagger', evade: 'evade', guardBreak: 'recoil', parry: 'guardImpact', roar: 'taunt' }[kind];
          if (kind === 'down' || kind === 'stun') staggerUntil = now + 3.4;
          evadeSide = 0;
          return true;
        },
        fresh() { reset(); save(); },
        fillRage(v = 1) { fighter?.combat.fillRage?.(v); },
        health(who, value) {
          const unit = who === 'hero' ? fighter.vitals : vitals;
          unit.state.health = Math.max(1, Math.min(unit.maximum, Number(value) || unit.maximum));
        },
        sockets() { return [...required, 'claw_r', 'foot_r'].map(name => [name, at(name, vector()).toArray()]); },
        volumes() { return [...refresh(bossVolumes, nodes), ...refresh(heroVolumes, heroNodes)]; },
        axe() { return fighter.combat.axeContact(); }
      }
    };
  }

  root.SinGuardianEncounter = { mount, asset: 'assets/Guardian_of_the_Covenant.glb', extraAnims: 'assets/Guardian_Mixamo_Anims.glb?v=20261130-r5e2', config: TUNING, attacks: ATTACKS, body: BODY };
})(globalThis);
