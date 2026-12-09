/* Sîn — character, locomotion and combat controller.
   Hero: assets/Sin_Final_Enhanced.glb (70-bone rig, axe with back / hand sockets).

   Update order each frame (deterministic, one writer per bone):
     1 InputController        direction stick, hold-to-run, buttons, keyboard -> buffered presses
     2 WeaponController       Holstered / Equipping / Equipped / Unequipping, socket switch at the authored frame
     3 Action layer           attack / dodge / hit reaction / door push: one owner, linear crossfades
     4 LocomotionController   idle | walk | run with gait-matched travel and phase-matched walk<->run
     5 CharacterMotor         root velocity = sum(blend weight x measured clip speed) + authored root motion,
                              collision in sub-steps; nothing else moves the root
     6 AnimationController    one mixer, bone masks (lower / upper / right arm / right fingers), mixer.update(0)
     7 CharacterIK            pelvis drop + two-bone leg lift only where the floor under the feet differs
   Speeds, contact phases and root-motion curves are measured from the clips at load (MotionAnalysis), not typed in.
   The palace door modules keep the same facade as before (startPush / releasePush / pushState ...). */
(function () {
  'use strict';
  const T = window.THREE;
  if (!T) return;

  // ------------------------------------------------------------------ constants
  const HERO_SCALE = 1.85;                       // model is ~1 unit tall -> ~1.84 m
  // Move beyond the stick dead zone to walk; a separate held input selects the run.
  // one stick for walk and run (GoW): any deflection walks; the thumb at the rim of the stick runs. Hysteresis keeps a
  // thumb resting on the edge from flickering between the two (on at `run`, off below `walkBack`).
  const STICK = { dead: 0.10, run: 0.9, walkBack: 0.78 };
  // Crossfade durations (s), one per transition. Root speed follows the blend weights, so a fade never slides.
  const XF = { idleWalk: 0.18, walkIdle: 0.36, walkRun: 0.20, runWalk: 0.22, runIdle: 0.24, idleRun: 0.22, idleSwap: 0.25,
               actionToIdle: 0.20, actionToMove: 0.15, chain: 0.08 };
  // Facing follows the stick like the pre-PR63 hero (1/6 of the remaining angle per 60 Hz frame), frame-rate independent.
  const TURN_K = 10.94;
  const TURN_MAX = [9.0, 6.0];                   // rad/s cap on the turn: walking, running
  const MAX_STEP = 0.25;                         // collision sub-step (m): no tunnelling at run speed or low FPS
  const BUFFER = 0.16;                           // input buffer (s): a press 160 ms early still lands on the next window
  const STRING_BUFFER = 0.38;                    // inside a swing a press is held this long for the next cut (fast mashing chains instead of dropping)

  // Clips used (everything else in the file is dropped after load).
  const CLIPS = {
    idle: 'kbs_ready_idle', cidle: 'Axe_CombatIdle', walk: 'walk_casual', run: 'sprint_loop_quaternius',
    atkR: 'Attack_Right', atkD: 'km_attack_slash_sword', finH: 'Finisher_Heavy', finJ: 'Finisher_Jump',
    dodge: 'km_dodge_back', dodgeM: 'km_dodge_back_mirror', stagger: 'fall', knock: 'km_knockdown_getup_mirror',
    push: 'push_object', pushEnter: 'push_enter_quaternius', equip: 'Axe_Equip', unequip: 'Axe_Unequip'
  };
  // Directional walk (strafe) set. Forward is CLIPS.walk; the other cardinal directions are the real authored strafe /
  // backpedal clips of Sin_Final_Enhanced.glb. Diagonals are a phase-synchronised blend of the two neighbouring cardinals,
  // weighted so the blended stance-foot travel points exactly along the requested direction (the dedicated diagonal clips
  // Loco_Walk_FL/FR/BL/BR are 2 cm shuffle steps at ~0.17 m/s and would slide at walking pace).
  //   loop = [from, to] loop window in clip seconds (km_walk_left does not close on its own: 3 strides end at 3.2 s).
  //   The left strafe is Loco_Walk_R mirrored on the rig at load. Loco_Walk_R is itself the cleaned mirror of the authored
  //   km_walk_left (loop closed, feet on the floor); km_walk_left as stored hovers ~4 cm and its loop jumps 28 deg, so it is
  //   only the fallback when the mirror cannot be built.
  // rate: playback rate of the directional loop. Loco_Walk_B is authored as a slow, cautious backpedal (2.07 s stride
  // cycle, 58 steps/min, 0.45 m/s) that reads sluggish next to the 1.07-1.17 s side / forward cycles; at 1.55x it steps at
  // ~90 steps/min (1.33 s cycle, ~0.7 m/s, inside the human backward-walk range) with its authored stride length, so the
  // root speed scales with the cadence and the feet stay planted
  const DIR_WALK = { wB: { clip: 'Loco_Walk_B', rate: 1.55 }, wR: { clip: 'Loco_Walk_R' }, wL: { mirror: 'wR', name: 'Loco_Walk_L_mirror', clip: 'km_walk_left', loop: [0, 3.2], seam: 0.25 } };
  // Free-play cadence only: small step-frequency corrections to the tuned forward and side loops, a little more
  // pace for the cautious backpedal, and a heavier sprint. Never scale root travel without scaling step time.
  const PLAYER_GAIT = { walk: 1.13, wR: 1.14, wB: 1.18, wL: 1.14, run: 0.94 };
  const DIR_KEYS = ['walk', 'wR', 'wB', 'wL'];
  const LICENSED_GAIT = Object.freeze({
    walk: 'SinGait_Walk_F', wB: 'SinGait_Walk_B',
    wL: 'SinGait_Walk_L', wR: 'SinGait_Walk_R', run: 'SinGait_Run_F'
  });
  // Run start / stop: the sprint clip's cadence ramps (stride length kept, so the feet stay planted) instead of the root
  // jumping to 9.4 m/s inside a 0.22 s crossfade (~4 g). Start: from `from` x to full rate over `up` s (0 -> 9.4 m/s in
  // ~0.6 s, a hard GoW-style launch); release: the stride slows to `down` x over `brake` s before the phase-matched walk
  // takes over, so the hero plants and decelerates instead of snapping from a sprint into a walk.
  const RUN_RAMP = { from: 0.7, up: 0.4, down: 0.7, brake: 0.22 };
  const DIR_PACE_MAX = 1.2;                      // cadence boost cap on the blended diagonals
  // forward diagonals: a person walking diagonally forward turns the hips and feet toward the travel and keeps the chest
  // and head on the view (GoW strafe-walk), they do not blend a forward stride with a side-step (the two strides
  // disagree on which foot is down and the blended sole skated ~2 m/s). Up to `max` the forward walk plays on hips
  // yawed toward the travel, fading back to the side-step by `end`; the spine takes `counter` of the yaw back.
  const HIP_TWIST = { max: 50 * Math.PI / 180, full: 45 * Math.PI / 180, end: 88 * Math.PI / 180, k: 7, counter: [['spine_01', .25], ['spine_02', .25], ['spine_03', .2], ['neck_01', .12], ['head', .08]] };
  const RISE_LIFT = 0.5;                        // CharacterIK lift code of the get-up foot lock (walk lock, wide release)
  const REVERSE_PAUSE = 0.18;                   // s: the plant between a walk and its reversal
  const DIR_BLEND_K = 5;                        // 1/s: directional weights follow a stick change in ~0.1 s
  // Attack data, from the axe-head trajectory of each clip (60 Hz edge-speed peaks) + the file's combat metadata.
  //   from = first clip frame used, wind = windup end, act = active (hit) window, cancel = earliest chain point,
  //   move = locomotion cancel, end = blend back to the base pose, open = combo input accepted from.
  //   tempo = playback-rate curve in CLIP time ([clipTime, rate] breakpoints, rate held until the next one): the
  //   anticipation is compressed, the swing keeps its authored speed, the follow-through settles fast. Every
  //   window above stays in clip time, so retiming never moves a hit, an effect or a cancel point off its pose.
  const ATTACKS = {
    // right-to-left horizontal cut: 0.27 s anticipation, edge peak 29 m/s at 0.32 s
    atkR: { clip: 'atkR', tempo: [[0, 1.2], [0.25, 1.0], [0.42, 1.7]], wind: 0.26, act: [0.27, 0.40], impact: 0.33, open: 0.12, cancel: 0.47, move: 0.56, end: 0.86, blendIn: 0.06, dmg: 10, push: 0.45 },
    // diagonal cut from above (km_attack_slash_sword): wide stance, axe raised over the right shoulder, edge peak
    // 19 m/s at 1.02 s descending from 1.7 m to the knee; the mocap lead-in before 0.35 s is never played
    // the cut lands on the right of the clip's root (-106 deg at contact): against a target the body pivots by
    // `pivot` rad through the anticipation (side-on cleave, right shoulder to the target) so the edge meets it
    atkD: { clip: 'atkD', from: 0.35, pivot: 1.85, tempo: [[0, 1.9], [0.9, 1.15], [1.12, 1.75]], wind: 0.92, act: [0.94, 1.11], impact: 1.02, open: 0.62, cancel: 1.2, move: 1.34, end: 1.68, blendIn: 0.07, dmg: 12, push: 0.55 },
    finH: { clip: 'finH', tempo: [[0, 1.3], [0.6, 1.0], [0.92, 1.5]], wind: 0.68, act: [0.70, 0.88], impact: 0.79, open: 0.95, cancel: 1.12, move: 1.18, end: 1.62, blendIn: 0.08, dmg: 26, push: 0.7, heavy: true, charge: { at: 0.5, full: 0.85, max: 1.6 } },
    // the leaping overhead cleave: played whole (full), the landing recovery included, never cut into a blend
    finJ: { clip: 'finJ', tempo: [[0, 1.2], [0.66, 1.0], [0.92, 1.3]], wind: 0.74, act: [0.74, 0.87], impact: 0.81, open: 0.95, cancel: 1.80, move: 1.86, end: 1.86, blendIn: 0.08, dmg: 34, push: 0.95, heavy: true, landing: 0.84, full: true, finisher: 'leap' }
  };
  const AXE_ATTACK_CLIPS = {
    sweep: 'Axe_Sweep_TwoHand', triple: 'Axe_Combo_3Hit', leap: 'Axe_Leap_Slam',
    charge: 'Axe_Charge_Attack', spin: 'Axe_Spin_Attack', riseSlash: 'Axe_Rising_Slash',
    runSlam: 'Axe_LeapSlam_Run', spinKick: 'Axe_SpinJump_R', parryCut: 'Axe_Parry_Counter',
    // Mixamo Pro Melee Axe / Sword & Shield mocap retargeted onto Sîn (assets/Sin_Mixamo_Anims.glb, tools/mixamo):
    // a one-handed axe like his, so the right-hand grip and the axe line are the performer's own
    m360h: 'mxa_atk_360h', m360l: 'mxa_atk_360l', mBack: 'mxa_atk_back', mDown: 'mxa_atk_down', mHoriz: 'mxa_atk_horiz',
    mKick: 'mxa_kick1', mRunJump: 'mxa_runjump_atk', mLunge: 'mxs_attack2',
    // round 3, bare-handed (axe on the back): the crouched spinning sweep kick of the great-sword pack and the flying
    // knee + right cross of Extras2 (its own root motion: the leap carries him ~2 m)
    uSpin: 'mxg_kick2', uJumpKnee: 'mx2_knee_combo'
  };
  // Mixamo clips cut at load to the part the game plays ([from, to] s; the _RM root-motion pair is cut the same way)
  const MIX_TRIM = { mxa_react_gut: [0, 1.1], mxa_react_r: [0.05, 1.2], mxa_react_l: [0, 0.95], mxa_battlecry: [0, 2.45], mxe_dodge_f: [0.08, 0.95], mxe_dodge_b: [0.05, 1.05], mxe_quick_roll: [0, 1.3] };
  // Active intervals bracket the forward blade velocity peaks measured from
  // the rig and the original axe attachment at 60 Hz.
  const AXE_ATTACKS = {
    sweep: { act: [.34, .48], impact: .40, open: .26, cancel: .58, end: .96, tempo: [[0, 1.12], [.49, 1.25]], dmg: 14 },
    triple: { act: [.30, .43], impact: .367, open: .33, cancel: .51, end: .61, tempo: [[0, 1.15]], dmg: 12 },
    tripleTwo: { clip: 'triple', act: [.67, .82], impact: .75, open: .69, cancel: .91, end: 1.02, tempo: [[0, 1.1]], dmg: 14 },
    tripleThree: { clip: 'triple', act: [1.15, 1.32], impact: 1.233, open: 1.29, cancel: 1.46, end: 1.8, tempo: [[0, 1.05], [1.33, 1.25]], dmg: 18 },
    leap: { act: [1.06, 1.19], impact: 1.15, landing: 1.17, open: 1.17, cancel: 1.37, end: 2.0, tempo: [[0, 1.15], [1.2, 1.28]], dmg: 32, heavy: true },
    charge: { stopAt: .5, act: [1.04, 1.24], impact: 1.15, open: 1.2, cancel: 1.39, end: 1.72, tempo: [[0, 1.35], [1, 1], [1.25, 1.3]], dmg: 28, heavy: true,
      charge: { at: .61, full: .65, max: 1.2 } },
    // #94 Axe_Spin_Attack (Whirlwind): played whole (full), two cuts through the turn (rehit), the axe raised and brought down
    spin: { act: [.34, .80], impact: .40, rehit: .62, open: .58, cancel: 1.30, move: 1.34, end: 1.34, tempo: [[0, 1.08], [.8, 1.1]], dmg: 24, heavy: true, full: true, finisher: 'spin' },
    chop: { act: [.70, .97], impact: .86, open: .55, cancel: 1.12, move: 1.3, end: 1.6, tempo: [[0, 1.3], [.62, 1.0], [.98, 1.35]], dmg: 30, heavy: true, landing: .9 },
    riseSlash: { act: [.31, .47], impact: .383, open: .33, cancel: .60, end: .99, tempo: [[0, 1.1], [.49, 1.15]], dmg: 16 },
    runSlam: { from: .17, act: [1.04, 1.18], impact: 1.13, landing: 1.17, open: 1.14, cancel: 1.36, end: 1.67, tempo: [[0, 1.15], [1.2, 1.22]], dmg: 30, heavy: true },
    spinKick: { from: .83, act: [1.26, 1.43], impact: 1.333, open: 1.42, cancel: 1.72, end: 2.14,
      tempo: [[0, 1.25], [1.26, 1], [1.44, 1.35]], dmg: 17, foot: true },
    parryCut: { from: .22, act: [.77, 1.00], impact: .933, open: .94, cancel: 1.10, end: 1.53, tempo: [[0, 1.32], [.77, 1], [1, 1.25]], dmg: 25, heavy: true },
    // Mixamo set (edge peaks: 360h 24 m/s @1.05, 360l 16 @.93, backhand 16.5 @1.03 + 10.6 @1.30, downward 18.8 @.82,
    // horizontal 22 @.98, kick foot 14 @.55, run-jump 25.5 @1.70 at the top of a 1.1 m leap, lunge 23 @.55).
    // The performer's wind-ups are long (0.8-1 s): the anticipation is played fast, the cut at its own speed.
    // The 360s, the backhand, the kick and the run-jump swap the lead foot through the cut and only come back to the guard
    // stance late in the clip: their cancel / move / end sit where the feet are back within ~0.25 m of the combat idle,
    // so the next move never starts on teleported feet (stance audit: tools/mixamo, contact sheets in the evidence folder);
    // the recovery runs fast instead. chainIn: a longer cross-fade into these moves (feet blend, no pop).
    m360h: { from: .18, act: [.95, 1.16], impact: 1.05, open: .85, cancel: 2.36, move: 2.36, end: 2.45, tempo: [[0, 1.71], [.85, 1.05], [1.2, 1.93]], dmg: 22, heavy: true, push: .8, chainIn: .14 },
    m360l: { from: .08, act: [.83, 1.02], impact: .93, open: .75, cancel: 1.95, move: 1.95, end: 2.05, tempo: [[0, 1.65], [.75, 1.05], [1.05, 1.81]], dmg: 18, heavy: true, push: .6, chainIn: .14 },
    mBack: { from: .12, act: [.94, 1.38], impact: 1.03, rehit: 1.22, open: .95, cancel: 2.4, move: 2.4, end: 2.5, tempo: [[0, 1.71], [.9, 1.05], [1.4, 1.98]], dmg: 15, chainIn: .14 },
    mDown: { act: [.72, .92], impact: .82, open: .62, cancel: 1.1, move: 1.25, end: 1.5, tempo: [[0, 1.49], [.65, 1.0], [.95, 1.59]], dmg: 26, heavy: true, push: .8, landing: .84, chainIn: .14 },
    mHoriz: { act: [.88, 1.08], impact: .98, open: .8, cancel: 1.25, move: 1.4, end: 1.7, tempo: [[0, 1.65], [.8, 1.05], [1.1, 1.65]], dmg: 20, push: .6, chainIn: .14 },
    mKick: { from: .25, act: [.47, .63], impact: .55, open: .5, cancel: 1.12, move: 1.12, end: 1.25, tempo: [[0, 1.54], [.45, 1.0], [.66, 1.59]], dmg: 12, push: 1.1, foot: true, chainIn: .14 },
    mRunJump: { from: .1, act: [1.6, 1.8], impact: 1.7, landing: 1.72, open: 1.75, cancel: 2.73, move: 2.73, end: 2.8, tempo: [[0, 1.43], [1.45, 1.0], [1.85, 1.65]], dmg: 36, heavy: true, push: 1.0, full: true, finisher: 'leap', chainIn: .14 },
    // measured (tests/mixamo-preview measure, ball / knee speed): uSpin sweeps 0.60-0.73 and again 0.90-1.03; uJumpKnee
    // leaves the floor at 0.57, knee at the apex 0.8-1.0, the right cross 1.2-1.3, lands crouched 1.55-2.3
    uSpin: { act: [.6, 1.05], impact: .7, open: .95, cancel: 1.3, move: 1.35, end: 1.5, tempo: [[0, 1.35], [.55, 1.0], [1.1, 1.5]], dmg: 18, push: 1.2, heavy: true, limb: 'ff', chainIn: .14 },
    uJumpKnee: { act: [.62, 1.32], impact: .95, landing: 1.56, open: 1.6, cancel: 2.3, move: 2.4, end: 2.6, tempo: [[0, 1.25], [.55, 1.0], [1.4, 1.6]], dmg: 24, heavy: true, push: 1.0, full: true, limb: 'kn', chainIn: .14 },
    mLunge: { act: [.47, .66], impact: .55, open: .5, cancel: .86, move: .88, end: .9, tempo: [[0, 1.32], [.45, 1.0], [.7, 1.43]], dmg: 18, push: .6, chainIn: .14 }
  };
  // Unarmed set (axe on the back): windows cut at load from the boxing / kick mocap of Sin_Final_Enhanced.glb
  // (mx_boxing #75, mx_big_front_kick #74; mx_shadow_boxing #81 hops between punches, mx_roundhouse_kick #80 is a
  // jumping spin kick that starts facing away). The performer squares up to a
  // different bearing in every exchange, so each window is turned about the vertical (`yaw`, deg) until the striking
  // limb at full extension points along the hero's forward; the pelvis keeps its authored weight shift but starts
  // centred (no drift). src = [clip, from, to] in authored seconds; every window below is in subclip time, bracketing
  // the measured limb-speed peak (hand / ball of the foot relative to the pelvis, 60 Hz) and the full extension.
  //   limb = striking contact chain (hl / hr: forearm -> fist, fl / fr: foot -> ball)
  //   yaw = turn baked into the window so its starting hips match the ready stance (the take stays continuous from
  //   one window to the next); aim = bearing of the fist at full extension relative to the hips (deg, + = left):
  //   the boxer stands bladed, so through the anticipation the root turns until the fist line meets the target
  const UNARMED = {
    uJab: { src: ['mx_boxing', 13.0, 13.52], yaw: 12, aim: 45, limb: 'hl', act: [.22, .37], impact: .35, open: .12, cancel: .42, end: .5, tempo: [[0, 1.2], [.22, 1.05], [.38, 1.3]], dmg: 6, push: .25 },
    uDouble: { src: ['mx_boxing', 9.2, 9.8], yaw: 12, aim: 45, limb: 'hl', act: [.12, .48], impact: .45, open: .2, cancel: .54, end: .6, tempo: [[0, 1.15], [.32, 1.05]], dmg: 8, push: .3 },
    uCross: { src: ['mx_boxing', 9.8, 10.6], yaw: 12, aim: 45, limb: 'hr', act: [.17, .52], impact: .25, open: .3, cancel: .6, end: .78, tempo: [[0, 1.1], [.53, 1.3]], dmg: 10, push: .45 },
    uFront: { src: ['mx_big_front_kick', 3.2, 4.9], yaw: 31, aim: 0, limb: 'fr', act: [.5, .82], impact: .78, open: .85, cancel: 1.05, end: 1.35, tempo: [[0, 1.3], [.5, 1.0], [.83, 1.3]], dmg: 16, push: .9, heavy: true }
  };
  // Synthesized axe moves (round 2), cut from long mocap takes of Sin_Final_Enhanced.glb the way UNARMED is
  // (src = [clip, from, to], yaw = turn baked in so the blow lands on the hero's forward; right hand keeps the axe):
  //   chop: the two-handed overhead executioner's cleave of kbs_sword_combo_01 (#70) 3.10-4.75 s: both hands lift
  //   the haft over the head (0.1-0.5), drive it straight down (hand speed peak at 0.86, -10 deg off the hips' line,
  //   both hands 7-9 cm apart on the haft) and settle low. The heavy of the launcher and of the pause stance.
  //   fistGuard (round 3): the bare-handed guard, the boxer's high guard of mx_boxing 0-1.0 s (both fists at the jaw,
//   right hand 0.47-0.50 m above the hips, < 6 cm drift: a breathing hold). Replaces the shield-arm idle of GUARD_CLIPS,
//   which bare-handed read as a stiff arm held straight out. Upper-body overlay only, like the axe guard.
  const AXE_SYNTH = { chop: { src: ['kbs_sword_combo_01', 3.10, 4.75], yaw: 10 }, fistGuard: { src: ['mx_boxing', 0, 1.0], yaw: 12 } };
  const UNARMED_GRAPH = { uJab: { light: 'uDouble', heavy: 'uFront' }, uDouble: { light: 'uCross', heavy: 'uFront' }, uCross: { light: 'uFront', heavy: 'uSpin' }, uFront: { light: 'uJab', heavy: 'uSpin' } };
  const UNARMED_OPEN = { light: 'uJab', heavy: 'uFront' };
  // Kratos-style strings (GoW 2018 / Ragnarok Leviathan Axe):
  //   light  L L L L L ...........  atkR > sweep > triple > tripleTwo > tripleThree, then L = the whirlwind (spin)
  //   Pride of the Frost  L L L H .  the light string breaks into the leaping overhead cleave (finJ) from its 3rd cut on
  //   heavy  H H H ...............  overhead cleave (finH, chargeable) > whirlwind (spin) > leaping cleave (finJ)
  //   launcher  L H ..............  rising slash > H leap slam / L spin-jump kick
  //   pause combo ................  pause after a cut (back in the stance, PAUSE s) then L = whirlwind, H = leap slam
  const AXE_GRAPH = {
    atkR: { light: 'sweep', heavy: 'riseSlash' }, sweep: { light: 'triple', heavy: 'spin' },
    triple: { light: 'tripleTwo', heavy: 'finJ' }, tripleTwo: { light: 'tripleThree', heavy: 'finJ' },
    tripleThree: { light: 'spin', heavy: 'finJ' },
    finH: { heavy: 'm360h', light: 'sweep' }, spin: { heavy: 'finJ', light: 'mKick' },
    charge: { light: 'sweep', heavy: 'spin' }, runSlam: { light: 'sweep', heavy: 'spin' },
    riseSlash: { heavy: 'chop', light: 'spinKick' }, parryCut: { light: 'sweep', heavy: 'spin' }, chop: { light: 'sweep', heavy: 'finJ' }, leap: { light: 'atkR', heavy: 'spin' },
    // Mixamo strings: H H H H = overhead cleave > 360 cleave > whirlwind #94 > leaping cleave; whirlwind > L = front kick;
    // kick > L horizontal / H downward; 360 > L backhand (two cuts) > L horizontal > H low 360; sprint L lunge, sprint H leap
    m360h: { heavy: 'spin', light: 'mBack' }, mBack: { light: 'mHoriz', heavy: 'mDown' }, mHoriz: { light: 'atkR', heavy: 'm360l' },
    m360l: { heavy: 'finJ', light: 'mKick' }, mDown: { light: 'mKick', heavy: 'finJ' }, mKick: { light: 'mHoriz', heavy: 'mDown' },
    mLunge: { light: 'sweep', heavy: 'm360h' }, mRunJump: { light: 'atkR', heavy: 'spin' }
  };
  const PAUSE = { from: 0.3, to: 0.9, light: 'spin', heavy: 'chop' };
  // Step-in (limited motion warping): from the first frame to the start of the active window an attack closes the
  // distance to the fight's target until the edge reaches it (`reach`, m from the target's centre), by at most
  // `step` m, through the normal collision steps: no teleport, no sliding into the target.
  // The fight's target is the Guardian (body radius ~1 m), so the bare-handed reaches sit outside his body and every
  // cut of the axe strings closes in, not only the opener (a GoW-style lunge of up to ~0.9 m through the wind-up).
  const WARP = { uJab: { reach: 1.55, step: 0.7 }, uCross: { reach: 1.6, step: 0.7 }, uDouble: { reach: 1.55, step: 0.6 }, uFront: { reach: 1.9, step: 0.8 },
    atkR: { reach: 1.85, step: 0.9 }, atkD: { reach: 1.9, step: 0.55 }, finH: { reach: 1.9, step: 0.9 }, finJ: { reach: 1.95, step: 1.1 },
    sweep: { reach: 1.9, step: 0.8 }, triple: { reach: 1.85, step: 0.8 }, tripleTwo: { reach: 1.85, step: 0.7 }, tripleThree: { reach: 1.9, step: 0.8 },
    spin: { reach: 1.9, step: 0.6 }, chop: { reach: 1.95, step: 0.9 }, riseSlash: { reach: 1.85, step: 0.8 }, spinKick: { reach: 1.7, step: 0.6 }, parryCut: { reach: 1.85, step: 0.9 },
    m360h: { reach: 1.9, step: 0.8 }, m360l: { reach: 1.85, step: 0.7 }, mBack: { reach: 1.85, step: 0.7 }, mDown: { reach: 1.95, step: 0.9 }, mHoriz: { reach: 1.9, step: 0.8 },
    mKick: { reach: 1.6, step: 0.6 }, mRunJump: { reach: 2.0, step: 1.4 }, mLunge: { reach: 1.9, step: 1.0 },
    uSpin: { reach: 1.5, step: 0.4 }, uJumpKnee: { reach: 2.2, step: 1.2 } };
  const rateAt = (A, t) => { let r = 1; for (const [at, v] of A.tempo || []) if (t >= at) r = v; return r; };
  // grace: a press this soon after a string's last cut ended (back in the stance) still continues the string
  const COMBO = { grace: 0.3, light: ['atkR', 'atkD', 'finH'], heavyAfterLight: 'finJ', heavy: 'finH', sprintLight: 'atkR', sprintHeavy: 'finJ' };
  // Charged heavy: holding heavy freezes the raised axe at charge.at (clip time) and builds charge over `full`
  // seconds (released automatically after `max`). Dodge counter: a light press late in a dodge (after its
  // invulnerable frames) cancels straight into a counter-slash.
  const COUNTER = { after: 0.9, damage: 1.25, parry: 0.75 };   // parry: a perfect parry leaves a counter-ready guard (s)
  // Dodge: km_dodge_back from the end of its idle lead-in; its own root motion (extracted from the planted feet) moves the hero.
  const DODGE = { from: 0.50, to: 1.75, iframes: [0.58, 0.95], cancel: 1.40, blendIn: 0.06 };
  // Gameplay windows in authored clip seconds, independent of the pelvis-speed markers.
  const ENHANCED_DODGE = {
    sideL: { clip: 'Dodge_Left', from: 0.14, rate: 1.45, iframes: [0.26, 0.56], cancel: 0.72 },
    sideR: { clip: 'Dodge_Right', from: 0.14, rate: 1.45, iframes: [0.26, 0.56], cancel: 0.72 },
    evadeBack: { clip: 'Axe_Dodge_Back', rate: 1, iframes: [0.10, 0.37], cancel: 0.51 },
    evadeRoll: { clip: 'Axe_Dodge_Roll', rate: 1.25, iframes: [0.16, 0.55], cancel: 0.79 },
    // Mixamo: stick forward = the forward evade (2 m lunge-step), stick back = the long back-step (2 m hop), sprinting = the
    // roll that comes up running (3 m). Clip times after MIX_TRIM.
    evadeFwd: { clip: 'mxe_dodge_f', rate: 1.3, iframes: [0.12, 0.62], cancel: 0.74 },
    hopBack: { clip: 'mxe_dodge_b', rate: 1.3, iframes: [0.12, 0.7], cancel: 0.85 },
    rollRun: { clip: 'mxe_quick_roll', rate: 1.3, iframes: [0.04, 0.72], cancel: 0.92 }
  };
  const EVADE_STRETCH = 1.55;                    // quick side evade: Dodge_Left/Right root travel x1.55 (0.62 m -> ~0.96 m)
  const RISE_TURN = -79;                         // deg: Combat_Get_Up ends turned this far from its start (hips, measured)
  const ENHANCED_REACTIONS = {
    down: 'Combat_Knockdown', rise: 'Combat_Get_Up',
    deathFall: 'Combat_Death', deathCollapse: 'Combat_Death_Collapse'
  };
  // Model forward is +Z and model left is +X. Hit direction is the
  // incoming strike's travel, so the source lies in the opposite direction.
  // Rage (GoW Spartan Rage): the meter fills from the blows Sîn lands and the ones he takes; full = the Rage button
  // lights; pressing it plays #4 (monstertransformation_quaternius: crouch, arms thrown wide, roar) whole and lights
  // the aura at the roar (burst, clip s). While it lasts (drain) the swings play faster (tempo), light / medium
  // blows only bend the spine (hyper armour), Sîn deals dmg x and takes taken x (the encounter applies both).
  // The rage roar: Mixamo's battle cry (drops into a crouch, rises with the arms flung wide and roars from 0.7 s) reads as
  // Kratos' Spartan Rage far better than #4's creature transformation, which stays as the fallback without the pack.
  const RAGE_CLIPS = { rageAct: 'mxa_battlecry' };
  const RAGE_FALLBACK = { rageAct: 'monstertransformation_quaternius' };
  const RAGE = { max: 100, dealt: { light: 3, heavy: 5 }, hurt: 8, drain: 100 / 13, burst: 0.75, tempo: 1.32, dmg: 1.9, taken: 0.35, posture: 1.8, blendIn: 0.12 };
  const HIT_SIDES = ['Front', 'Left', 'Back', 'Right'];
  const HIT_REACTIONS = Object.fromEntries(['Light', 'Heavy'].flatMap(weight =>
    HIT_SIDES.map(side => [weight + side, 'Hit_' + weight + '_' + side])
  ));
  // medium blows: the Mixamo large reacts (gut punch doubling over, spun from the left / right), back stays authored
  Object.assign(HIT_REACTIONS, { HeavyFront: 'mxa_react_gut', HeavyLeft: 'mxa_react_l', HeavyRight: 'mxa_react_r' });
  const JUMP_CLIPS = { jumpStart: 'Jump_Start', jumpAir: 'Jump_Air', jumpLand: 'Jump_Land', jumpLeap: 'kr_run_jump_obstacle_tk02' };
  // Moving jump: the running leap of kr_run_jump_obstacle_tk02 (left-foot take-off at 2.27 s, both arms swing out for
  // balance, right-foot landing at 2.90 s, 0.63 s airborne, pelvis rises 0.59 m in the clip itself). The standing
  // Jump_Start / Air / Land set reaches both arms overhead, which reads as a basketball jump out of a run; it stays for
  // the standing jump only. The leap carries its own height, so the root stays on the floor and keeps the entry speed.
  //   from = first frame (last run stride), take / land = foot contacts, out = hand back to locomotion
  const LEAP = { from: 2.12, take: 2.27, land: 2.90, out: 3.02, blendIn: 0.08, blendOut: 0.14, walkSpeed: 3.0 };   // a leap out of a walk carries a short run-up (3 m/s)
  const JUMP = { entry: .38, takeoff: .6333, prepareRate: 2.1, lift: 4.15, gravity: 11.5, recovery: .35 };
  // Armed, out of combat: after RELAX.after s standing still with the axe drawn (no target, no fight), Sîn rests the
  // axe on his shoulder (Idle_AxeShoulder Enter -> Loop); any stick, press, guard or target brings him back
  // (Exit when he stays put, a direct blend into the walk when he moves). The crouched Axe_CombatIdle stays the stance
  // whenever a fight is on.
  const RELAX_CLIPS = { relaxEnter: 'Idle_AxeShoulder_Enter', relaxLoop: 'Idle_AxeShoulder_Loop', relaxExit: 'Idle_AxeShoulder_Exit' };
  const RELAX = { after: 3.5, quiet: 4.0, blendIn: 0.4, toLoop: 0.12, toMove: 0.22, exitRate: 1.35, exitOut: 0.2 };
  const GUARD_CLIPS = { guardEnter: 'Axe_Block_Enter', guardLoop: 'Axe_Block_Loop',
    guardHit: 'Axe_Block_Impact', guardParry: 'Axe_Perfect_Parry',
    guardStepUp: 'Axe_Guard_StepFwdR_High', guardStepBack: 'Axe_Guard_StepBackL_Overhead',
    guardTurnHigh: 'Axe_TurnR_GuardHigh', guardTurnBack: 'Axe_Guard_StepBack_TurnR',
    // round 3, bare hands (axe on the back): Mixamo's forearm guard held up in front of the face, and its braced impact
    fistGuard: 'mxs_block_idle',
    // round 4, Sîn's shield (assets/Sin_Shield.glb on the left hand): Mixamo Sword & Shield block (raise), block idle
    // (held) and the two braced impacts (the shield takes the blow, the arm gives and comes back up)
    shieldIn: 'mxs_block', shieldLoop: 'mxs_block_idle', shieldHit: 'mxs_impact1', shieldHitHeavy: 'mxs_impact2' };
  // the shield's grip in hand_l space (solved in tests/shield-preview.html on mxs_block_idle: the fist closes on the
  // vertical hand strap 0.30 from the centre, the forearm lies along the buckled arm strap, the face looks out past
  // the back of the hand, 0.70 m across); the transform is the bone's own, so it tracks hand and forearm exactly
  const SHIELD_GRIP = { pos: [-0.00858, -0.06252, 0.02597], quat: [0.0014231, -0.0212491, 0.6674871, 0.7443167], scale: 0.37838 };
  const SHIELD_KEYS = ['shieldIn', 'shieldLoop', 'shieldHit', 'shieldHitHeavy'];   // fistGuard is re-cut from mx_boxing (AXE_SYNTH); a blow on it = the guard recoil, fists stay up
  const AXE_GUARD_KEYS = ['guardEnter', 'guardLoop', 'guardHit', 'guardParry'];
  // round 6, the Leviathan-style throw / recall (assets/Sin_AxeThrow_Anims.glb: Mixamo X Bot clips retargeted with
  // tools/mixamo/retarget.py, open right hand; measured on Sîn's rig at 30 Hz):
  //   axThrow  <- Mixamo "Throw" (overhand), source frames 5-56: wind-up 0-0.52 (axe cocked over the right shoulder),
  //               whip 0.53-0.77 (axe-head peak 16.8 m/s at 0.733), RELEASE 0.683, follow-through / recovery to 1.63
  //   axRecall <- Mixamo "Reaching Out", source frames 30-92: the right arm rises from the side to straight out, palm open
  //               (fully out at 1.85); played on the right-arm layer, so Sîn keeps walking / running while he calls the axe
  // axe-1.1: axw_throw2 (assets/Sin_AxeThrow2_Anims.glb, baked by tools/axe-throw/author.html from axw_throw, upper body
  // only, on the armed-idle pelvis): a direct Kratos wind-up from the armed idle up to the cocked axe over the right shoulder
  // (0-0.30, no low back-swing past the thigh), then the take's whip / release / follow-through from its cocked frame
  // (axw_throw 0.44 -> 0.30). The chest turn is capped (<= 24 deg vs the pelvis) and spread evenly over spine_01..03
  // (<= 10 deg per bone, no candy-wrap at the belt); the head stays on the aim through neck + head. No extra twist layer.
  // axe-1.2 (the user's GoW reference video): axw_throw3 / axw_recall2 (assets/Sin_AxeThrow3_Anims.glb, same tool):
  // throw2 + the LEFT arm raised forward as the aim guide through the throw, and a deep follow-through that drags the
  // right hand across the body to the front of the left hip; recall2 = the approved recall arm with the palm turned up /
  // slightly in and the fingers straight, spread and tensed at full reach. The left-foot step / hip dip of the throw and
  // the catch's knee dip are procedural (lowerBody(), leg two-bone IK, feet planted).
  const AXE_THROW_CLIPS = { axThrow: 'axw_throw3', axRecall: 'axw_recall2' };
  // axe-2 (assets/Sin_AxeIdle_Anims.glb, tools/axe-draw/author.html): the Kratos draw from the back (the right hand goes
  // behind the lower back, takes the haft 10 cm up from the pommel with the fist rolled round it, pulls it up / out / forward
  // in a side arc and re-grips down to the pommel on the way, 0.7 s) and the sheathe (its reverse, 0.67 s), on the
  // upper-body layer; the natural idles (the armed one blends over the crouched Axe_CombatIdle out of a fight only): Mixamo Standing Idle (axe arm 9 deg wider, the axe hung head-forward-down by the
  // leg) x3 + the Looking variant (a look round every ~17 s) and Unarmed Idle Looking, both with a breathing layer.
  const AXE2_CLIPS = { aidle: 'idle_axe', idle: 'idle_unarmed', equip: 'axe_draw', unequip: 'axe_sheathe' };
  const DRAW2 = { dur: 0.7, grab: 0.2, hold: 0.235, regrip: 0.55, slide: 0.1, roll: -140 * Math.PI / 180, sheathe: 0.65, clearZ: -0.035 };
  const AXE_THROW_FALLBACK = { axThrow: ['axw_throw2', 'axw_throw'], axRecall: ['axw_recall'] };
  const THROW = {
    start: 0.0,
    windTop: 0.30, release: 0.543, end: 0.96, moveCancel: 0.74,
    tempo: [[0, 1.25], [0.30, 1.1], [0.58, 1.0]],     // axe-1.2 (reference): wind-up 0.24 s, release at ~0.46 s, deep follow-through, ~1.0 s total
    chargeAt: 0.30, chargeFull: 0.6,                   // hold the button: the cocked pose waits at chargeAt (breathing), heavy from 30 %
    breath: { amp: 0.018, hz: 0.32 },                  // chest / collar-bone rise while the charge is held (rad, Hz)
    speed: [27, 36], gravity: 4.2, pitch: 0.035, spin: [17, 23], range: 34, aimCone: 0.5, aimRange: 28,
    dmg: [16, 30], ripDmg: 5, returnDmg: 10,
    recall: { start: 0.8, rate: 3.0, extended: 1.85, rip: 0.16, speed: 34, minT: 0.26, maxT: 1.0 },
    autoRecall: 25, catchRecoil: 0.42, hitstop: { light: 0.055, heavy: 0.075, catch: 0.07 },
    step: { dip: 0.075, fwd: 0.05, len: 0.2, lift: 0.045 },   // throw lower body, x hip height: hip dip, weight shift, left-foot step + its lift
    catchDip: 0.06                                             // catch knee dip, x hip height
  };
  const GUARD_T = 0.02;                           // guard pose: km_dodge_back frame 0 (axe raised across the head)
  const STAGGER = { to: 0.72 };                  // medium hit: first stumble of `fall`
  // Light hit: no clip. A directional, additive flinch of the spine chain and head on top of whatever the body
  // plays (bone-masked, procedural), starting on the contact frame; the action is interrupted for `lock` s.
  const FLINCH = { lock: 0.2, time: 0.34, amp: 0.3, push: 0.16 };

  // ------------------------------------------------------------------ masks
  const RFING = /^(index|middle|ring|pinky|thumb)_0[123]_r$/;
  const RARM = /^(clavicle_r|upperarm_r|upperarm_twist_01_r|lowerarm_r|lowerarm_twist_01_r|hand_r|weapon_r|pauldron_r|Axe_RightHand_Socket)$/;
  const LOWER = /^(root|pelvis|thigh_[lr]|thigh_twist_01_[lr]|calf_[lr]|calf_twist_01_[lr]|foot_[lr]|ball_[lr]|fauld_[a-z]+)$/;
  const nodeOf = n => n.slice(0, n.lastIndexOf('.'));
  const partOf = name => { const n = nodeOf(name); return LOWER.test(n) ? 0 : RFING.test(n) ? 3 : RARM.test(n) ? 2 : 1; };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
  const damp = (k, dt) => 1 - Math.exp(-k * dt);
  // Canonical runtime rig map shared by combat, IK and streamed door scenes.
  function resolveRig(model) {
    const root = model && model.model ? model.model : model;
    const find = names => { for (const n of names) { const o = root && root.getObjectByName && root.getObjectByName(n); if (o) return o; } return null; };
    const side = s => ({
      clavicle: find(['clavicle_' + s, s === 'l' ? 'LeftShoulder' : 'RightShoulder']),
      upperarm: find(['upperarm_' + s, s === 'l' ? 'LeftArm' : 'RightArm']),
      lowerarm: find(['lowerarm_' + s, s === 'l' ? 'LeftForeArm' : 'RightForeArm']),
      hand: find(['hand_' + s, s === 'l' ? 'LeftHand' : 'RightHand']),
      palm: find(['middle_02_' + s, 'middle_01_' + s, 'index_02_' + s, 'thumb_02_' + s])
    });
    const out = { left: side('l'), right: side('r'), weapon: find(['weapon_r']), handSocket: find(['Axe_RightHand_Socket']), backSocket: find(['Axe_Back_Socket']), backHook: find(['Axe_Back_Hook']), axe: find(['Axe']) };
    out.valid = ['left', 'right'].every(s => out[s].upperarm && out[s].lowerarm && out[s].hand) && !!out.weapon;
    return out;
  }
  function curve(pts, x) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    return pts[pts.length - 1][1];
  }

  // ================================================================== ClipLibrary
  // Blend the tail of a loop onto its first frame so the cycle closes without a pop.
  function closeLoop(clip, seam) {
    for (const tr of clip.tracks) {
      const size = tr.getValueSize(), times = tr.times, v = tr.values, n = times.length, dur = times[n - 1];
      if (n < 3) continue;
      for (let i = 0; i < n; i++) {
        const k = sstep((times[i] - (dur - seam)) / seam); if (k <= 0) continue;
        if (size === 4) {
          let ax = v[0], ay = v[1], az = v[2], aw = v[3]; const bx = v[i * 4], by = v[i * 4 + 1], bz = v[i * 4 + 2], bw = v[i * 4 + 3];
          if (ax * bx + ay * by + az * bz + aw * bw < 0) { ax = -ax; ay = -ay; az = -az; aw = -aw; }
          let x = bx + (ax - bx) * k, y = by + (ay - by) * k, z = bz + (az - bz) * k, w = bw + (aw - bw) * k; const L = Math.hypot(x, y, z, w) || 1;
          v[i * 4] = x / L; v[i * 4 + 1] = y / L; v[i * 4 + 2] = z / L; v[i * 4 + 3] = w / L;
        } else for (let c = 0; c < size; c++) v[i * size + c] += (v[c] - v[i * size + c]) * k;
      }
    }
  }
  // Left/right mirror of a clip on this rig: every bone takes its partner's rotation relative to the rest pose, reflected
  // across the model's sagittal plane (model x = left), then re-expressed in its own parent's frame. Fingers and the axe
  // joint keep their own keys (the right hand keeps its grip). Pelvis translation is reflected in model space.
  function mirrorClip(model, clip, name) {
    const bones = []; model.traverse(o => { if (o.isBone) bones.push(o); });
    const byName = new Map(bones.map(b => [b.name, b]));
    const partner = n => {
      let m = n.match(/^fauld_([fsb])([lr])$/); if (m) return 'fauld_' + m[1] + (m[2] === 'l' ? 'r' : 'l');
      m = n.match(/^(.*)_([lr])$/); if (m && !/^(index|middle|ring|pinky|thumb)_0[123]$/.test(m[1])) { const p = m[1] + '_' + (m[2] === 'l' ? 'r' : 'l'); if (byName.has(p)) return p; }
      return null;
    };
    const qTracks = new Map(), pTrack = clip.tracks.find(t => t.name === 'pelvis.position');
    for (const t of clip.tracks) if (t.name.endsWith('.quaternion') && byName.has(nodeOf(t.name))) qTracks.set(nodeOf(t.name), t.createInterpolant());
    const pI = pTrack && pTrack.createInterpolant();
    const times = (clip.tracks.find(t => t.name === 'pelvis.quaternion') || clip.tracks[0]).times;
    const saved = bones.map(b => [b.position.clone(), b.quaternion.clone()]);
    model.updateMatrixWorld(true);
    const qModelInv = model.getWorldQuaternion(new T.Quaternion()).invert();
    const rel = (o, out) => o.getWorldQuaternion(out).premultiply(qModelInv);
    const Q0 = new Map(bones.map(b => [b, rel(b, new T.Quaternion())]));
    const Q0inv = new Map(bones.map(b => [b, Q0.get(b).clone().invert()]));
    const parentRest = new Map(bones.filter(b => !b.parent.isBone).map(b => [b, rel(b.parent, new T.Quaternion())]));
    const Q = new Map(bones.map(b => [b, new T.Quaternion()])), Qm = new Map(bones.map(b => [b, new T.Quaternion()]));
    const out = new Map([...qTracks.keys()].map(n => [n, new Float32Array(times.length * 4)]));
    const pos = pI ? new Float32Array(times.length * 3) : null;
    const d = new T.Quaternion(), l = new T.Quaternion(), v = new T.Vector3(), inv = new T.Matrix4(), m4 = new T.Matrix4();
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      bones.forEach((b, k) => { b.position.copy(saved[k][0]); b.quaternion.copy(saved[k][1]); });
      for (const [n, I] of qTracks) byName.get(n).quaternion.fromArray(I.evaluate(t)).normalize();
      if (pI) byName.get('pelvis').position.fromArray(pI.evaluate(t));
      model.updateMatrixWorld(true);
      for (const b of bones) rel(b, Q.get(b));
      for (const b of bones) {
        const src = byName.get(partner(b.name)) || b;
        d.copy(Q.get(src)).multiply(Q0inv.get(src));               // partner's rotation relative to its rest, model space
        d.set(d.x, -d.y, -d.z, d.w);                                // reflected across the x = 0 plane
        Qm.get(b).copy(d).multiply(Q0.get(b));
      }
      for (const [n, arr] of out) {
        const b = byName.get(n);
        if (/^(index|middle|ring|pinky|thumb)_0[123]_[lr]$|^weapon_r$/.test(n)) l.copy(b.quaternion);
        else l.copy(b.parent.isBone ? Qm.get(b.parent) : parentRest.get(b)).invert().multiply(Qm.get(b));
        l.toArray(arr, i * 4);
      }
      if (pos) {
        const pel = byName.get('pelvis'), root = pel.parent;
        inv.copy(model.matrixWorld).invert();
        pel.getWorldPosition(v).applyMatrix4(inv); v.x = -v.x; v.applyMatrix4(model.matrixWorld);
        l.copy(root.parent.isBone ? Qm.get(root.parent) : parentRest.get(root)).invert().multiply(Qm.get(root));
        m4.compose(root.position, l, root.scale).premultiply(root.parent.matrixWorld);
        v.applyMatrix4(inv.copy(m4).invert()).toArray(pos, i * 3);
      }
    }
    bones.forEach((b, k) => { b.position.copy(saved[k][0]); b.quaternion.copy(saved[k][1]); });
    model.updateMatrixWorld(true);
    const tracks = [...out].map(([n, arr]) => new T.QuaternionKeyframeTrack(n + '.quaternion', times, arr));
    if (pos) tracks.push(new T.VectorKeyframeTrack('pelvis.position', times, pos));
    return new T.AnimationClip(name, clip.duration, tracks);
  }
  function licensedGaitClips(animations, model) {
    const bones = new Set();
    model.traverse(o => { if (o.isBone) bones.add(o.name); });
    const required = ['pelvis', 'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'];
    // This hero's pelvis bind frame is not Y-up. Validate allowed bob in model space,
    // not by rejecting a fixed local component (which would discard correct Z-local bob).
    model.updateMatrixWorld(true);
    const pelvisParent = model.getObjectByName('pelvis')?.parent;
    const pelvisDirection = pelvisParent && new T.Matrix3().setFromMatrix4(
      new T.Matrix4().copy(model.matrixWorld).invert().multiply(pelvisParent.matrixWorld)
    );
    const step = new T.Vector3();
    const result = {};
    for (const [role, name] of Object.entries(LICENSED_GAIT)) {
      const matches = animations.filter(c => c.name === name);
      if (matches.length !== 1) continue;
      const clip = matches[0], keyed = new Set();
      if (!(clip.duration >= .45 && clip.duration <= 3.2) || clip.tracks.length > bones.size + 1) continue;
      const tracks = [];
      for (const t of clip.tracks) {
        const n = nodeOf(t.name);
        if (!bones.has(n) || n === 'root' || /^(?:weapon_r|(?:index|middle|ring|pinky|thumb)_)/.test(n)) continue;
        const allowPosition = t.name === 'pelvis.position';
        if (!allowPosition && t.name !== n + '.quaternion') continue;
        // Protect the character controller's world travel: a captured clip may key only vertical pelvis bob.
        if (allowPosition) {
          let inPlace = !!pelvisDirection;
          for (let i = 3; inPlace && i < t.values.length; i += 3) {
            step.set(t.values[i]-t.values[0],t.values[i+1]-t.values[1],t.values[i+2]-t.values[2]).applyMatrix3(pelvisDirection);
            inPlace = Math.hypot(step.x,step.z) < 1e-4;
          }
          if (!inPlace) continue;
        }
        if (t.times.length < 2 || t.times.length > 360 || !t.times.every(Number.isFinite) || !t.values.every(Number.isFinite)) continue;
        if (t.times[0] < -.01 || t.times[t.times.length - 1] > clip.duration + .01) continue;
        if (!allowPosition) keyed.add(n);
        tracks.push(t);
      }
      if (required.every(n => keyed.has(n))) result[role] = new T.AnimationClip(name, clip.duration, tracks, clip.blendMode);
    }
    return result;
  }
  function buildLibrary(gltf) {
    const byName = new Map(gltf.animations.map(c => [c.name, c]));
    for (const [name, [a, b]] of Object.entries(MIX_TRIM)) for (const n of [name, name + '_RM']) {
      const c = byName.get(n); if (!c) continue;
      const tracks = c.tracks.map(t => t.clone().trim(a, b).shift(-a));
      byName.set(n, new T.AnimationClip(n, Math.min(c.duration, b) - a, tracks, c.blendMode));
    }
    const need = Object.values(CLIPS), missing = need.filter(n => !byName.has(n));
    if (missing.length) throw new Error('SinHero: حركات ناقصة ' + missing.join(', '));
    const lib = {};
    const selected = { ...CLIPS };
    for (const [key, name] of Object.entries({ ...HIT_REACTIONS, ...JUMP_CLIPS, ...GUARD_CLIPS, ...AXE_ATTACK_CLIPS, ...RELAX_CLIPS, ...RAGE_CLIPS, ...AXE_THROW_CLIPS })) {
      if (byName.has(name)) selected[key] = name;
      else if (RAGE_FALLBACK[key] && byName.has(RAGE_FALLBACK[key])) selected[key] = RAGE_FALLBACK[key];
      else if (AXE_THROW_FALLBACK[key] && [].concat(AXE_THROW_FALLBACK[key]).some(n => byName.has(n))) selected[key] = [].concat(AXE_THROW_FALLBACK[key]).find(n => byName.has(n));
      else if (HIT_REACTIONS[key] === name && byName.has('Hit_' + key.replace(/^(Light|Heavy)/, '$1_'))) selected[key] = 'Hit_' + key.replace(/^(Light|Heavy)/, '$1_');   // no Mixamo pack: the authored reaction
    }
    for (const [k, n] of Object.entries(AXE2_CLIPS)) if (byName.has(n)) selected[k] = n;
    const model = gltf.scene;
    const licensed = licensedGaitClips(gltf.animations, model);
    // Keep the legacy measurements for jumps only; this pack does not change jump physics.
    const priorRun = licensed.run ? byName.get(CLIPS.run).clone() : null;
    if (priorRun) closeLoop(priorRun, 0.06);
    lib._priorGait = { walk: licensed.walk ? byName.get(CLIPS.walk) : null, run: priorRun };
    lib.licensedGait = Object.freeze(Object.fromEntries(Object.entries(licensed).map(([k, c]) => [k, c.name])));
    for (const k of ['walk','run']) if (licensed[k]) { byName.set(licensed[k].name, licensed[k]); selected[k] = licensed[k].name; }
    const pelvisParent = model.getObjectByName('pelvis')?.parent;
    model.updateMatrixWorld(true);
    const pelvisBasis = pelvisParent && new T.Matrix3().setFromMatrix4(
      new T.Matrix4().copy(model.matrixWorld).invert().multiply(pelvisParent.matrixWorld)
    );
    const pairs = { ...ENHANCED_REACTIONS, ...AXE_ATTACK_CLIPS };
    for (const [key, { clip }] of Object.entries(ENHANCED_DODGE)) pairs[key] = clip;
    for (const [key, name] of Object.entries(pairs)) {
      const rm = byName.get(name + '_RM');
      if (byName.has(name) && rm) {
        selected[key] = name;
        lib[key + 'Motion'] = pelvisMotion(byName.get(name), rm, pelvisBasis);
      }
    }
    for (const k in selected) {
      const c = byName.get(selected[k]);
      const keepSocket = k === 'equip' || k === 'unequip';
      // The axe is moved by re-parenting between the two sockets; tracks that key the Axe node itself would fight that.
      const tracks = c.tracks.filter(t => { const n = nodeOf(t.name); return n !== 'Axe' && n !== 'Axe_Back_Socket' && n !== 'Axe_Back_Hook' && (keepSocket || n !== 'Axe_RightHand_Socket'); });
      lib[k] = new T.AnimationClip(c.name, c.duration, tracks, c.blendMode);
    }
    for (const [key, D] of Object.entries(DIR_WALK)) {
      if (licensed[key]) { lib[key] = licensed[key]; continue; }
      if (D.mirror) {
        try { if (lib[D.mirror]) { lib[key] = mirrorClip(model, lib[D.mirror], D.name); continue; } }
        catch (e) { console.warn('[SinHero] mirror ' + D.name + ' failed, using ' + D.clip, e); }
      }
      const c = byName.get(D.clip); if (!c) continue;
      // in place: the root bone is never keyed (its constant rest key is dropped), so the controller alone turns and moves the body
      const tracks = c.tracks.filter(t => { const n = nodeOf(t.name); return n !== 'root' && n !== 'Axe' && n !== 'Axe_Back_Socket' && n !== 'Axe_Back_Hook' && n !== 'Axe_RightHand_Socket'; }).map(t => t.clone());
      let dur = c.duration;
      if (D.loop) { for (const t of tracks) t.trim(D.loop[0], D.loop[1]).shift(-D.loop[0]); dur = D.loop[1] - D.loop[0]; }
      lib[key] = new T.AnimationClip(c.name, dur, tracks, c.blendMode);
      if (D.seam) closeLoop(lib[key], D.seam);
    }
    if (lib.rise && pelvisParent) unturnClip(lib, 'rise', RISE_TURN, pelvisBasis);
    for (const key of ['sideL', 'sideR']) if (lib[key] && pelvisParent) { try { deriveEvade(model, lib, key, EVADE_STRETCH, pelvisBasis); } catch (e) { console.warn('[SinHero] evade ' + key, e); } }
    for (const [key, U] of Object.entries({ ...UNARMED, ...AXE_SYNTH })) {
      const c = byName.get(U.src[0]);
      if (c && pelvisParent) lib[key] = cutStrike(c, U, key, pelvisBasis);
    }
    lib.dirWalk = DIR_KEYS.every(k => lib[k]);
    lib.run = lib.run.clone();
    if (!licensed.run) closeLoop(lib.run, 0.06);   // legacy sprint has a seam; licensed cycles are closed by the bake
    if (lib.fistGuard) closeLoop(lib.fistGuard, 0.25);   // the boxer's guard: 1 s breathing hold, seam blended
    // Drop every other clip: one hero, one set of clips in memory.
    // the standing reference for the floor and the foot heights (sole heights decide walk-lock contact): the neutral
    // authored stand, not the combat-ready idle (its bent knees / rolled feet put every contact threshold off)
    lib._calib = byName.get('idle_impatient') || null;
    gltf.animations.length = 0;
    for (const k in selected) gltf.animations.push(lib[k]);
    for (const k of DIR_KEYS) if (k !== 'walk' && lib[k]) gltf.animations.push(lib[k]);
    for (const k in UNARMED) if (lib[k]) gltf.animations.push(lib[k]);
    for (const k in AXE_SYNTH) if (lib[k]) gltf.animations.push(lib[k]);
    return lib;
  }
  // Quick side evade, derived from Dodge_Left / Dodge_Right (a 0.6 m lunge whose trailing foot never leaves the floor):
  // the root travel is lengthened `k` times; the lead foot lands k times further, the trailing foot stays planted in
  // the world until it lifts, then hops in (small arc) to close the stance. Legs are re-solved with a two-bone IK on
  // the real rig at load and baked into the thigh / calf / foot tracks, so the clip still has its own authored body.
  function deriveEvade(model, lib, key, k, basis) {
    const clip = lib[key], M = lib[key + 'Motion'];
    if (!clip || !M) return false;
    const saved = [];
    model.traverse(o => { if (o.isBone) saved.push([o, o.position.clone(), o.quaternion.clone()]); });
    const mx = new T.AnimationMixer(model), act = mx.clipAction(clip); act.play();
    const legs = ['l', 'r'].map(sd => ({ sd, thigh: model.getObjectByName('thigh_' + sd), calf: model.getObjectByName('calf_' + sd), foot: model.getObjectByName('foot_' + sd) }));
    if (legs.some(L => !L.thigh || !L.calf || !L.foot)) { act.stop(); mx.uncacheRoot(model); return false; }
    const ref = clip.tracks.find(t => t.name === 'pelvis.position') || clip.tracks[0];
    const times = Array.from(ref.times), n = times.length;
    const mAt = t => { let i = 0; while (i < M.t.length - 2 && M.t[i + 1] < t) i++; const a = M.t[i], b = M.t[i + 1], f = b > a ? clamp((t - a) / (b - a), 0, 1) : 0; return [M.x[i] + (M.x[i + 1] - M.x[i]) * f, M.z[i] + (M.z[i + 1] - M.z[i]) * f]; };
    const inv = new T.Matrix4(), v = new T.Vector3();
    // 1) authored feet (model space) and root travel
    const feet = [[], []], mot = [];
    for (let i = 0; i < n; i++) {
      mx.setTime(Math.min(times[i], clip.duration - 1e-4)); model.updateMatrixWorld(true); inv.copy(model.matrixWorld).invert();
      for (let j = 0; j < 2; j++) feet[j].push(legs[j].foot.getWorldPosition(new T.Vector3()).applyMatrix4(inv));
      mot.push(mAt(times[i]));
    }
    // world (= in place + root travel) displacement decides the lead foot
    const travel = j => Math.hypot(feet[j][n - 1].x + mot[n - 1][0] - feet[j][0].x, feet[j][n - 1].z + mot[n - 1][1] - feet[j][0].z);
    const lead = travel(0) >= travel(1) ? 0 : 1, trail = 1 - lead;
    // trailing foot swing window: first / last frame its world position moves faster than 0.25 m/s (model units)
    const wx = i => feet[trail][i].x + mot[i][0], wz = i => feet[trail][i].z + mot[i][1];
    let s0 = -1, s1 = -1;
    for (let i = 1; i < n; i++) { const sp = Math.hypot(wx(i) - wx(i - 1), wz(i) - wz(i - 1)) / Math.max(1e-4, times[i] - times[i - 1]); if (sp > .25) { if (s0 < 0) s0 = times[i - 1]; s1 = times[i]; } }
    // the trailing leg cannot stay planted while the body travels k times further: it leaves with the lead foot's landing
    // (first frame after its fastest one where the lead foot's world speed drops under 0.25 m/s: late settling steps don't count)
    const lsp = i => { const a = feet[lead][i], b = feet[lead][i - 1]; return Math.hypot(a.x + mot[i][0] - b.x - mot[i - 1][0], a.z + mot[i][1] - b.z - mot[i - 1][1]) / Math.max(1e-4, times[i] - times[i - 1]); };
    let peak = 1; for (let i = 2; i < n; i++) if (lsp(i) > lsp(peak)) peak = i;
    let landLead = times[n - 1];
    for (let i = peak + 1; i < n; i++) if (lsp(i) < .25) { landLead = times[i]; break; }
    // the trailing foot hops in as the lead foot lands, back to the stance width it started from
    s0 = landLead - .06; s1 = landLead + .16;
    // (world = in-place + k x root travel; the lead foot's last world position, plus the starting stance offset)
    // the stance ends centred under the (stretched) pelvis with the width it started with: the lead foot's authored
    // world path is scaled by `sl` to land there, the trailing foot hops to the other side
    const pel = model.getObjectByName('pelvis'), pIn = [];
    for (let i = 0; i < n; i++) { mx.setTime(Math.min(times[i], clip.duration - 1e-4)); model.updateMatrixWorld(true); inv.copy(model.matrixWorld).invert(); pIn.push(pel.getWorldPosition(new T.Vector3()).applyMatrix4(inv)); }
    const F0 = feet[lead][0], G0 = feet[trail][0], half = new T.Vector3((F0.x - G0.x) / 2, 0, (F0.z - G0.z) / 2);
    const pW = new T.Vector3(pIn[n - 1].x + k * mot[n - 1][0], 0, pIn[n - 1].z + k * mot[n - 1][1]);
    const lEnd = pW.clone().add(half), tEnd = pW.clone().sub(half);
    const aD = new T.Vector3(feet[lead][n - 1].x + mot[n - 1][0] - F0.x, 0, feet[lead][n - 1].z + mot[n - 1][1] - F0.z);
    const sl = Math.max(1, new T.Vector3(lEnd.x - F0.x, 0, lEnd.z - F0.z).dot(aD) / Math.max(1e-6, aD.lengthSq()));
    const midEnd = lEnd.clone().add(tEnd).multiplyScalar(.5), pEnd = new T.Vector3(pIn[n - 1].x + k * mot[n - 1][0], 0, pIn[n - 1].z + k * mot[n - 1][1]);
    const pCorr = midEnd.sub(pEnd); pCorr.y = 0;
    const out = legs.map(L => ({ thigh: new Float32Array(n * 4), calf: new Float32Array(n * 4), foot: new Float32Array(n * 4) }));
    const pelOut = new Float32Array(n * 3), binv = new T.Matrix3().copy(basis).invert();
    const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), dir = new T.Vector3(), bend = new T.Vector3(), nj = new T.Vector3(), tg = new T.Vector3(), ax = new T.Vector3();
    const qa = new T.Quaternion(), qb = new T.Quaternion(), qp = new T.Quaternion(), qf = new T.Quaternion();
    const setW = (bone, q) => { bone.parent.getWorldQuaternion(qp).invert(); bone.quaternion.copy(qp.multiply(q)); bone.updateMatrixWorld(true); };
    const aim = (bone, from, to) => { bone.getWorldQuaternion(qa); qb.setFromUnitVectors(from.normalize(), to.normalize()).multiply(qa); setW(bone, qb); };
    function solve(L, target) {
      L.thigh.getWorldPosition(v1); L.calf.getWorldPosition(v2); L.foot.getWorldPosition(v3); L.foot.getWorldQuaternion(qf);
      const l1 = v1.distanceTo(v2), l2 = v2.distanceTo(v3);
      dir.subVectors(target, v1); const d = clamp(dir.length(), Math.abs(l1 - l2) + .002, l1 + l2 - .004); dir.normalize();
      bend.subVectors(v2, v1); bend.addScaledVector(dir, -bend.dot(dir)); if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1); bend.normalize();
      const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), side = Math.sqrt(Math.max(0, l1 * l1 - along * along));
      nj.copy(v1).addScaledVector(dir, along).addScaledVector(bend, side);
      aim(L.thigh, ax.subVectors(v2, v1), v3.subVectors(nj, v1));
      L.calf.getWorldPosition(v2); L.foot.getWorldPosition(v3); tg.copy(v1).addScaledVector(dir, d);
      aim(L.calf, ax.subVectors(v3, v2), v1.subVectors(tg, v2));
      setW(L.foot, qf);
    }
    // 2) re-solve both legs on every key
    for (let i = 0; i < n; i++) {
      const t = times[i];
      mx.setTime(Math.min(t, clip.duration - 1e-4)); model.updateMatrixWorld(true);
      const [mxv, mzv] = mot[i];
      const wc = sstep((t - s0) / Math.max(.05, s1 - s0 + .1));
      if (pel && wc > 0) { v.copy(pCorr).multiplyScalar(wc).applyMatrix3(binv); pel.position.add(v); pel.updateMatrixWorld(true); }
      if (pel) pel.position.toArray(pelOut, i * 3);
      for (const j of [lead, trail]) {
        const f = feet[j][i], f0 = feet[j][0], goal = new T.Vector3();
        if (j === lead) goal.set(f0.x + sl * (f.x + mxv - f0.x) - k * mxv, f.y, f0.z + sl * (f.z + mzv - f0.z) - k * mzv);
        else {
          // world: planted where it started, then an arc to its new place; back to the in-place frame of the stretched root
          const w = sstep((t - s0) / Math.max(.05, s1 - s0)), f0t = feet[trail][0];
          goal.set(f0t.x + (tEnd.x - f0t.x) * w - k * mxv, f.y + .05 * Math.sin(Math.PI * w), f0t.z + (tEnd.z - f0t.z) * w - k * mzv);
        }
        solve(legs[j], goal.applyMatrix4(model.matrixWorld));
      }
      for (let j = 0; j < 2; j++) { legs[j].thigh.quaternion.toArray(out[j].thigh, i * 4); legs[j].calf.quaternion.toArray(out[j].calf, i * 4); legs[j].foot.quaternion.toArray(out[j].foot, i * 4); }
    }
    act.stop(); mx.uncacheRoot(model);
    for (const [o, p, q] of saved) { o.position.copy(p); o.quaternion.copy(q); }
    model.updateMatrixWorld(true);
    const baked = new Map();
    for (let j = 0; j < 2; j++) for (const part of ['thigh', 'calf', 'foot']) baked.set(part + '_' + legs[j].sd + '.quaternion', out[j][part]);
    if (pel) baked.set('pelvis.position', pelOut);
    const tracks = clip.tracks.filter(t => !baked.has(t.name));
    for (const [name, vals] of baked) tracks.push(name.endsWith('.position') ? new T.VectorKeyframeTrack(name, times.slice(), vals) : new T.QuaternionKeyframeTrack(name, times.slice(), vals));
    lib[key] = new T.AnimationClip(clip.name + '_Evade', clip.duration, tracks, clip.blendMode);
    lib[key + 'Motion'] = { ...M, x: M.x.map(x => x * k), z: M.z.map(z => z * k) };
    return true;
  }
  // Rotational root motion. Combat_Get_Up stands up turned RISE_TURN deg (yaw, measured on the hips: -79 deg) from
  // where the fall started; the in-place clip keeps that turn in the pelvis, so the blend back to the stance spun the
  // body ~80 deg in 0.25 s. The turn is taken out of the pelvis (and the root-motion curve) progressively and given to
  // the root instead (`turn` curve): the body moves exactly as authored, and ends square to its own root.
  function unturnClip(lib, key, deg, basis) {
    const clip = lib[key], dur = clip.duration, total = deg * Math.PI / 180;
    const f = t => sstep(clamp(t / dur, 0, 1));
    const m4 = new T.Matrix4().setFromMatrix3(basis), qB = new T.Quaternion(), sB = new T.Vector3(), pB = new T.Vector3();
    m4.decompose(pB, qB, sB);
    const inv = new T.Matrix3().copy(basis).invert(), v = new T.Vector3(), q = new T.Quaternion(), R = new T.Quaternion(), Y = new T.Vector3(0, 1, 0);
    const tracks = clip.tracks.map(t => {
      if (t.name !== 'pelvis.quaternion' && t.name !== 'pelvis.position') return t;
      const c = t.clone();
      for (let i = 0; i < c.times.length; i++) {
        R.setFromAxisAngle(Y, -total * f(c.times[i]));
        if (c.name === 'pelvis.quaternion') { const Rp = qB.clone().invert().multiply(R).multiply(qB); q.fromArray(c.values, i * 4).premultiply(Rp).toArray(c.values, i * 4); }
        else { v.fromArray(c.values, i * 3).applyMatrix3(basis); const y = v.y; v.y = 0; v.applyQuaternion(R); v.y = y; v.applyMatrix3(inv).toArray(c.values, i * 3); }
      }
      return c;
    });
    lib[key] = new T.AnimationClip(clip.name, dur, tracks, clip.blendMode);
    const M = lib[key + 'Motion'];
    if (M) for (let i = 0; i < M.t.length; i++) {
      const a = -total * f(M.t[i]), c = Math.cos(a), s = Math.sin(a), x = M.x[i], z = M.z[i];
      M.x[i] = x * c + z * s; M.z[i] = -x * s + z * c;
    }
    lib[key + 'Turn'] = { total, f };
  }
  // One strike window of a long mocap take: trimmed to [from, to], turned by `yaw` about the model's vertical through
  // the pelvis, the pelvis re-centred horizontally on its first key (the hero's root carries the position).
  function cutStrike(c, U, key, basis) {
    const [, t0, t1] = U.src;
    const R = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), U.yaw * Math.PI / 180);
    const m4 = new T.Matrix4().setFromMatrix3(basis), qB = new T.Quaternion(), sB = new T.Vector3(), pB = new T.Vector3();
    m4.decompose(pB, qB, sB);
    const Rp = qB.clone().invert().multiply(R).multiply(qB);           // the same turn, in the pelvis parent's frame
    const inv = new T.Matrix3().copy(basis).invert(), v = new T.Vector3(), q = new T.Quaternion();
    const tracks = [];
    for (const src of c.tracks) {
      const n = nodeOf(src.name);
      if (n === 'root' || n === 'Axe' || n === 'Axe_Back_Socket' || n === 'Axe_Back_Hook' || n === 'Axe_RightHand_Socket') continue;
      const t = src.clone().trim(t0 - 1e-4, t1 + 1e-4).shift(-t0);
      if (!t.times.length) continue;
      if (t.name === 'pelvis.quaternion') {
        for (let i = 0; i < t.times.length; i++) { q.fromArray(t.values, i * 4).premultiply(Rp); q.toArray(t.values, i * 4); }
      } else if (t.name === 'pelvis.position') {
        const o = new T.Vector3().fromArray(t.values, 0).applyMatrix3(basis); o.y = 0;
        for (let i = 0; i < t.times.length; i++) {
          v.fromArray(t.values, i * 3).applyMatrix3(basis).sub(o);
          const y = v.y; v.y = 0; v.applyQuaternion(R); v.y = y;
          v.applyMatrix3(inv); v.toArray(t.values, i * 3);
        }
      }
      tracks.push(t);
    }
    return new T.AnimationClip(key, t1 - t0, tracks, c.blendMode);
  }

  // Paired clips share the same pose. Subtract the in-place pelvis track
  // before measuring travel so residual breathing and weight shifts stay visual.
  function pelvisMotion(inPlace, withMotion, basis) {
    const track = clip => clip.tracks.find(t => t.name === 'pelvis.position');
    const base = track(inPlace), moving = track(withMotion);
    if (!basis || !base || !moving || Math.abs(inPlace.duration - withMotion.duration) > 1e-4) {
      throw new Error('SinHero: invalid root-motion pair ' + inPlace.name);
    }
    const stationary = base.createInterpolant();
    const t = moving.times, x = new Float32Array(t.length), z = new Float32Array(t.length);
    const delta = new T.Vector3();
    for (let i = 0; i < t.length; i++) {
      const p = stationary.evaluate(t[i]), offset = i * 3;
      delta.set(moving.values[offset] - p[0], moving.values[offset + 1] - p[1],
        moving.values[offset + 2] - p[2]).applyMatrix3(basis);
      x[i] = delta.x;
      z[i] = delta.z;
    }
    return { t, x, z, t0: t[0], t1: t[t.length - 1] };
  }

  // ================================================================== MotionAnalysis
  // Measures the clips on the real rig once at load: stance speed of the planted ball of the foot (walk / run),
  // left-foot contact phases (phase matching), and root motion of in-place clips from the support foot.
  // Bone transforms are saved and restored, so the main mixer binds to the untouched bind pose.
  function analyseMotion(model, lib, hs) {
    const saved = [];
    model.traverse(o => { if (o.isBone || o.name === 'Axe_RightHand_Socket') saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]); });
    const mx = new T.AnimationMixer(model);
    const pts = ['ball_l', 'ball_r', 'foot_l', 'foot_r'].map(n => model.getObjectByName(n));
    const inv = new T.Matrix4(), v = new T.Vector3();
    function sample(clip, t0, t1, hz) {
      const a = mx.clipAction(clip); a.setLoop(T.LoopRepeat, Infinity); a.play();
      const n = Math.max(2, Math.round((t1 - t0) * hz) + 1), rows = [];
      for (let i = 0; i < n; i++) {
        const t = Math.min(clip.duration - 1e-4, t0 + (t1 - t0) * i / (n - 1));
        mx.setTime(t); model.updateMatrixWorld(true); inv.copy(model.matrixWorld).invert();
        const r = [t]; for (const p of pts) { p.getWorldPosition(v).applyMatrix4(inv); r.push(v.x, v.y, v.z); } rows.push(r);
      }
      a.stop(); mx.uncacheAction(clip); return rows;
    }
    const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
    // idle stance: fore-aft position of each ankle (model space)
    const idleRows = sample(lib.idle, 0, 0, 1), idleFoot = [idleRows[0][9], idleRows[0][12]];
    function gait(clip, singleAuthoredCycle = false) {
      const hz = 240, rows = sample(clip, 0, clip.duration, hz), dt = clip.duration / (rows.length - 1);
      const footMin = [0, 1].map(k => Math.min(...rows.map(r => r[2 + k * 3]))), ankMin = [0, 1].map(k => Math.min(...rows.map(r => r[8 + k * 3])));
      const speeds = [], stance = [[], []];
      for (const k of [0, 1]) {
        const y = i => rows[i][2 + k * 3], z = i => rows[i][3 + k * 3];
        let mn = 1e9; for (let i = 0; i < rows.length; i++) mn = Math.min(mn, y(i));
        let open = -1;
        for (let i = 0; i < rows.length; i++) {
          const low = y(i) < mn + 0.012;
          if (low && i > 0 && i < rows.length - 1 && y(i - 1) < mn + 0.012 && y(i + 1) < mn + 0.012) speeds.push(-(z(i + 1) - z(i - 1)) / (2 * dt));
          if (low && open < 0) open = i; else if (!low && open >= 0) { stance[k].push([rows[open][0], rows[i - 1][0]]); open = -1; }
        }
        if (open >= 0) stance[k].push([rows[open][0], rows[rows.length - 1][0]]);
      }
      const L = stance[0].filter(s => s[1] - s[0] > 0.02), R = stance[1].filter(s => s[1] - s[0] > 0.02);
      const starts = L.map(s => s[0]), gaps = [];
      for (let i = 1; i < starts.length; i++) gaps.push(starts[i] - starts[i - 1]);
      const cycles = !singleAuthoredCycle && gaps.length ? Math.max(1, Math.round(clip.duration / median(gaps))) : 1, cycle = clip.duration / cycles;
      const ph0 = L.length ? L[0][0] : 0, mid = L.length ? (L[0][0] + L[0][1]) / 2 : 0;
      // stop-friendly phases: every foot that is on the ground lies within a natural stance distance of its idle
      // spot, so a stop that begins here can lock the feet where they are (no glide, no over-wide stance)
      // the body keeps moving during the walk->idle fade (speed x fade / 2), which brings a front foot back under it
      const bins = 48, good = new Uint8Array(bins), lim = 0.30 / hs, ahead = median(speeds) * XF.walkIdle * 0.5;
      for (let b = 0; b < bins; b++) {
        const t = ph0 + (b + 0.5) / bins * cycle, i = Math.min(rows.length - 1, Math.round(((t % clip.duration) + clip.duration) % clip.duration / dt));
        let ok = true;
        for (const k of [0, 1]) {
          const ballY = rows[i][2 + k * 3], ankY = rows[i][8 + k * 3], az = rows[i][9 + k * 3];
          const grounded = ballY < footMin[k] + 0.035 / hs || ankY < ankMin[k] + 0.035 / hs;
          const off = az - idleFoot[k];
          if (grounded && (off > lim + ahead || off < -lim + ahead)) ok = false;
        }
        good[b] = ok ? 1 : 0;
      }
      const stanceSpeed = median(speeds);
      // The minimum-height event above measures speed and touchdown; it is narrower than full support.
      // Continue through the grounded roll only while the ball sweeps backward at the measured root pace.
      // This rejects the near-floor swing on approach (its velocity is still forward in world space).
      const support = footMin.map((lo, side) => {
        const spans = [], y = 2 + side * 3, z = y + 1;
        let first = -1, last = -1;
        for (let i = 1; i < rows.length - 1; i++) {
          const rate = -(rows[i + 1][z] - rows[i - 1][z]) / (2 * dt);
          const close = rows[i][y] < lo + .052 / hs;
          if (close && Math.abs(rate - stanceSpeed) < stanceSpeed * .15) {
            if (first < 0) first = i;
            last = i;
          }
          if (first >= 0 && (!close || i - last > Math.ceil(.018 / dt) || i === rows.length - 2)) {
            if (rows[last][0] - rows[first][0] > .036) spans.push([rows[first][0], rows[last][0]]);
            first = last = -1;
          }
        }
        return spans;
      });
      return { speed: stanceSpeed * hs, units: stanceSpeed, cycle, cycles, ph0, start: ((mid - ph0) / cycle + 1) % 1,
        contactL: ph0, contactR: R.length ? R[0][0] : ph0 + cycle / 2, support, stopOk: good };
    }
    // root motion of an in-place clip: the support point (lowest of heels / balls, within 2 cm of its floor) stays put
    function rootCurve(clip, t0, t1) {
      const rows = sample(clip, t0, t1, 60), mins = [0, 1, 2, 3].map(k => Math.min(...rows.map(r => r[2 + k * 3])));
      const t = new Float32Array(rows.length), x = new Float32Array(rows.length), z = new Float32Array(rows.length);
      let cx = 0, cz = 0;
      for (let i = 0; i < rows.length; i++) {
        t[i] = rows[i][0];
        if (i > 0) {
          let k = 0, best = 1e9; for (let j = 0; j < 4; j++) { const h = rows[i][2 + j * 3] - mins[j]; if (h < best) { best = h; k = j; } }
          if (best < 0.02 && rows[i - 1][2 + k * 3] - mins[k] < 0.02) { cx -= rows[i][1 + k * 3] - rows[i - 1][1 + k * 3]; cz -= rows[i][3 + k * 3] - rows[i - 1][3 + k * 3]; }
        }
        x[i] = cx; z[i] = cz;
      }
      return { t, x, z, t0, t1 };
    }
    // Directional walk clip: stride vector (travel of the body per gait cycle, model x = left, z = forward, metres),
    // gait cycle and the phase origin (left-foot touchdown), from the planted balls of the feet (stance = within 12 mm of
    // the foot's lowest point; the body travels opposite to the planted foot's motion).
    function stride(clip, singleAuthoredCycle = false) {
      const hz = 240, rows = sample(clip, 0, clip.duration, hz), dt = clip.duration / (rows.length - 1);
      const vx = [], vz = [], stL = [];
      for (const k of [0, 1]) {
        const y = i => rows[i][2 + k * 3];
        let mn = 1e9; for (let i = 0; i < rows.length; i++) mn = Math.min(mn, y(i));
        let open = -1;
        for (let i = 0; i < rows.length; i++) {
          const low = y(i) < mn + 0.012;
          if (low && i > 0 && i < rows.length - 1 && y(i - 1) < mn + 0.012 && y(i + 1) < mn + 0.012) {
            vx.push(-(rows[i + 1][1 + k * 3] - rows[i - 1][1 + k * 3]) / (2 * dt));
            vz.push(-(rows[i + 1][3 + k * 3] - rows[i - 1][3 + k * 3]) / (2 * dt));
          }
          if (low && open < 0) open = i;
          else if (!low && open >= 0) { if (k === 0) stL.push([rows[open][0], rows[i - 1][0]]); open = -1; }
        }
        if (k === 0 && open >= 0) stL.push([rows[open][0], rows[rows.length - 1][0]]);
      }
      // left-foot stances: a stance running through the loop seam is one step; brief toe taps (shorter than 45 % of the
      // longest stance) are not steps
      if (stL.length > 1 && stL[0][0] < 1e-6 && stL[stL.length - 1][1] > clip.duration - 2 / hz) { const a = stL.pop(), b = stL.shift(); stL.push([a[0] - clip.duration, b[1]]); }
      const longest = Math.max(0, ...stL.map(w => w[1] - w[0]));
      const touch = stL.filter(w => w[1] - w[0] >= 0.45 * longest).map(w => ((w[0] % clip.duration) + clip.duration) % clip.duration).sort((a, b) => a - b);
      const gaps = []; for (let i = 1; i < touch.length; i++) gaps.push(touch[i] - touch[i - 1]);
      // The licensed takes are trimmed to one stride; intermittent toe grazes are not extra cycles.
      const cycles = !singleAuthoredCycle && gaps.length ? Math.max(1, Math.round(clip.duration / median(gaps))) : 1, cycle = clip.duration / cycles;
      const first = touch[0] ?? 0;
      const x = median(vx) * hs * cycle, z = median(vz) * hs * cycle, len = Math.hypot(x, z), ux = x / (len || 1), uz = z / (len || 1);
      // speed profile over the gait phase: the planted foot's travel along the stride (the in-place clips carry the body
      // faster mid-stance than at contact). The motor follows it, so the planted foot stays put through the whole step.
      // bins cover the whole loop (every stride of the clip), indexed from the first left touchdown
      const BINS = 48 * cycles, acc = new Float64Array(BINS), cnt = new Float64Array(BINS);
      const mins = [0, 1].map(k => Math.min(...rows.map(r => r[2 + k * 3])));
      for (let i = 1; i < rows.length - 1; i++) {
        const h0 = rows[i][2] - mins[0], h1 = rows[i][5] - mins[1], k = h0 <= h1 ? 0 : 1;   // the lower ball carries the weight
        if (Math.min(h0, h1) > 0.012) continue;
        const sv = -((rows[i + 1][1 + k * 3] - rows[i - 1][1 + k * 3]) * ux + (rows[i + 1][3 + k * 3] - rows[i - 1][3 + k * 3]) * uz) / (2 * dt);
        const b = Math.min(BINS - 1, Math.floor((((rows[i][0] - first) / clip.duration) % 1 + 1) % 1 * BINS));
        acc[b] += sv; cnt[b]++;
      }
      let prof = Array.from(acc, (a, b) => cnt[b] ? a / cnt[b] : NaN);
      for (let b = 0; b < BINS; b++) if (Number.isNaN(prof[b])) {           // flight / no contact: bridge the neighbours
        let l = 1, r = 1; while (l < BINS && Number.isNaN(prof[(b - l + BINS) % BINS])) l++; while (r < BINS && Number.isNaN(prof[(b + r) % BINS])) r++;
        const a = prof[(b - l + BINS) % BINS], c = prof[(b + r) % BINS];
        prof[b] = Number.isNaN(a) || Number.isNaN(c) ? 1 : a + (c - a) * l / (l + r);
      }
      prof = prof.map((_, b) => (prof[(b + BINS - 1) % BINS] + 2 * prof[b] + prof[(b + 1) % BINS]) / 4);
      const mean = prof.reduce((a, b) => a + b, 0) / BINS || 1;
      prof = Float32Array.from(prof, p => clamp(p / mean, 0.35, 1.8));
      return { x, z, len, angle: Math.atan2(x, z), cycle, cycles, t0: first, speed: len / cycle, prof };
    }
    const out = {
      walk: gait(lib.walk, !!lib.licensedGait.walk), run: gait(lib.run, !!lib.licensedGait.run),
      dir: lib.dirWalk ? Object.fromEntries(DIR_KEYS.map(k => { const authored = lib.licensedGait[k] || (k === 'wL' && lib.licensedGait.wR), g = stride(lib[k], !!authored), r = authored ? 1 : DIR_WALK[k]?.rate || 1; g.cycle /= r; g.speed *= r; return [k, g]; })) : null,
      root: { dodge: rootCurve(lib.dodge, DODGE.from, DODGE.to), dodgeM: rootCurve(lib.dodgeM, DODGE.from, DODGE.to),
              stagger: rootCurve(lib.stagger, 0, STAGGER.to), knock: rootCurve(lib.knock, 0, lib.knock.duration - 1e-3) }
    };
    out.priorGait = {
      walk: lib._priorGait.walk ? gait(lib._priorGait.walk).speed : out.walk.speed,
      run: lib._priorGait.run ? gait(lib._priorGait.run).speed : out.run.speed
    };
    delete lib._priorGait;
    mx.stopAllAction(); mx.uncacheRoot(model);
    for (const [o, p, q, sc] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(sc); }
    model.updateMatrixWorld(true);
    return out;
  }
  // cumulative root motion (model units) at clip time t, linear between 60 Hz samples
  function curveAt(c, t, out) {
    const n = c.t.length; if (t <= c.t[0]) { out.x = c.x[0]; out.z = c.z[0]; return out; }
    if (t >= c.t[n - 1]) { out.x = c.x[n - 1]; out.z = c.z[n - 1]; return out; }
    let i = Math.min(n - 2, Math.floor((t - c.t[0]) / (c.t[1] - c.t[0])));
    while (i > 0 && c.t[i] > t) i--; while (i < n - 2 && c.t[i + 1] < t) i++;
    const k = (t - c.t[i]) / ((c.t[i + 1] - c.t[i]) || 1);
    out.x = c.x[i] + (c.x[i + 1] - c.x[i]) * k; out.z = c.z[i] + (c.z[i + 1] - c.z[i]) * k; return out;
  }

  // ================================================================== AnimationEvents
  function AnimationEvents() {
    const subs = new Map();
    return {
      on(name, fn) { if (!subs.has(name)) subs.set(name, new Set()); subs.get(name).add(fn); return () => subs.get(name).delete(fn); },
      emit(name, a) { const s = subs.get(name); if (s) s.forEach(fn => { try { fn(a); } catch (e) { console.warn('[SinHero event]', name, e); } }); },
      count() { let n = 0; subs.forEach(s => { n += s.size; }); return n; }
    };
  }

  // ================================================================== AnimationController
  function AnimationController(model, lib, events) {
    const mixer = new T.AnimationMixer(model);
    const S = {}; const list = [];
    function bindState({ key, clip, loop }) {
      const parts = [[], [], [], []];
      for (const tr of clip.tracks) parts[partOf(tr.name)].push(tr);
      return parts.map((tracks, part) => {
        if (!tracks.length) return null;
        const subclip = new T.AnimationClip(clip.name + '#' + key + part, clip.duration, tracks);
        const action = mixer.clipAction(subclip);
        action.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1);
        action.clampWhenFinished = true;
        action.timeScale = 0;
        action.setEffectiveWeight(0);
        action.play();
        return action;
      });
    }
    function addState(key, clip, loop, opts) {
      const state = { key, clip, loop, dur: clip.duration, time: opts?.time || 0, b: 0, u: 0, a: 0, g: 0,
        acts: null, w: [0, 0, 0, 0], marks: opts?.marks || null, prev: 0 };
      if (!opts?.lazy) state.acts = bindState(state);
      S[key] = state; list.push(state);
    }
    addState('idle', lib.idle, true); addState('cidle', lib.cidle, true); if (lib.aidle) addState('aidle', lib.aidle, true);
    addState('walk', lib.walk, true); addState('run', lib.run, true);
    for (const k of DIR_KEYS) if (k !== 'walk' && lib[k]) addState(k, lib[k], true);
    for (const k of ['atkR', 'atkD', 'finH', 'finJ']) addState(k, lib[k], false);
    addState('dodge', lib.dodge, false); addState('dodgeM', lib.dodgeM, false);
    const extras = [...Object.keys(ENHANCED_DODGE), ...Object.keys(ENHANCED_REACTIONS),
      ...Object.keys(HIT_REACTIONS), ...Object.keys(JUMP_CLIPS), ...Object.keys(GUARD_CLIPS), ...Object.keys(AXE_ATTACK_CLIPS), ...Object.keys(RELAX_CLIPS), ...Object.keys(UNARMED), ...Object.keys(RAGE_CLIPS), ...Object.keys(AXE_THROW_CLIPS), ...Object.keys(AXE_SYNTH).filter(k => !(k in GUARD_CLIPS))];
    const loops = new Set(['jumpAir', 'guardLoop', 'relaxLoop', 'fistGuard', 'shieldLoop']);
    for (const key of extras) if (lib[key]) addState(key, lib[key], loops.has(key), { lazy: true });
    addState('guard', lib.dodge, false, { time: GUARD_T });
    addState('grip', lib.cidle, false, { time: 0 });
    addState('stagger', lib.stagger, false); addState('knock', lib.knock, false);
    addState('push', lib.push, false); addState('pushEnter', lib.pushEnter, false);
    addState('equip', lib.equip, false); addState('unequip', lib.unequip, false);

    // ---------------- per-frame evaluation
    // base b (sum 1) -> parts 0..3; upper layer u (total U) -> parts 1..3; grip g (total G) -> part 3; arm layer a (total A) -> parts 2,3.
    function evaluate(dt) {
      let B = 0, U = 0, A = 0, G = 0;
      for (const s of list) { B += s.b; U += s.u; A += s.a; G += s.g; }
      const ib = B > 1e-6 ? 1 / B : 0; U = clamp(U, 0, 1); A = clamp(A, 0, 1); G = clamp(G, 0, 1);
      for (const s of list) {
        const b = s.b * ib, w1 = b * (1 - U) + s.u;
        s.w[0] = b; s.w[1] = w1; s.w[2] = w1 * (1 - A) + s.a; s.w[3] = (w1 * (1 - G) + s.g) * (1 - A) + s.a;
        const on = s.w[0] + s.w[1] + s.w[2] + s.w[3] > 1e-4;
        if (!s.acts && on) s.acts = bindState(s);
        if (!s.acts) continue;
        const tt = s.loop ? ((s.time % s.dur) + s.dur) % s.dur : clamp(s.time, 0, s.dur);
        for (let p = 0; p < 4; p++) {
          const a = s.acts[p]; if (!a) continue;
          if (on) { a.enabled = true; a.time = tt; a.setEffectiveWeight(s.w[p]); }
          else if (a.enabled) { a.setEffectiveWeight(0); a.enabled = false; }
        }
        // markers
        if (s.marks && on) for (const m of s.marks) if (s.prev < m.t && s.time >= m.t) events.emit(m.name, { state: s.key, t: m.t });
        s.prev = s.time;
      }
      mixer.update(0);
    }
    function activeActions() { let n = 0; for (const s of list) for (const a of s.acts || []) if (a && a.enabled) n++; return n; }
    return { S, list, mixer, evaluate, activeActions, totalActions: () => mixer._actions.length };
  }

  // ================================================================== CharacterIK
  // an attack cross-fade (two stances interpolated joint by joint) can swing a sole through the floor: lift it back, nothing else
  const BLEND_FLOOR = 4;
  function CharacterIK(model, events) {
    const B = n => model.getObjectByName(n);
    const legs = ['l', 'r'].map(s => ({ thigh: B('thigh_' + s), calf: B('calf_' + s), foot: B('foot_' + s), ball: B('ball_' + s) }));
    const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), tgt = new T.Vector3(), dir = new T.Vector3(), bend = new T.Vector3(), nj = new T.Vector3();
    const qa = new T.Quaternion(), qb = new T.Quaternion(), qp = new T.Quaternion(), qf = new T.Quaternion(), ax = new T.Vector3();
    const ankle = [new T.Vector3(), new T.Vector3()], ball = [new T.Vector3(), new T.Vector3()], goal = [new T.Vector3(), new T.Vector3()];
    let pelvisOff = 0; const footOff = [0, 0], pen = [0, 0];
    // foot locking: a planted foot keeps its world position while the hero stops and stands
    const pins = [0, 1].map(() => ({ on: false, w: 0, x: 0, z: 0, ball: false, slow: false, loco: false }));
    const prevSole = [0, 1].map(() => ({ x: 0, z: 0, ok: false })), LOCK_TOL = +(globalThis.__lockTol || 0.028);
    const flat = { ball: 0.035, ankle: 0.14 }, flatW = { ball: 0.035, ankle: 0.14 };                 // standing heights (set from the idle pose at load)
    function setWorldQ(bone, q) { bone.parent.getWorldQuaternion(qp).invert(); bone.quaternion.copy(qp.multiply(q)); bone.updateMatrixWorld(true); }
    function aim(bone, from, to) { bone.getWorldQuaternion(qa); qb.setFromUnitVectors(from.normalize(), to.normalize()).multiply(qa); setWorldQ(bone, qb); }
    // two-bone leg IK: ankle to `target` (world), knee stays in the animated bend plane, foot keeps its animated world rotation
    function solveTo(leg, target) {
      leg.thigh.getWorldPosition(v1); leg.calf.getWorldPosition(v2); leg.foot.getWorldPosition(v3); leg.foot.getWorldQuaternion(qf);
      const L1 = v1.distanceTo(v2), L2 = v2.distanceTo(v3);
      dir.subVectors(target, v1); const d = clamp(dir.length(), Math.abs(L1 - L2) + 0.002, L1 + L2 - 0.004); dir.normalize();
      bend.subVectors(v2, v1); bend.addScaledVector(dir, -bend.dot(dir)); if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1); bend.normalize();
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), side = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      nj.copy(v1).addScaledVector(dir, along).addScaledVector(bend, side);
      aim(leg.thigh, ax.subVectors(v2, v1), v3.subVectors(nj, v1));
      leg.calf.getWorldPosition(v2); leg.foot.getWorldPosition(v3);
      tgt.copy(v1).addScaledVector(dir, d);
      aim(leg.calf, ax.subVectors(v3, v2), v1.subVectors(tgt, v2));
      setWorldQ(leg.foot, qf);
    }
    function planted(i, floor, tol) { return ball[i].y - floor < flat.ball + tol || ankle[i].y - floor < flat.ankle + tol; }
    /* mode: 'move' (locomotion / action drives the feet), 'stop-begin' (pin the feet that are on the floor now),
             'hold' (keep existing pins: stopping or standing). ground(x,z,y) -> floor height; uneven floors lift / drop. */
    function apply(root, ground, dt, enabled, mode, lift) {
      const base = root.position.y;
      for (let i = 0; i < 2; i++) { legs[i].foot.getWorldPosition(ankle[i]); legs[i].ball.getWorldPosition(ball[i]); }
      // 1) uneven floor: pelvis drop + per-foot lift (no-op on flat ground)
      let want0 = 0, want1 = 0, drop = 0;
      if (enabled && ground) {
        for (let i = 0; i < 2; i++) {
          const contact = clamp(1 - (ball[i].y - base - 0.06) / 0.18, 0, 1);
          const h = ground(ball[i].x, ball[i].z, base + 0.5);
          const dh = Number.isFinite(h) ? clamp(h - base, -0.32, 0.32) : 0;
          if (i === 0) want0 = dh * contact; else want1 = dh * contact;
        }
        drop = Math.min(0, want0, want1);
      }
      // directional walk: the lower foot carries the body; if both soles float (the mirrored strafe / blends sit a little
      // high) the whole body is set down until the lower one meets the floor
      if (enabled && lift >= 2 && lift !== BLEND_FLOOR && mode === 'move') {
        let lo = 1;
        for (let i = 0; i < 2; i++) lo = Math.min(lo, ball[i].y - base - flatW.ball, ankle[i].y - base - flatW.ankle);
        if (lo > 0.002) { const g = -Math.min(lo, 0.05); want0 += g; want1 += g; drop = Math.min(0, want0, want1); }
      }
      // 1b) floor contact: a blended locomotion pose (two leg chains interpolated joint by joint) can reach a few cm
      // further than either clip; a sole below its standing height is lifted back onto the floor this frame (directional walk only)
      for (let i = 0; i < 2; i++) pen[i] = (enabled && lift && mode === 'move') || lift === BLEND_FLOOR ? Math.max(0, flatW.ball - (ball[i].y - base) - 0.004, flatW.ankle - (ankle[i].y - base) - 0.004) : 0;
      const k = damp(14, dt);
      pelvisOff += (drop - pelvisOff) * k; footOff[0] += (want0 - pelvisOff - footOff[0]) * k; footOff[1] += (want1 - pelvisOff - footOff[1]) * k;
      // 2) foot locking
      for (let i = 0; i < 2; i++) {
        const P = pins[i];
        // the weight-bearing foot is pinned where it is when the stop begins (rolling sole: 3.5 cm tolerance);
        // the swing foot is pinned where it touches down (2 cm) instead of gliding on into the idle stance
        // a walk-locked stance foot at the stop is handed over to the stop lock where it stands (no release, no pop)
        if (mode !== 'move' && P.loco) P.loco = false;
        const pinNow = enabled && !P.on && P.w <= 0 && ((mode === 'stop-begin' && planted(i, base, 0.035)) || (mode === 'hold' && planted(i, base, 0.02)));
        if (pinNow) {
          // lock the point that carries the weight: the ball when the heel is up (toe-off), else the heel
          P.ball = ankle[i].y - base > flat.ankle + 0.02 && ball[i].y - base < flat.ball + 0.035;
          const c = P.ball ? ball[i] : ankle[i]; P.on = true; P.x = c.x; P.z = c.z; P.w = 1; P.loco = false;
        }
        // directional walk: the stance foot is locked where it touched down (heel, then the ball through the roll) and
        // released as it lifts, so blended strides never skate; the lock only absorbs the residual (the root already moves
        // at the measured stride speed)
        const walkLock = enabled && lift && lift !== BLEND_FLOOR && mode === 'move';
        if (walkLock) {
          const heelDown = ankle[i].y - base < flatW.ankle + LOCK_TOL, ballDown = ball[i].y - base < flatW.ball + LOCK_TOL;
          // (lift 3 = a direction change in progress: the cross-fading strides drag a grounded sole at up to ~3 m/s, it is
          // pinned anyway; the leg-stretch release below still lets it go before the stance gets unnatural)
          const pv = prevSole[i], slow = pv.ok && dt > 0 && Math.hypot(ball[i].x - pv.x, ball[i].z - pv.z) / dt < (lift === 3 ? 3.5 : 0.6);
          // a standing pin when the walk sets off: the grounded foot stays where it stands as a walk lock (released as it
          // lifts) instead of fading out while the root already moves (the sole slid ~3 m/s for 0.15 s on every start)
          if (P.on && !P.loco && (heelDown || ballDown)) { P.loco = true; P.start = true; }
          if (!P.on && P.w <= 0 && slow && (heelDown || ballDown)) {
            P.ball = !heelDown; const c = P.ball ? ball[i] : ankle[i]; P.on = true; P.loco = true; P.start = false; P.x = c.x; P.z = c.z; P.w = 1;
          } else if (P.on && P.loco) {
            if (!P.ball && !heelDown && ballDown) { P.x = ball[i].x + (P.x - ankle[i].x); P.z = ball[i].z + (P.z - ankle[i].z); P.ball = true; }  // heel -> ball roll
            else if (!(P.ball ? ballDown : heelDown || ballDown)) P.on = false;                                                     // lift-off
          }
        }
        prevSole[i].x = ball[i].x; prevSole[i].z = ball[i].z; prevSole[i].ok = true;
        if (!enabled || (mode === 'move' && !(walkLock && P.loco))) P.on = false;
        const away = P.w > 0 ? Math.hypot(P.x - (P.ball ? ball[i] : ankle[i]).x, P.z - (P.ball ? ball[i] : ankle[i]).z) : 0;
        if (away > 1.0) { P.on = false; P.w = 0; }                       // teleport (palace entry, test placement): drop at once
        else if (P.on && away > 0.45) { P.on = false; P.slow = true; }   // never stretch a leg past a natural stance
        else if (P.on && P.loco && away > (P.start || lift === RISE_LIFT ? 0.3 : lift === 3 ? 0.24 : 0.12)) P.on = false;   // walk lock: a residual this large is a turn, let go
        P.w = P.on ? 1 : Math.max(0, P.w - dt / (P.slow ? 0.25 : P.loco ? 0.08 : 0.15));
        if (P.w <= 0) P.slow = false;
      }
      const lifting = Math.abs(pelvisOff) > 1e-4 || Math.abs(footOff[0]) > 2e-3 || Math.abs(footOff[1]) > 2e-3 || pen[0] > 1e-3 || pen[1] > 1e-3;
      if (!lifting && pins[0].w <= 0 && pins[1].w <= 0) return;
      if (Math.abs(pelvisOff) > 1e-4) { model.position.y += pelvisOff; model.updateMatrixWorld(true); }
      for (let i = 0; i < 2; i++) {
        const P = pins[i];
        // a locked walk foot is set down onto the floor (blends / the mirrored strafe can carry the stance sole a few cm up)
        let plant = 0;
        if (P.loco && P.w > 0) { const hov = P.ball ? ball[i].y - base - flatW.ball : ankle[i].y - base - flatW.ankle; if (hov > 0 && hov < 0.05) plant = -hov * P.w; }
        legs[i].foot.getWorldPosition(goal[i]); goal[i].y += footOff[i] + pen[i] + plant;
        if (P.w > 0) {
          // horizontal lock of the contact point; height and foot roll stay animated (the foot settles flat with the idle pose)
          let ox = 0, oz = 0;
          if (P.ball) { legs[i].ball.getWorldPosition(v2); ox = goal[i].x - v2.x; oz = goal[i].z - v2.z; }
          goal[i].x += (P.x + ox - goal[i].x) * P.w; goal[i].z += (P.z + oz - goal[i].z) * P.w;
        }
        legs[i].foot.getWorldPosition(v3);
        if (goal[i].distanceToSquared(v3) > 4e-6) solveTo(legs[i], goal[i]);
      }
    }
    const runPins = [0, 1].map(() => ({ window: null, x: 0, z: 0, w: 0, valid: false }));
    // Only the measured supporting ball is stabilized. Sprint still has its own real flight and foot roll;
    // there is no pelvis drop, vertical floor snap, or new contact inferred from a grazing swing heel.
    function sprintSupport(root, ground, windows, clock) {
      for (let i = 0; i < 2; i++) {
        const pin = runPins[i];
        const span = windows?.[i].find(([a, b]) => clock >= a && clock < b - .007);
        pin.w = 0;
        if (!span) { pin.window = null; pin.valid = false; continue; }
        const leg = legs[i], foot = leg.ball.getWorldPosition(ball[i]);
        const base = root.position.y, h = ground(foot.x, foot.z, base + .5);
        const nearGround = Number.isFinite(h) && Math.abs(h - base) < .055
          && Math.abs(foot.y - h - flatW.ball) < .060;
        if (span !== pin.window) {
          pin.window = span; pin.valid = nearGround && clock - span[0] < .034;
          pin.x = foot.x; pin.z = foot.z;
        }
        if (!nearGround) pin.valid = false;
        if (!pin.valid) continue;
        const w = sstep((clock - span[0]) / .018) * sstep((span[1] - clock - .007) / .022);
        let dx = pin.x - foot.x, dz = pin.z - foot.z, d = Math.hypot(dx, dz);
        if (d > .11) { pin.valid = false; continue; }
        const mix = w * Math.min(1, .055 / Math.max(d, 1e-6));
        leg.foot.getWorldPosition(goal[i]);
        goal[i].x += dx * mix; goal[i].z += dz * mix;
        // Reject an unreachable lock instead of letting the solver alter the boot's vertical path.
        leg.thigh.getWorldPosition(v1); leg.calf.getWorldPosition(v2); leg.foot.getWorldPosition(v3);
        if (goal[i].distanceTo(v1) > v1.distanceTo(v2) + v2.distanceTo(v3) - .004) continue;
        if (d * mix > .002) { solveTo(leg, goal[i]); pin.w = mix; }
      }
    }
    function setFlat(f) {
      flat.ball = f.ball; flat.ankle = f.ankle;
      // walk lock / floor contact: the lower of the two idle feet is the floor (the idle stance is not symmetric)
      flatW.ball = Math.min(f.ball, f.ballR ?? f.ball); flatW.ankle = Math.min(f.ankle, f.ankleR ?? f.ankle);
    }
    return { apply, setFlat, sprintSupport, state: () => ({ pelvisOff, footOff: footOff.slice(), pins: pins.map(p => +p.w.toFixed(2)), sprintPins: runPins.map(p => +p.w.toFixed(2)) }) };
  }

  // ================================================================== InputController
  function InputController(opts) {
    const st = { x: 0, y: 0, mag: 0, keys: {}, held: {}, presses: [], camActive: false };
    const el = opts.el;
    let sId = null, sOx = 0, sOy = 0, sMax = 1, cId = null, cLx = 0, cLy = 0;
    let zoomId = null, zoomX = 0, zoomY = 0;
    const knob = el.knob, stick = el.stick, surf = el.touch;
    function knobAt(dx, dy) { knob.style.transform = 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px))'; }
    function setStick(e) {
      let dx = e.clientX - sOx, dy = e.clientY - sOy; const l = Math.hypot(dx, dy);
      if (l > sMax) { dx *= sMax / l; dy *= sMax / l; }
      st.x = dx / sMax; st.y = -dy / sMax; st.mag = Math.min(1, l / sMax); knobAt(dx, dy);
      st.edgeRun = st.mag >= STICK.run || (st.edgeRun && st.mag >= STICK.walkBack);
      stick.dataset.zone = st.mag < STICK.dead ? '0' : st.edgeRun ? '2' : '1';
    }
    function releaseStick() { sId = null; st.x = st.y = st.mag = 0; st.edgeRun = false; knobAt(0, 0); stick.dataset.zone = '0'; stick.classList.remove('active'); }
    function playing() { return opts.enabled ? opts.enabled() : true; }
    surf.addEventListener('pointerdown', e => {
      if (!playing()) return; e.preventDefault();
      const r = stick.getBoundingClientRect(), pad = r.width * 0.45;
      if (sId === null && e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad) {
        try { surf.setPointerCapture(e.pointerId); } catch (_) {}
        sId = e.pointerId; sMax = Math.max(24, r.width * 0.5 - 6); sOx = r.left + r.width / 2; sOy = r.top + r.height / 2; stick.classList.add('active'); setStick(e);
      } else if (opts.freeCamera?.() || e.clientX >= innerWidth * 0.48) {
        if (cId === null) {
          try { surf.setPointerCapture(e.pointerId); } catch (_) {}
          cId = e.pointerId; cLx = e.clientX; cLy = e.clientY; st.camActive = true;
        } else if (zoomId === null && e.pointerType === 'touch' && opts.freeCamera?.() && opts.onZoom) {
          try { surf.setPointerCapture(e.pointerId); } catch (_) {}
          zoomId = e.pointerId; zoomX = e.clientX; zoomY = e.clientY;
        }
      }
    });
    surf.addEventListener('pointermove', e => {
      if (e.pointerId === sId) setStick(e);
      else if (zoomId !== null && (e.pointerId === cId || e.pointerId === zoomId)) {
        const before = Math.hypot(zoomX - cLx, zoomY - cLy);
        if (e.pointerId === cId) { cLx = e.clientX; cLy = e.clientY; }
        else { zoomX = e.clientX; zoomY = e.clientY; }
        const after = Math.hypot(zoomX - cLx, zoomY - cLy);
        if (before > 8 && after > 8) opts.onZoom(after / before);
      } else if (e.pointerId === cId) {
        opts.onCamera?.(e.clientX - cLx, e.clientY - cLy);
        cLx = e.clientX; cLy = e.clientY;
      }
    });
    const end = e => {
      if (e.pointerId === sId) releaseStick();
      if (e.pointerId === zoomId) zoomId = null;
      if (e.pointerId !== cId) return;
      cId = zoomId; cLx = zoomX; cLy = zoomY; zoomId = null;
      st.camActive = cId !== null;
    };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => surf.addEventListener(n, end));
    // action buttons: each tracks its own pointer (multi-touch safe), released on up / cancel / lost capture
    const buttons = el.buttons || {};
    for (const name in buttons) {
      const b = buttons[name]; if (!b) continue; let pid = null;
      b.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation(); if (!playing() || pid !== null || b.classList.contains('disabled')) return;
        pid = e.pointerId; try { b.setPointerCapture(pid); } catch (_) {}
        st.held[name] = true;
        if (name !== 'run') st.presses.push({ name, t: performance.now() / 1000 });
        b.classList.add('pressed');
      });
      const up = e => { if (pid === null || e.pointerId !== pid) return; pid = null; st.held[name] = false; b.classList.remove('pressed'); };
      ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => b.addEventListener(n, up));
      b.addEventListener('contextmenu', e => e.preventDefault());
    }
    const KEYMAP = { KeyJ: 'light', KeyK: 'heavy', Space: 'dodge', KeyC: 'jump', KeyR: 'axe', KeyU: 'block', KeyF: 'interact', KeyG: 'rage', KeyT: 'throw', KeyV: 'recall' };
    addEventListener('keydown', e => {
      st.keys[e.code] = true; const a = KEYMAP[e.code];
      if (a && !e.repeat && playing()) { st.held[a] = true; st.presses.push({ name: a, t: performance.now() / 1000 }); if (e.code === 'Space') e.preventDefault(); }
    });
    addEventListener('keyup', e => { st.keys[e.code] = false; const a = KEYMAP[e.code]; if (a) st.held[a] = false; });
    function release() {
      if (sId !== null) { try { surf.releasePointerCapture(sId); } catch (_) {} releaseStick(); }
      if (cId !== null) { try { surf.releasePointerCapture(cId); } catch (_) {} }
      if (zoomId !== null) { try { surf.releasePointerCapture(zoomId); } catch (_) {} }
      cId = zoomId = null; st.camActive = false;
      for (const k in st.keys) st.keys[k] = false; for (const k in st.held) st.held[k] = false; st.presses.length = 0;
      for (const n in buttons) if (buttons[n]) buttons[n].classList.remove('pressed');
    }
    addEventListener('blur', release);
    // stick + keyboard -> local (forward, strafe, deflection)
    const out = { fw: 0, st: 0, mag: 0, run: false };
    function read() {
      let fw = st.y, s = st.x, mag = st.mag; const k = st.keys;
      let kf = 0, ks = 0;
      if (k.KeyW || k.ArrowUp) kf += 1; if (k.KeyS || k.ArrowDown) kf -= 1; if (k.KeyD || k.ArrowRight) ks += 1; if (k.KeyA || k.ArrowLeft) ks -= 1;
      if (kf || ks) {
        const l = Math.hypot(kf, ks);
        fw = kf / l; s = ks / l; mag = 1;
      }
      out.fw = fw; out.st = s; out.mag = mag;
      out.run = !!(st.edgeRun || st.held.run || k.ShiftLeft || k.ShiftRight);
      return out;
    }
    // presses are stamped with the simulation clock the first time the controller sees them, so a frame hitch
    // never eats an input; anything older than maxAge (the buffer) is dropped
    function take(now, maxAge) {
      for (const p of st.presses) if (p.sim == null) p.sim = now;
      while (st.presses.length && now - st.presses[0].sim > maxAge) st.presses.shift();
      return st.presses.length ? st.presses[0] : null;
    }
    return { st, read, release, take, consume() { st.presses.shift(); }, cameraActive: () => cId !== null, stickActive: () => sId !== null };
  }


  // ================================================================== HUD (Babylonian bronze controls, built once)
  const ICON = {
    light: '<svg viewBox="0 0 64 64"><path class="f" d="M45 9c5 3 8 9 7 15l-9-4-4 3-3-4 3-3z"/><path d="M39 19 14 52"/><path d="M8 34c6-14 20-24 36-26" class="arc"/><path d="M6 44c5-6 11-10 18-12" class="arc"/></svg>',
    heavy: '<svg viewBox="0 0 64 64"><path class="f" d="M24 8c-6 1-10 7-9 13l9-2 3 4 4-3-2-4z"/><path d="M27 18l14 27"/><path d="M32 53h22M37 46l-5-6M46 44l2-8M52 50l7-4M27 49l-7-3"/><path d="M44 8a7 7 0 1 0 6 11 6 6 0 1 1-6-11z" class="f"/></svg>',
    dodge: '<svg viewBox="0 0 64 64"><circle cx="39" cy="12" r="5" class="f"/><path d="M36 20 28 34l9 6-3 14M28 34l-10 4-4 9M33 22l11 3 6 8M38 40l9 3"/><path d="M4 24h14M2 32h12M6 40h10" class="arc"/></svg>',
    axe: '<svg viewBox="0 0 64 64"><path d="M20 56 44 12"/><path class="f" d="M38 9c9-2 18 3 20 12-6-1-11 2-14 7l-8-4c3-4 3-10 2-15z"/><path class="f" d="M44 30c-1 8-8 13-16 13 3-4 4-10 2-15z"/><path d="M14 18a8 8 0 1 0 9 12 7 7 0 1 1-9-12z" class="f"/></svg>',
    block: '<svg viewBox="0 0 64 64"><path class="f2" d="M32 6 52 14v16c0 13-9 23-20 28C21 53 12 43 12 30V14z"/><path d="M32 6v52M12 24h40"/></svg>',
    interact: '<svg viewBox="0 0 64 64"><path class="f2" d="M24 54c-6-5-12-14-12-22 0-3 4-4 6-1l5 7V13c0-3 5-3 5 0v16-20c0-3 5-3 5 0v20-17c0-3 5-3 5 0v18-13c0-3 5-3 5 0v22c0 9-3 15-7 19z"/></svg>',
    run: '<svg viewBox="0 0 64 64"><circle cx="42" cy="12" r="5"/><path d="m12 29 15-5 10 5 10 3 8-7M36 28l-8 13 11 7-5 11M28 41l-11 8H6"/></svg>',
    jump: '<svg viewBox="0 0 64 64"><path d="M32 47V12m-13 13 13-13 13 13M16 53h32"/></svg>',
    lock: '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="14"/><path d="M32 6v12M32 46v12M6 32h12M46 32h12"/></svg>',
    throw: '<svg viewBox="0 0 64 64"><path d="M12 52 30 30"/><path class="f" d="M27 22c6-5 14-5 19 0-5 1-8 5-9 9l-6-2c1-3-1-5-4-7z"/><path d="M38 40c6 2 12 1 17-3M44 48c5 1 9 0 13-3" class="arc"/></svg>',
    recall: '<svg viewBox="0 0 64 64"><path class="f2" d="M14 38c0-6 4-9 8-9h10l-2-9c0-3 4-4 5-1l4 12 8-6c3-2 6 1 4 4l-9 11c-3 4-7 6-12 6H22c-5 0-8-3-8-8z"/><path d="M48 14c-6-4-14-4-19 1M52 22c-3-3-7-4-11-3" class="arc"/></svg>',
    rage: '<svg viewBox="0 0 64 64"><path class="f" d="M32 6c4 9 13 12 13 25 0 5-2 9-5 12 1-6-2-10-6-12 1 6-3 9-6 12-2-3-2-7 0-11-6 3-9 8-8 14-4-3-6-8-6-13 0-12 12-16 18-27z"/><path d="M14 50c6 5 30 5 36 0M20 57h24"/></svg>'
  };
  const LABEL = { light: 'هجوم خفيف', heavy: 'هجوم ثقيل', dodge: 'مراوغة', jump: 'قفز', run: 'ركض', axe: 'الفأس', block: 'صد', interact: 'تفاعل', lock: 'تثبيت', rage: 'الغضب', throw: 'رمي', recall: 'استدعاء' };
  function buildHUD(doc) {
    doc = doc || document;
    let stick = doc.getElementById('stick');
    if (!stick) { stick = doc.createElement('div'); stick.id = 'stick'; doc.body.appendChild(stick); }
    stick.className = 'sin-stick'; stick.innerHTML = '<i class="ring-walk"></i><div id="knob"><svg viewBox="0 0 64 64"><path d="M40 10a23 23 0 1 0 14 34A19 19 0 1 1 40 10z"/></svg></div>';
    stick.dataset.zone = '0';
    let pad = doc.getElementById('combat-pad');
    if (!pad) { pad = doc.createElement('div'); pad.id = 'combat-pad'; doc.body.appendChild(pad); }
    pad.innerHTML = '';
    const buttons = {};
    for (const k of ['light', 'heavy', 'dodge', 'jump', 'run', 'axe', 'block', 'interact', 'lock', 'throw', 'rage']) {
      const b = doc.createElement('button'); b.type = 'button'; b.className = 'sin-btn b-' + k; b.id = 'b-' + k;
      b.setAttribute('aria-label', LABEL[k]); b.innerHTML = ICON[k] + '<span>' + LABEL[k] + '</span>';
      pad.appendChild(b); buttons[k] = b;
    }
    buttons.rage.insertAdjacentHTML('afterbegin', '<i class="rage-ring"></i>');   // the meter: a ring that fills around the button
    buttons.lock.classList.add('hidden'); buttons.interact.classList.add('hidden');
    buttons.run.classList.add('hidden');   // the run is the stick rim now; the slot is kept for keyboard-less fallbacks
    // Sin's life bar, always on screen while playing (round 3); the fight HUD shows its own copy, so this one steps aside then
    let life = doc.getElementById('sin-life');
    if (!life) {
      life = doc.createElement('div'); life.id = 'sin-life'; life.setAttribute('role', 'meter'); life.setAttribute('aria-label', 'صحة سين');
      life.innerHTML = '<span aria-hidden="true">☾</span><div><i></i><b></b></div>'; doc.body.appendChild(life);
      const css = doc.createElement('style');
      css.textContent = '#sin-life{position:fixed;z-index:30;top:calc(env(safe-area-inset-top,0px) + 3.25rem);left:max(1rem,env(safe-area-inset-left,0px));width:clamp(6.2rem,23vw,15rem);display:none;align-items:center;gap:.45rem;direction:ltr;pointer-events:none}' +
        'body.playing #sin-life{display:flex}body.hero-cinematic #sin-life,body.covenant-cutscene #sin-life,body:has(.covenant[data-view="active"]) #sin-life{display:none}' +
        '#sin-life>span{color:#d9b77c;font-size:1.6rem;line-height:1;text-shadow:0 1px 4px #000}#sin-life>div{position:relative;flex:1;height:.56rem;background:#211a17;border:1px solid #c79c5f;box-shadow:0 0 0 2px #201a15,0 2px 8px #000c}' +
        '#sin-life i,#sin-life b{position:absolute;inset:0;transform-origin:left center;transition:transform .14s ease-out;background:#cc9862}#sin-life b{background:linear-gradient(#4a9f8c,#155046)}#sin-life.critical b{background:linear-gradient(#c0503c,#5e2219)}';
      doc.head.appendChild(css);
    }
    return { stick, knob: stick.querySelector('#knob'), pad, buttons, life, lifeFill: life.querySelector('b'), lifeLag: life.querySelector('i'), lifeV: 1, lifeLagV: 1 };
  }
  // reflect controller state on the HUD (cheap: only class toggles when something changed)
  function hudSync(hud, hero, canAct) {
    const B = hud.buttons, ws = hero.weapon.state(), inHand = hero.weapon.seat() === 'hand';
    const set = (el, cls, on) => { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); };
    set(hud.pad, 'off', !canAct);
    set(B.axe, 'on', inHand); set(B.axe, 'busy', ws === 'Equipping' || ws === 'Unequipping');
    set(B.block, 'disabled', !canAct); set(B.light, 'disabled', !canAct); set(B.heavy, 'disabled', !canAct); set(B.dodge, 'disabled', !canAct); set(B.axe, 'disabled', !canAct);
    set(B.run, 'disabled', !canAct);
    if (B.throw && hero.axe) {   // one button: throw while the axe is in hand, recall while it is out
      const out = /^(flying|embedded|recalling|returning)$/.test(hero.axe.state());
      if (B.throw.dataset.mode !== (out ? 'recall' : 'throw')) {
        B.throw.dataset.mode = out ? 'recall' : 'throw'; B.throw.innerHTML = ICON[out ? 'recall' : 'throw'] + '<span>' + LABEL[out ? 'recall' : 'throw'] + '</span>';
        B.throw.setAttribute('aria-label', LABEL[out ? 'recall' : 'throw']);
      }
      set(B.throw, 'on', out); set(B.throw, 'disabled', !canAct);
    }
    set(B.run, 'on', hero.running());
    set(B.jump, 'disabled', !canAct);
    set(B.interact, 'hidden', !(canAct && hero.interact.available()));
    set(B.lock, 'hidden', !(canAct && hero.combat.targets() > 0 && inHand));
    set(B.block, 'on', hero.combat.blocking());
    const R = hero.combat.rage();
    const pct = Math.round(R.meter * 100);
    if (B.rage.dataset.pct !== String(pct)) { B.rage.dataset.pct = String(pct); B.rage.style.setProperty('--rage', R.meter.toFixed(3)); }
    set(B.rage, 'ready', R.ready && canAct); set(B.rage, 'on', R.active || R.activating);
    set(B.rage, 'disabled', !(R.ready && canAct) && !R.active);
    const V = hero.vitals;
    if (V && hud.life) {
      const f = Math.max(0, Math.min(1, V.state.health / (V.maximum || 100)));
      if (f !== hud.lifeV) { hud.lifeV = f; hud.lifeFill.style.transform = 'scaleX(' + f.toFixed(3) + ')'; hud.life.setAttribute('aria-valuenow', String(Math.ceil(f * 100))); set(hud.life, 'critical', f <= .25); }
      const lag = f > hud.lifeLagV ? f : hud.lifeLagV + (f - hud.lifeLagV) * .06;
      if (Math.abs(lag - hud.lifeLagV) > 1e-3 || lag === f && hud.lifeLagV !== f) { hud.lifeLagV = Math.abs(lag - f) < 2e-3 ? f : lag; hud.lifeLag.style.transform = 'scaleX(' + hud.lifeLagV.toFixed(3) + ')'; }
    }
    const body = hud.pad.ownerDocument.body; if (body && body.classList.contains('sin-rage') !== (R.active || R.activating)) body.classList.toggle('sin-rage', R.active || R.activating);
  }

  // ================================================================== create
  function create({ gltf, input, scale }) {
    const events = AnimationEvents();
    const model = gltf.scene, root = new T.Group(); root.name = 'SinHeroRoot';
    const hs = scale || HERO_SCALE; model.scale.setScalar(hs); root.add(model);
    // The hero is a session-persistent root. The weapon is attached to moving
    // bones, so its bounds are not reliable for camera frustum tests.
    root.userData.keepDuringPalace = true;
    root.userData.sinHeroRoot = true;                      // outdoor culling and teardown skip everything under this root
    model.userData.keepDuringPalace = true;
    model.traverse(o => { if (o.isSkinnedMesh) o.frustumCulled = false; });
    const meta = (gltf.scenes && gltf.scenes[0] && gltf.scenes[0].userData) || model.userData || {};
    const holster = meta.axeHolster || null;
    const lib = buildLibrary(gltf);
    const motion = analyseMotion(model, lib, hs);          // before the mixer binds: measured on the bind pose
    const anim = AnimationController(model, lib, events);
    const S = anim.S;
    const ik = CharacterIK(model, events);

    // ---------------- weapon: sockets and data-driven attach transforms (no world-space jump on re-parent)
    const rig = resolveRig(model);
    const axe = rig.axe, backSock = rig.backSocket, handSock = rig.handSocket;
    if (!rig.valid || !axe || !backSock || !handSock) throw new Error('SinHero: runtime rig mapping is incomplete');
    axe.userData.keepDuringPalace = true;
    axe.userData.sinPersistentWeapon = true;
    axe.traverse(o => {
      if (!o.userData) o.userData = {};
      o.userData.keepDuringPalace = true;
      o.userData.sinPersistentWeapon = true;
      if (o.isMesh) {
        // Do not disable culling for the whole hero: only the bone-attached
        // weapon needs this exception because its animated bounds can lag.
        o.frustumCulled = false;
        if (o.geometry) {
          if (o.geometry.computeBoundingBox) o.geometry.computeBoundingBox();
          if (o.geometry.computeBoundingSphere) o.geometry.computeBoundingSphere();
          o.geometry.userData.sinPersistentWeapon = true;
        }
        const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        mats.forEach(m => {
          if (!m) return;
          m.userData = m.userData || {};
          m.userData.sinPersistentWeapon = true;
          ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'bumpMap'].forEach(k => {
            if (m[k]) { m[k].userData = m[k].userData || {}; m[k].userData.sinPersistentWeapon = true; }
          });
        });
      }
    });
    const ATT = holster && holster.attach ? holster.attach : {
      back: { translation: [0.0026894831, -0.2646781504, -0.0490150489], rotation: [0.0772297904, 0.8029142022, 0.1443045437, 0.5731846690] },
      hand: { translation: [0.0159736704, 0.0025291829, 0.0006476183], rotation: [0.1958154589, 0.7226944566, -0.0331940479, 0.6620175243] }
    };
    const D2 = lib.equip && lib.equip.name === 'axe_draw';   // axe-2 draw / sheathe clips loaded
    let aidleW = 0;   // axe-2: weight of the natural armed idle over the combat idle
    const SW = D2 ? { equip: DRAW2.grab, unequip: (DRAW2.dur - DRAW2.grab) * DRAW2.sheathe / DRAW2.dur } : { equip: (holster && holster.clips && holster.clips.Axe_Equip.switch.time) || 0.0668, unequip: (holster && holster.clips && holster.clips.Axe_Unequip.switch.time) || 0.2168 };
    // Off hand on the haft. The guard loop holds the axe in both hands; Axe_Perfect_Parry and Axe_Block_Impact throw
    // the left hand ~0.9 m off the handle for 0.15 s. While those two play, a two-bone arm IK keeps the left hand at the
    // grip the guard loop itself uses (sampled from the animated guard, relative to the axe), with the elbow in its
    // animated bend plane.
    const arm = { up: model.getObjectByName('upperarm_l'), low: model.getObjectByName('lowerarm_l'), hand: model.getObjectByName('hand_l') };
    const grip = { ok: false, pos: new T.Vector3(), q: new T.Quaternion(), w: 0 };
    const gA = new T.Vector3(), gB = new T.Vector3(), gC = new T.Vector3(), gT = new T.Vector3(), gD = new T.Vector3(), gN = new T.Vector3(), gX = new T.Vector3();
    const gQ = new T.Quaternion(), gQ2 = new T.Quaternion(), gQ3 = new T.Quaternion(), gM = new T.Matrix4();
    const rArm = { up: model.getObjectByName('upperarm_r'), low: model.getObjectByName('lowerarm_r'), hand: model.getObjectByName('hand_r') };
    const tA = new T.Vector3(), tB = new T.Vector3(), tC = new T.Vector3(), tD = new T.Vector3(), tN = new T.Vector3(), tX = new T.Vector3();
    function twoBoneTo(A, target) {
      A.up.getWorldPosition(tA); A.low.getWorldPosition(tB); A.hand.getWorldPosition(tC);
      const L1 = tA.distanceTo(tB), L2 = tB.distanceTo(tC);
      tD.subVectors(target, tA); const d = clamp(tD.length(), Math.abs(L1 - L2) + 0.002, L1 + L2 - 0.004); tD.normalize();
      tN.subVectors(tB, tA); tN.addScaledVector(tD, -tN.dot(tD)); if (tN.lengthSq() < 1e-8) tN.set(0, -1, 0); tN.normalize();
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), side = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      tX.copy(tA).addScaledVector(tD, along).addScaledVector(tN, side);
      gAim(A.up, tN.subVectors(tB, tA), tX.sub(tA));
      A.low.getWorldPosition(tB); A.hand.getWorldPosition(tC); tX.copy(tA).addScaledVector(tD, d);
      gAim(A.low, tN.subVectors(tC, tB), tX.sub(tB));
    }
    function gAim(bone, from, to) { bone.getWorldQuaternion(gQ); gQ2.setFromUnitVectors(from.normalize(), to.normalize()).multiply(gQ); bone.parent.getWorldQuaternion(gQ3).invert(); bone.quaternion.copy(gQ3.multiply(gQ2)); bone.updateMatrixWorld(true); }
    function offHandGrip(dt) {
      if (!arm.up || !arm.low || !arm.hand || weapon.seat !== 'hand') { grip.w = 0; return; }
      const steady = S.guardLoop && S.guardLoop.w[2] + (S.guardEnter?.w[2] || 0) > 0.9 && S.guardLoop.w[2] > 0.25;   // arm part
      const throwOff = (S.guardParry?.w[2] || 0) + (S.guardHit?.w[2] || 0);
      axe.updateMatrixWorld(true);
      if (steady && throwOff < 0.02) {
        // learn the guard grip in the axe's frame
        gM.copy(axe.matrixWorld).invert();
        arm.hand.getWorldPosition(grip.pos).applyMatrix4(gM);
        arm.hand.getWorldQuaternion(grip.q).premultiply(axe.getWorldQuaternion(gQ).invert());
        grip.ok = true;
      }
      const want = grip.ok ? clamp(throwOff * 3, 0, 1) : 0;
      grip.w += (want - grip.w) * damp(want > grip.w ? 70 : 12, dt);
      if (grip.w < 0.01) return;
      arm.up.getWorldPosition(gA); arm.low.getWorldPosition(gB); arm.hand.getWorldPosition(gC);
      const L1 = gA.distanceTo(gB), L2 = gB.distanceTo(gC);
      // grip target on the haft (the haft line runs from the weapon hand through the learned grip): where
      // the parry throws the head beyond the off-arm's reach, the hand slides along the haft to the nearest point it
      // can hold instead of leaving the wood
      let gs = 1;
      gT.copy(grip.pos).applyMatrix4(axe.matrixWorld);
      if (gT.distanceTo(gA) > L1 + L2 - 0.01) {
        handSock.getWorldPosition(gB);                                    // the weapon hand: the haft line runs through it
        for (let k = 1; k <= 14; k++) {
          const t1 = 1 - 0.05 * k, t2 = 1 + 0.05 * k;
          if (gX.copy(gB).lerp(gT, t1).distanceTo(gA) <= L1 + L2 - 0.01) { gs = t1; break; }
          if (gX.copy(gB).lerp(gT, t2).distanceTo(gA) <= L1 + L2 - 0.01) { gs = t2; break; }
        }
        gT.copy(gB).lerp(gT, gs);
        // still out of reach (the parry peak throws the head ~0.3 m past the off-arm): the weapon arm gives that much
        // back toward the body, keeping the hand's rotation, so both hands stay on the haft
        const excess = gT.distanceTo(gA) - (L1 + L2 - 0.01);
        if (excess > 0 && rArm.up && rArm.low && rArm.hand) {
          rArm.hand.getWorldQuaternion(gQ2); rArm.hand.getWorldPosition(gC);
          gX.subVectors(gA, gT).normalize().multiplyScalar(excess * grip.w).add(gC);
          twoBoneTo(rArm, gX); rArm.hand.parent.getWorldQuaternion(gQ3).invert(); rArm.hand.quaternion.copy(gQ3.multiply(gQ2)); rArm.hand.updateMatrixWorld(true);
          axe.updateMatrixWorld(true); handSock.getWorldPosition(gB);
          gT.copy(grip.pos).applyMatrix4(axe.matrixWorld); gT.copy(gB).lerp(gT, gs);
        }
        arm.low.getWorldPosition(gB); arm.hand.getWorldPosition(gC);
      }
      grip.slide = gs;
      arm.hand.getWorldPosition(gX); gT.lerp(gX, 1 - grip.w);
      gD.subVectors(gT, gA); const d = clamp(gD.length(), Math.abs(L1 - L2) + 0.002, L1 + L2 - 0.004); gD.normalize();
      gN.subVectors(gB, gA); gN.addScaledVector(gD, -gN.dot(gD)); if (gN.lengthSq() < 1e-8) gN.set(0, -1, 0); gN.normalize();
      const along = (L1 * L1 - L2 * L2 + d * d) / (2 * d), side = Math.sqrt(Math.max(0, L1 * L1 - along * along));
      gX.copy(gA).addScaledVector(gD, along).addScaledVector(gN, side);        // new elbow
      gAim(arm.up, gN.subVectors(gB, gA), gX.sub(gA));
      arm.low.getWorldPosition(gB); arm.hand.getWorldPosition(gC);
      gX.copy(gA).addScaledVector(gD, d);
      gAim(arm.low, gN.subVectors(gC, gB), gX.sub(gB));
      // hand rotation: the guard grip around the haft, blended by the same weight
      arm.hand.getWorldQuaternion(gQ2);
      gQ.copy(axe.getWorldQuaternion(gQ3)).multiply(grip.q);
      gQ2.slerp(gQ, grip.w);
      arm.hand.parent.getWorldQuaternion(gQ3).invert(); arm.hand.quaternion.copy(gQ3.multiply(gQ2)); arm.hand.updateMatrixWorld(true);
    }
    function seat(where) {
      const p = where === 'hand' ? handSock : backSock, a = ATT[where];
      if (axe.parent !== p) p.add(axe);
      axe.position.fromArray(a.translation); axe.quaternion.fromArray(a.rotation); axe.scale.set(1, 1, 1); axe.updateMatrixWorld(true);
      weapon.seat = where;
    }
    // axe-2: while drawing / sheathing, the fist holds the haft DRAW2.slide up from the pommel, rolled DRAW2.roll round it
    // (where it can reach it on the back), and slides / turns back to the normal grip during the pull (tau = draw time)
    const rgM = new T.Matrix4(), rgR = new T.Matrix4(), rgT = new T.Matrix4();
    function regrip(tau) {
      if (weapon.seat !== 'hand' || axe.parent !== handSock) return;
      const x = clamp((tau - DRAW2.hold) / (DRAW2.regrip - DRAW2.hold), 0, 1), w = tau < DRAW2.hold ? 1 : 1 - x * x * (3 - 2 * x);
      const a = ATT.hand; axe.position.fromArray(a.translation); axe.quaternion.fromArray(a.rotation); axe.scale.set(1, 1, 1);
      if (w > 1e-4) { rgM.compose(axe.position, axe.quaternion, axe.scale).multiply(rgR.makeRotationY(-DRAW2.roll * w)).multiply(rgT.makeTranslation(0, -DRAW2.slide * w, 0)); rgM.decompose(axe.position, axe.quaternion, axe.scale); }
      axe.updateMatrixWorld(true);
    }
    // axe-2.1: after the sheathe seats the axe on the back, the right upper arm is still peeling off the haft; the standing
    // idle's pelvis (the sheathe clip is played on the upper body only) puts the shoulder ~1-4 cm into the head. A 2 cm
    // offset along the back socket's -Z clears it (upperarm_r / clavicle_r) without moving the hand path of the draw.
    let backClearW = 0;
    const bcA = new T.Vector3(), bcB = new T.Vector3(), bcD = new T.Vector3();
    function backClear(dt) {
      if (weapon.seat !== 'back' || axe.parent !== backSock) { backClearW = 0; return; }
      if (weapon.state === 'Unequipping' && weapon.t >= SW.unequip) backClearW = 1;
      else if (backClearW > 0) backClearW = Math.max(0, backClearW - (dt || 0) / 0.12);
      const a = ATT.back; axe.position.fromArray(a.translation); axe.quaternion.fromArray(a.rotation); axe.scale.set(1, 1, 1);
      axe.updateMatrixWorld(true);
      if (backClearW > 1e-4 && rArm.up) {
        // world-space: push the haft away from the right upper arm (the socket's -Z depends on whether the clip still keys the socket; the game strips those tracks)
        rArm.up.getWorldPosition(bcA); axe.getWorldPosition(bcB);
        bcD.subVectors(bcB, bcA); if (bcD.lengthSq() < 1e-8) bcD.set(0, 0, -1).applyQuaternion(backSock.getWorldQuaternion(new T.Quaternion()));
        bcD.normalize().multiplyScalar(Math.abs(DRAW2.clearZ) * backClearW);
        bcB.add(bcD); backSock.worldToLocal(bcB); axe.position.copy(bcB); axe.updateMatrixWorld(true);
      }
    }

    // ---------------- foot placement of the idle pose: sole on the ground, feet centred on the collision point
    let calib = null;
    if (lib._calib) { calib = new T.AnimationMixer(model); calib.clipAction(lib._calib).play(); calib.setTime(0); }
    else { S.idle.b = 1; anim.evaluate(0); }
    model.updateMatrixWorld(true);
    {
      const fl = model.getObjectByName('foot_l').getWorldPosition(new T.Vector3()), fr = model.getObjectByName('foot_r').getWorldPosition(new T.Vector3());
      let sk = null; model.traverse(o => { if (o.isSkinnedMesh && !sk) sk = o; });
      const box = new T.Box3(); const v = new T.Vector3();
      const pos = sk.geometry.attributes.position; box.makeEmpty();
      for (let i = 0; i < pos.count; i += 3) { sk.getVertexPosition(i, v); v.applyMatrix4(sk.matrixWorld); box.expandByPoint(v); }
      model.position.set(-(fl.x + fr.x) / 2, -box.min.y, -(fl.z + fr.z) / 2);
    }
    const modelBaseY = model.position.y;
    model.updateMatrixWorld(true);
    { const v = new T.Vector3(); ik.setFlat({ ball: model.getObjectByName('ball_l').getWorldPosition(v).y, ankle: model.getObjectByName('foot_l').getWorldPosition(v).y, ballR: model.getObjectByName('ball_r').getWorldPosition(v).y, ankleR: model.getObjectByName('foot_r').getWorldPosition(v).y }); }
    if (calib) { calib.stopAllAction(); calib.uncacheRoot(model); S.idle.b = 1; anim.evaluate(0); model.updateMatrixWorld(true); }

    // ================================================================== controllers' state
    const weapon = { state: 'Holstered', t: 0, queued: null, seat: 'back', canThrow: false };
    const V = { walk: motion.walk.speed, run: motion.run.speed };       // authored m/s, also used by jump and external movers
    // The measured stance speed drives both the motor and the clip clock. Budget a moderate
    // cadence change only; do not force different recordings back to the old 8.85 m/s sprint.
    const desiredGait = { walk: 1.13, wB: .85, wL: 1.03, wR: 1.03, run: 6.10 };
    const gaitRates = Object.fromEntries([...DIR_KEYS, 'run'].map(k => {
      if (!lib.licensedGait[k]) return [k, PLAYER_GAIT[k]];
      const native = k === 'run' ? V.run : motion.dir?.[k]?.speed ?? V.walk;
      return [k, native > .25 ? clamp(desiredGait[k] / native, .95, 1.22) : 1];
    }));
    const playerSpeeds = () => ({
      walk: (DW?.walk.speed ?? V.walk) * gaitRates.walk,
      run: V.run * gaitRates.run
    });
    const G = { walk: motion.walk, run: motion.run };
    const LOCO_KEYS = ['idle', 'cidle', 'walk', 'run'];
    const loco = { twist: 0, target: 'idle', dur: XF.idleWalk, w: { idle: 1, cidle: 0, walk: 0, run: 0 }, run: false, settle: false, hold: 0, extSpeed: 0, speed: 0,
      ph: 0, stride: 0, vx: 0, vz: 0, local: 0, strafe: false, runRate: RUN_RAMP.from };
    // ---------------- directional walk: one gait phase drives the four cardinal clips (left touchdown = phase 0 in each),
    // weights from the requested travel direction in body space. The body keeps the camera heading; nothing here turns it.
    const DW = motion.dir;
    const dirW = { walk: 1, wR: 0, wB: 0, wL: 0 }, dirT = { walk: 1, wR: 0, wB: 0, wL: 0 };
    const ring = DW ? DIR_KEYS.slice().sort((a, b) => DW[a].angle - DW[b].angle) : null;
    const wrapP = a => { a %= 2 * Math.PI; return a < 0 ? a + 2 * Math.PI : a; };
    // theta: travel direction relative to the body (0 = forward, +pi/2 = left). The two neighbouring clips are weighted so
    // that their blended stride vector points exactly along theta: the animated feet travel where the root travels.
    function dirTarget(theta) {
      for (const k of DIR_KEYS) dirT[k] = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = DW[ring[i]], b = DW[ring[(i + 1) % ring.length]], span = wrapP(b.angle - a.angle), off = wrapP(theta - a.angle);
        if (off > span + 1e-9) continue;
        const tx = Math.sin(theta), tz = Math.cos(theta), ca = tx * a.z - tz * a.x, cb = tx * b.z - tz * b.x;
        const w = Math.abs(ca - cb) > 1e-9 ? clamp(ca / (ca - cb), 0, 1) : off / span;
        dirT[ring[i]] = 1 - w; dirT[ring[(i + 1) % ring.length]] += w;
        return;
      }
      dirT.walk = 1;
    }
    function dirStep(dt) {
      if (!DW) return;
      const snap = loco.w.walk < 0.02, k = damp(DIR_BLEND_K, dt);
      let sum = 0;
      for (const key of DIR_KEYS) { dirW[key] = snap ? dirT[key] : dirW[key] + (dirT[key] - dirW[key]) * k; if (dirW[key] < 1e-4) dirW[key] = 0; sum += dirW[key]; }
      for (const key of DIR_KEYS) dirW[key] /= sum || 1;
    }
    // blended gait cycle (s) and walk velocity in body space (m/s): sum(weight x measured stride) / blended cycle
    // between two cardinals the blended stride vector is shorter than either stride (two perpendicular strides at half
    // weight sum to ~0.7 of their length), so a plain blend dips to ~0.8 m/s on the forward diagonals. A person walking
    // diagonally keeps their pace: the shared cadence rises until the blended speed matches the weighted cardinal speed
    // (at most 1.2x; stride length unchanged, so the planted feet still follow the root)
    const dirCycle = playerPace => {
      let c = 0, x = 0, z = 0, v = 0;
      for (const k of DIR_KEYS) {
        const w = dirW[k]; if (!w) continue;
        const rate = playerPace ? gaitRates[k] : 1;
        c += w * DW[k].cycle / rate;
        x += w * DW[k].x; z += w * DW[k].z; v += w * DW[k].speed * rate;
      }
      if (!c) return DW.walk.cycle / (playerPace ? gaitRates.walk : 1);
      const blended = Math.hypot(x, z) / c;
      return c / clamp(blended > 1e-6 ? v / blended : 1, 1, DIR_PACE_MAX);
    };
    // each clip plays stride after stride of its own loop: clip time = first touchdown + (stride index + phase) x cycle
    const loopPos = k => ((loco.stride % DW[k].cycles) + loco.ph) / DW[k].cycles;     // 0..1 through the clip's loop
    function dirTimes() { for (const k of DIR_KEYS) S[k].time = (DW[k].t0 + loopPos(k) * S[k].dur) % S[k].dur; }
    // speed of the walk at the current phase relative to its stride average (1 = mean): blended stance-speed profiles
    function dirPulse() {
      let m = 0;
      for (const k of DIR_KEYS) if (dirW[k]) {
        const P = DW[k].prof, f = loopPos(k) * P.length, i = Math.floor(f) % P.length, j = (i + 1) % P.length, a = f - Math.floor(f);
        m += dirW[k] * (P[i] + (P[j] - P[i]) * a);
      }
      return m || 1;
    }
    // action layer: one owner of the body (attack / dodge / reaction); the previous owner fades out linearly
    const action = { cur: null, fading: [] };
    const combat = { act: null, hits: new Set(), hitstop: 0, block: 0, blocking: false, dodge: null, react: null, iframes: false, pending: null, stun: 0 };
    const rage = { meter: 0, active: false, activating: false, since: -9 };
    const rageAdd = v => { if (!rage.active && !rage.activating && !dead) rage.meter = Math.min(RAGE.max, rage.meter + v); };
    events.on('combat:hit', info => rageAdd(info.heavy ? RAGE.dealt.heavy : RAGE.dealt.light));
    events.on('hero:hit', info => rageAdd(RAGE.hurt * (info.heavy ? 1.4 : info.medium ? 1.15 : 1)));
    const push = { mode: null, w: 0, blend: 0, scale: 0.52 };
    const targets = new Set();
    const vitals = window.SinCombat?.createVitals(window.SinCombat.RULES.hero);
    let jump = null, guardPose = null, relax = null, relaxT = 0, lastFight = -99;
    let guardTravel = 0;
    // round 4: Sîn's shield, hidden until the block. It lives on hand_l (bone-space grip), scales in over ~0.1 s as the
    // shield guard takes the upper body, and out with it on release; nothing renders while it is away.
    let shieldMesh = null, shieldK = 0;
    const shieldC = new T.Vector3();
    function attachShield(obj) {
      const hand = model.getObjectByName('hand_l');
      if (!hand || !obj) return false;
      const holder = new T.Group(); holder.name = 'Sin_Shield_Grip';
      holder.position.fromArray(SHIELD_GRIP.pos); holder.quaternion.fromArray(SHIELD_GRIP.quat);
      holder.add(obj); holder.visible = false; holder.scale.setScalar(1e-3);
      obj.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; } });
      hand.add(holder); shieldMesh = holder;
      return true;
    }
    function shieldShown() { return !!shieldMesh && shieldK > .05; }
    function shieldCentre() { shieldMesh.updateWorldMatrix(true, false); return shieldC.set(0, 0, .04).applyMatrix4(shieldMesh.matrixWorld); }
    function shieldFrame(dt) {
      if (!shieldMesh) return;
      let u = 0; for (const k of SHIELD_KEYS) if (S[k]) u += S[k].u;
      const want = combat.blocking && guardPose && guardPose.key.startsWith('shield') ? 1 : Math.min(1, u * 1.4);
      shieldK += (want - shieldK) * (1 - Math.exp(-dt * (want > shieldK ? 30 : 26)));
      if (shieldK < .08 && want < .05) { shieldK = 0; shieldMesh.visible = false; return; }
      const e = shieldK * shieldK * (3 - 2 * shieldK);
      shieldMesh.visible = true; shieldMesh.scale.setScalar(SHIELD_GRIP.scale * (.35 + .65 * e));
      // the Mixamo guard is a bladed stance (hips and chest turned ~60 deg right, left shoulder to the enemy); the hero's
      // legs and hips stay his own, so the chest takes that turn over the three spine bones and the neck gives it back,
      // and the shield faces where Sîn faces
      const k = Math.min(1, u) * SHIELD_TWIST;
      if (k > 1e-3) for (const [b, f] of shieldSpine) {
        b.parent.getWorldQuaternion(qTw).invert(); axTw.set(0, 1, 0).applyQuaternion(qTw).normalize();
        b.quaternion.premultiply(qTw.setFromAxisAngle(axTw, k * f));
      }
    }
    const SHIELD_TWIST = -1.0, qTw = new T.Quaternion(), axTw = new T.Vector3();
    const shieldSpine = [['spine_01', .3], ['spine_02', .35], ['spine_03', .35], ['neck_01', -.75]].map(([n, f]) => [model.getObjectByName(n), f]).filter(([b]) => b && b.parent);
    // round 3: the axe's frost glow everywhere (not only inside the fight's VFX engine). One cloned material on the axe
    // mesh, its own albedo as the emissive map (the steel and the runes light, not a flat blue), a slow breathing pulse,
    // brighter through a cut's active window, ember red in rage. No extra draw call, no light, no texture.
    const glow = { mats: null, t: 0, k: 0 };
    function weaponGlow(dt) {
      if (glow.mats === null) {
        glow.mats = [];
        const axeRoot = rig.axe || rig.weapon;
        axeRoot?.traverse(o => {
          if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
          const m = o.material.clone(); o.material = m;
          if (!m.emissive) return;
          m.emissiveMap = m.map || m.emissiveMap; m.emissive.setRGB(.55, .8, 1); m.emissiveIntensity = 0; m.needsUpdate = true;
          glow.mats.push(m);
        });
      }
      if (!glow.mats.length) return;
      glow.t += dt;
      const striking = combat.act && combat.act.st.time >= combat.act.A.act[0] - .12 && combat.act.st.time <= combat.act.A.act[1] + .1;
      const want = (striking ? .62 : .2 + .08 * Math.sin(glow.t * 2.1)) * (weapon.seat === 'hand' ? 1 : .55);
      glow.k += (want - glow.k) * (1 - Math.exp(-dt * (striking ? 14 : 4)));
      const hot = rage.active || rage.activating;
      for (const m of glow.mats) { m.emissiveIntensity = glow.k; if (hot) m.emissive.setRGB(1, .38, .16); else m.emissive.setRGB(.55, .8, 1); }
    }
    const guardParts = Object.keys(GUARD_CLIPS).map(key => S[key]).filter(Boolean);
    function setGuardPose(key) {
      guardPose = S[key];
      if (guardPose) guardPose.time = 0;
    }
    let opponent = null, guardSince = -Infinity, guardHeld = false, guardRecoil = 0, dead = false;
    const interactables = [];
    let facing = 0, tNow = 0, lastDt = 1 / 60, wasIdle = true, lastIdleKey = 'idle';
    const lastPos = new T.Vector3(); let hasLast = false;
    const axeHead = new T.Vector3(), axeHeadPrev = new T.Vector3(), axeMid = new T.Vector3(), axeMidPrev = new T.Vector3();
    // The runtime axe's positive Z rim is the cutting surface. Recover
    // three real points once, leaving the older practice targets' sweep intact.
    const guide = [new T.Vector3(0,.24,.125), new T.Vector3(0,.30,.145), new T.Vector3(0,.37,.128)];
    const edge = guide.map(local => ({
      local: local.clone(), previous: new T.Vector3(), current: new T.Vector3(), score: -Infinity
    }));
    const axeVertices = axe.geometry?.attributes.position;
    if (axeVertices) {
      const vertex = new T.Vector3();
      for (let i = 0; i < axeVertices.count; i++) {
        vertex.fromBufferAttribute(axeVertices, i);
        for (let j = 0; j < edge.length; j++) {
          const offset = Math.abs(vertex.y - guide[j].y);
          if (offset > .027) continue;
          const score = vertex.z - offset * .62 - Math.abs(vertex.x) * .26;
          const point = edge[j];
          if (score > point.score) {
            point.score = score;
            point.local.copy(vertex);
          }
        }
      }
    }
    const limbPoint = name => ({ node: model.getObjectByName(name), previous: new T.Vector3(), current: new T.Vector3() });
    const limbs = { fl: ['foot_l', 'ball_l'], fr: ['foot_r', 'ball_r'], hl: ['lowerarm_l', 'hand_l'], hr: ['lowerarm_r', 'hand_r'],
      ff: ['ball_l', 'foot_l', 'foot_r', 'ball_r'], kn: ['thigh_l', 'calf_l', 'thigh_r', 'calf_r', 'lowerarm_r', 'hand_r'] };
    for (const k in limbs) limbs[k] = limbs[k].map(limbPoint);
    const kick = limbs.fl;
    const HEAD_LOCAL = new T.Vector3(0, 0.40, 0), MID_LOCAL = new T.Vector3(0, 0.22, 0);
    const rmA = { x: 0, z: 0 }, rmB = { x: 0, z: 0 };
    seat('back');

    // ================================================================== WeaponController
    function requestEquip() {
      if (weapon.seat === 'thrown') { startRecall(false); return false; }   // the axe is out: calling for it is the recall
      if (weapon.state === 'Holstered') { weapon.state = 'Equipping'; weapon.t = 0; S.equip.time = 0; S.equip.prev = 0; events.emit('weapon:equip-start'); return true; }
      if (weapon.state === 'Unequipping') { weapon.queued = 'equip'; return true; }
      return weapon.state === 'Equipped' || weapon.state === 'Equipping';
    }
    function requestUnequip() {
      if (weapon.seat === 'thrown') return true;
      if (weapon.state === 'Equipped' && !combat.act && !combat.dodge) { weapon.state = 'Unequipping'; weapon.t = 0; S.unequip.time = 0; S.unequip.prev = 0; events.emit('weapon:unequip-start'); return true; }
      if (weapon.state === 'Equipping') { weapon.queued = 'unequip'; return true; }
      return weapon.state === 'Holstered';
    }
    function weaponStep(dt) {
      const W = weapon;
      if (W.state === 'Equipping') {
        W.t += dt; S.equip.time = W.t;
        if (W.seat !== 'hand' && W.t >= SW.equip) { seat('hand'); events.emit('weapon:grip'); }
        // on the move (run) the draw eases in / out over the stride instead of replacing the whole upper body at once: the
        // sprint keeps the torso, head and the left arm (u stays partial) and the right arm is handed over smoothly
        const mv = D2 ? clamp(loco.w.run + loco.w.walk * 0.5, 0, 1) : 0, fin = 0.06 + 0.1 * mv, fout = 0.14 + 0.12 * mv;
        const fi = clamp(W.t / (D2 ? fin : 0.03), 0, 1), fo = D2 ? 1 - clamp((W.t - (DRAW2.dur - fout)) / fout, 0, 1) : 1 - clamp((W.t - 0.34) / 0.1, 0, 1);
        S.equip.a = Math.min(fi + (sstep(fi) - fi) * mv, fo + (sstep(fo) - fo) * mv); if (D2) { S.equip.u = S.equip.a * (1 - 0.55 * mv); regrip(W.t); }
        if (W.t >= (D2 ? DRAW2.dur : 0.44)) { if (D2) { S.equip.u = 0; seat('hand'); } W.state = 'Equipped'; S.equip.a = 0; events.emit('weapon:equipped'); if (W.queued === 'unequip') { W.queued = null; requestUnequip(); } }
      } else if (W.state === 'Unequipping') {
        W.t += dt; S.unequip.time = W.t;
        if (W.seat !== 'back' && W.t >= SW.unequip) { seat('back'); events.emit('weapon:sheathed'); if (D2) { S.grip.g = 0; backClearW = 1; backClear(0); } }
        const mv = D2 ? clamp(loco.w.run + loco.w.walk * 0.5, 0, 1) : 0, fin = 0.08 + 0.08 * mv, fout = 0.14 + 0.12 * mv;
        const fi = clamp(W.t / (D2 ? fin : 0.05), 0, 1), fo = D2 ? 1 - clamp((W.t - (DRAW2.sheathe - fout)) / fout, 0, 1) : 1 - clamp((W.t - 0.245) / 0.12, 0, 1);
        S.unequip.a = Math.min(fi + (sstep(fi) - fi) * mv, fo + (sstep(fo) - fo) * mv); if (D2) { S.unequip.u = S.unequip.a * (1 - 0.55 * mv); if (W.seat === 'hand') regrip(DRAW2.dur - W.t * DRAW2.dur / DRAW2.sheathe); else backClear(0); }
        if (W.t >= (D2 ? DRAW2.sheathe : 0.367)) { if (D2) S.unequip.u = 0; W.state = 'Holstered'; S.unequip.a = 0; events.emit('weapon:holstered'); if (W.queued === 'equip') { W.queued = null; requestEquip(); } }
      } else { S.equip.a = 0; S.unequip.a = 0; if (D2) { S.equip.u = 0; S.unequip.u = 0; backClear(dt); } }
      // the locomotion clips have an open right hand: while the axe is held (and no attack drives the fingers)
      // the fingers take the Axe_CombatIdle grip, so the handle never floats in an open palm
      // round 6: the throw keeps the authored axe grip until the release frame (then the hand opens); on the recall the open
      // reaching hand closes into the grip over the last stretch of the return, closed exactly when the haft arrives
      let tw = 0;
      if (TH) {
        if (TH.anim && !TH.anim.released) tw = 1;
        if (TH.state === 'returning') tw = Math.max(tw, sstep((TH.u - 0.55) / 0.43));
      }
      const gw = (W.seat === 'hand' || tw > 0) && !combat.act && !combat.react ? Math.max(W.seat === 'hand' ? 1 : 0, tw) : 0;
      S.grip.g += (gw - S.grip.g) * damp(gw ? 30 : 18, dt); if (!gw && S.grip.g < 1e-3) S.grip.g = 0;
      // the throw's follow-through opens the fingers in the take (up to 60 deg off the grip): once the axe is back in the
      // hand, fade that follow-through out so the hand closes around the haft instead of holding it open

    }
    // The axe lives under exactly one socket. If anything re-parented it, put it back (never a second axe).
    function maintainWeaponAttachment() {
      if (weapon.seat === 'thrown') return;                       // in flight / embedded: the ThrowController owns it
      const p = weapon.seat === 'hand' ? handSock : backSock;
      if (axe.parent !== p) seat(weapon.seat);
      if (D2) backClear(0);
    }
    function forceHolster() { // cinematic push: put the axe away with the real clip
      snapHome();
      if (weapon.state === 'Equipped') requestUnequip();
      else if (weapon.state === 'Equipping') { weapon.queued = null; weapon.state = 'Unequipping'; weapon.t = Math.max(0, SW.unequip - 0.12); S.unequip.time = weapon.t; }
    }

    // ================================================================== ThrowController (round 6: Leviathan-style throw / recall)
    // The axe leaves the hand on the release frame of axThrow and lives in the scene: it flies spinning end over end on a
    // shallow arc (swept against the targets' hit volumes, the 2-D world colliders and the floor every sub-step), bites
    // where it lands at the impact angle with a short damped wobble, or rides the hit bone of an enemy. While it is out
    // Sîn is bare-handed (Holstered rules: unarmed idle / strikes, fist or shield guard). Recall (button, or walking
    // TH_RECALL_FAR m away) raises the open right hand (axRecall on the arm layer), rips the axe out and flies it back on a
    // curved path to the hand, cutting through anyone in the way; the catch snaps it into the authored grip with a
    // procedural recoil of the arm, a short hitstop and a restrained shake.
    const fx = window.SinAxeFX ? window.SinAxeFX.create(T) : null;
    const TH = { state: 'none', anim: null, heavy: false, pending: null, t: 0, freeze: 0, scale: 1, scene: null,
      p: new T.Vector3(), v: new T.Vector3(), ang: 0, spin: 0, fwd: new T.Vector3(0, 0, 1), q0: new T.Quaternion(), deflected: false,
      surface: null, normal: new T.Vector3(), hitP: new T.Vector3(), inDir: new T.Vector3(), haft: new T.Vector3(), lastP: new T.Vector3(), edgeW: new T.Vector3(), embedQ: new T.Quaternion(), wobAxis: new T.Vector3(), wob: 9, wobAmp: 0,
      node: null, target: null, region: null, offset: new T.Matrix4(),
      from: new T.Vector3(), side: new T.Vector3(), dur: 0, u: 0, hits: new Set(), recallT: 0, auto: false, recallW: 0, recoil: 9, recoilDir: new T.Vector3(),
      ms: 0, stats: { throws: 0, heavy: 0, embeds: 0, wall: 0, ground: 0, enemy: 0, deflects: 0, recalls: 0, auto: 0, rips: 0, returnHits: 0, catches: 0, damage: 0, rays: 0, meshTests: 0, tris: 0 }, last: null };
    const TH_UP = new T.Vector3(0, 1, 0);
    const thA = new T.Vector3(), thB = new T.Vector3(), thC = new T.Vector3(), thD = new T.Vector3(), thE = new T.Vector3(), thN = new T.Vector3();
    const thX = new T.Vector3(), thY = new T.Vector3(), thZ = new T.Vector3(), thS = new T.Vector3(), thP = new T.Vector3();
    const thQ = new T.Quaternion(), thQ2 = new T.Quaternion(), thM = new T.Matrix4(), thM2 = new T.Matrix4(), thHit = new T.Vector3();
    // axe geometry: spin pivot near the head's centre of mass, bite point mid-edge (local units of the Axe node)
    const thCM = new T.Vector3(0, 0.27, 0.04), thEdge = edge[1].local.clone();
    if (axe.geometry) { axe.geometry.computeBoundingBox(); const bb = axe.geometry.boundingBox; thCM.set((bb.min.x + bb.max.x) / 2, bb.min.y + (bb.max.y - bb.min.y) * 0.72, (bb.min.z + bb.max.z) / 2 + (bb.max.z - bb.min.z) * 0.1); }
    const thBones = { spine: [['spine_01', .3], ['spine_02', .35], ['spine_03', .35], ['neck_01', -.55]].map(([n, f]) => [model.getObjectByName(n), f]).filter(([b]) => b && b.parent),
      up: model.getObjectByName('upperarm_r'), low: model.getObjectByName('lowerarm_r'), hand: model.getObjectByName('hand_r'), chest: model.getObjectByName('spine_03'), neck: model.getObjectByName('neck_01') };
    let thCtx = null;
    const topScene = () => { let o = root; while (o.parent) o = o.parent; return o.isScene ? o : null; };
    const thInScene = o => { while (o && o.parent) o = o.parent; return !!o && o === TH.scene; };
    const vib = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (_) {} };
    function bonePush(bone, axisWorld, ang) {   // rotate a bone about a world axis (through its own pivot)
      if (!bone || !bone.parent || Math.abs(ang) < 1e-5) return;
      bone.parent.getWorldQuaternion(thQ).invert(); thA.copy(axisWorld).applyQuaternion(thQ).normalize();
      bone.quaternion.premultiply(thQ2.setFromAxisAngle(thA, ang)); bone.updateMatrixWorld(true);
    }
    // the axe's world pose when held (hand socket x the authored attach transform)
    function handPose(outP, outQ) {
      handSock.updateWorldMatrix(true, false);
      thM.compose(thP.fromArray(ATT.hand.translation), thQ2.fromArray(ATT.hand.rotation), thS.set(1, 1, 1));
      thM2.multiplyMatrices(handSock.matrixWorld, thM).decompose(outP, outQ, thS);
      return thS.x;
    }
    function placeAxe(centre, q) {   // centre = spin pivot (world)
      axe.quaternion.copy(q); axe.scale.setScalar(TH.scale);
      axe.position.copy(centre).sub(thA.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(q));
      axe.updateMatrixWorld(true);
    }
    function spinQ(ang, out) {   // haft (+Y) turns in the vertical plane of flight; the edge (+Z) leads the turn
      const c = Math.cos(ang), s = Math.sin(ang);
      thY.copy(TH_UP).multiplyScalar(c).addScaledVector(TH.fwd, s);
      thZ.copy(TH_UP).multiplyScalar(-s).addScaledVector(TH.fwd, c);
      thX.crossVectors(thY, thZ);
      return out.setFromRotationMatrix(thM.makeBasis(thX, thY, thZ));
    }
    function canThrow() { return TH.state === 'none' && !TH.anim && !!S.axThrow && !dead; }
    // aim: the camera heading, bent toward the nearest live target inside the cone (its torso), gravity compensated
    function aimAt(from, yaw, out) {
      let best = null, bestD = THROW.aimRange, bestP = thD;
      const fx0 = Math.sin(yaw), fz0 = Math.cos(yaw);
      targets.forEach(tg => {
        if (tg.alive && !tg.alive()) return;
        let pt = null;
        if (tg.volumes) { const vs = tg.volumes(); for (const v of vs) if (/^torso$|^seal$/.test(v.name)) { pt = thE.copy(v.a).add(v.b).multiplyScalar(0.5); break; } }
        if (!pt) { pt = thE.copy(tg.position()); pt.y += (tg.height || 1.8) * 0.6; }
        const dx = pt.x - from.x, dz = pt.z - from.z, d = Math.hypot(dx, dz);
        if (d < 0.6 || d > bestD) return;
        const cos = (dx * fx0 + dz * fz0) / d;
        if (cos < Math.cos(THROW.aimCone)) return;
        best = tg; bestD = d; bestP.copy(pt);
      });
      const speed = TH.heavy ? THROW.speed[1] : THROW.speed[0];
      if (best) {
        out.subVectors(bestP, from); const d = Math.hypot(out.x, out.z), t = d / speed;
        out.y += 0.5 * THROW.gravity * t * t; out.normalize().multiplyScalar(speed);
      } else out.set(fx0 * Math.cos(THROW.pitch), Math.sin(THROW.pitch), fz0 * Math.cos(THROW.pitch)).multiplyScalar(speed);
      return best;
    }
    function startThrow(yaw) {
      if (!canThrow()) return false;
      S.axThrow.time = THROW.start;
      TH.anim = { released: false, charging: false, charge: 0, checked: false, yaw: Number.isFinite(yaw) ? yaw : facing, t: 0 };
      TH.heavy = false; TH.pending = null;
      relax = null;
      events.emit('axe:windup', {});
      return true;
    }
    function releaseAxe() {
      const sc = topScene(); if (!sc) { TH.anim = null; return; }
      TH.scene = sc; if (fx) fx.attach(sc);
      if (COL.scene !== sc || tNow - COL.at > 1) gatherColliders(sc);   // what the axe can bite this throw
      axe.updateWorldMatrix(true, false); axe.matrixWorld.decompose(thP, TH.q0, thS); TH.scale = thS.x;
      sc.attach(axe);
      weapon.seat = 'thrown'; weapon.state = 'Holstered'; weapon.queued = null;
      TH.p.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(TH.q0).add(thP);
      const tg = aimAt(TH.p, TH.anim.yaw, TH.v);
      TH.fwd.set(TH.v.x, 0, TH.v.z).normalize();
      thY.set(0, 1, 0).applyQuaternion(TH.q0);
      TH.ang = Math.atan2(thY.dot(TH.fwd), thY.y);
      TH.spin = TH.heavy ? THROW.spin[1] : THROW.spin[0];
      TH.state = 'flying'; TH.t = 0; TH.deflected = false; TH.node = TH.target = null; TH.hits.clear();
      TH.anim.released = true;
      TH.stats.throws++; if (TH.heavy) TH.stats.heavy++;
      TH.last = { heavy: TH.heavy, aimed: !!tg, speed: +TH.v.length().toFixed(2), from: TH.p.toArray().map(v => +v.toFixed(2)) };
      events.emit('axe:throw', { heavy: TH.heavy, aimed: !!tg });
    }
    // ---- impacts
    function impactFeel(kind, heavy, point, normal) {
      TH.freeze = heavy ? THROW.hitstop.heavy : THROW.hitstop.light;
      if (fx) fx.impulse(heavy ? 0.42 : 0.26);
      vib(heavy ? 28 : 16);
    }
    // axe local geometry (measured on the Axe node): haft along +Y from the grip (y -0.11) to the head top (y 0.42),
    // cutting edge at +Z (z 0.149 at y 0.30), poll at -Z. World units = local * TH.scale.
    function embedPose(normal, inDir, kind) {
      if (kind === 'ground' || normal.y > 0.7) {
        // blade edge driven down into the floor along the flight, the haft standing up and leaning back toward the thrower
        thZ.copy(inDir); thZ.y = Math.min(thZ.y, -0.9); thZ.normalize();
        thY.copy(TH_UP).multiplyScalar(Math.cos(0.42)).addScaledVector(thB.set(inDir.x, 0, inDir.z).normalize(), -Math.sin(0.42));
        thY.addScaledVector(thZ, -thY.dot(thZ)).normalize();
      } else {
        // edge driven into the wall along the flight, haft up and leaning out of the wall
        thZ.copy(inDir).addScaledVector(normal, -inDir.dot(normal) * 0.5).normalize();
        thY.copy(TH_UP).addScaledVector(normal, 0.55); thY.addScaledVector(thZ, -thY.dot(thZ));
        if (thY.lengthSq() < 0.04) thY.copy(normal);
        thY.normalize();
      }
      thX.crossVectors(thY, thZ).normalize(); thZ.crossVectors(thX, thY).normalize();
      return TH.embedQ.setFromRotationMatrix(thM.makeBasis(thX, thY, thZ));
    }
    function embedAt(point, normal, kind) {
      const P = TH.hitP.copy(point), Nn = TH.normal.copy(normal), inDir = TH.inDir.copy(TH.v).normalize();
      embedPose(Nn, inDir, kind);
      TH.edgeW.copy(P).addScaledVector(Nn, -0.06);                                  // the bite: edge ~6 cm under the surface
      TH.surface = kind;
      TH.wobAxis.set(1, 0, 0).applyQuaternion(TH.embedQ); TH.wob = 0; TH.wobAmp = TH.heavy ? 0.11 : 0.075;
      poseEmbedded(0);
      TH.state = 'embedded'; TH.stats.embeds++; TH.stats[kind === 'wall' ? 'wall' : 'ground']++;
      const floor = thCtx && thCtx.ground ? thCtx.ground(P.x, P.z, P.y + 0.3) : P.y - 1;
      const surf = kind === 'ground' && !(window.PalaceInterior && PalaceInterior.ownsGround && PalaceInterior.ownsGround()) ? 'dirt' : 'stone';
      if (fx) fx.impact(surf, P, Nn, inDir, { strength: TH.heavy ? 1.3 : 0.9, floor: Number.isFinite(floor) ? Math.min(floor, P.y) : P.y - 1, blade: thY.set(0, 1, 0).applyQuaternion(TH.embedQ), heavy: TH.heavy });
      impactFeel(surf, TH.heavy, P, Nn);
      TH.last.embed = { kind, surf, point: P.toArray().map(v => +v.toFixed(2)), normal: Nn.toArray().map(v => +v.toFixed(2)), obj: TH.hitObj || null };
      events.emit('axe:embed', { kind, surface: surf });
    }
    function poseEmbedded(dt) {
      TH.wob += dt;
      const w = TH.wobAmp * Math.exp(-TH.wob / 0.13) * Math.sin(TH.wob * 2 * Math.PI * 15);
      thQ.setFromAxisAngle(TH.wobAxis, w).multiply(TH.embedQ);
      axe.quaternion.copy(thQ); axe.scale.setScalar(TH.scale);
      axe.position.copy(TH.edgeW).sub(thA.copy(thEdge).multiplyScalar(TH.scale).applyQuaternion(thQ));
      axe.updateMatrixWorld(true);
    }
    function hitEnemy(c0, c1) {
      if (!window.SinCombat) return false;
      let done = false;
      targets.forEach(tg => {
        if (done || !tg.volumes || (tg.alive && !tg.alive())) return;
        const vol = window.SinCombat.sweep(c0, c0, c1, c1, 0.16, tg.volumes(), thHit);
        if (!vol) return;
        done = true;
        const heavy = TH.heavy, dmg = heavy ? THROW.dmg[1] : THROW.dmg[0];
        const info = { attack: heavy ? 'axeThrowH' : 'axeThrow', damage: dmg, heavy, point: thHit.clone(), dir: TH.fwd.clone(), push: heavy ? .74 : .48,
          time: tNow, region: vol.name, weaponVelocity: TH.v.clone(), ranged: true, charge: 0, rage: rage.active };
        let res = null; try { res = tg.onHit?.(info); } catch (e) { console.warn(e); }
        if (res) { events.emit('combat:hit', info); TH.stats.damage += res.damage || 0; }
        const node = res && res.kind !== 'block' && res.kind !== 'parry' && tg.node ? tg.node(vol.name) : null;
        if (node) {
          // ride the bone: the normal from the volume's axis to the contact, offset solved once in the bone's space
          const ab = thB.subVectors(vol.b, vol.a), l2 = ab.lengthSq(), s = l2 > 1e-6 ? clamp(thC.subVectors(thHit, vol.a).dot(ab) / l2, 0, 1) : 0;
          thN.copy(vol.a).addScaledVector(ab, s); thN.subVectors(thHit, thN); thN.y *= 0.3;
          if (thN.lengthSq() < 1e-6) thN.copy(TH.fwd).negate(); thN.normalize();
          const surf = thHit.clone();
          // contact on the volume's surface along that normal
          thC.copy(TH.v).normalize(); thE.set(0, 1, 0).applyQuaternion(spinQ(TH.ang, thQ));
          embedPose(thN, thC, 'wall');   // stuck in the body: edge in along the flight, haft up
          TH.edgeW.copy(surf).addScaledVector(thN, -0.06);
          TH.wobAmp = 0; poseEmbedded(0);
          node.updateWorldMatrix(true, false);
          TH.offset.copy(node.matrixWorld).invert().multiply(axe.matrixWorld);
          TH.node = node; TH.target = tg; TH.region = vol.name; TH.state = 'embedded'; TH.surface = 'enemy';
          TH.stats.embeds++; TH.stats.enemy++;
          if (fx) fx.impact(/torso|head|Arm|seal/.test(vol.name) ? 'armor' : 'flesh', surf, thN, thC, { strength: heavy ? 1.2 : 0.9, floor: root.position.y, decal: false });
          impactFeel('flesh', heavy, surf, thN);
          TH.last.embed = { kind: 'enemy', region: vol.name, damage: res ? +(res.damage || 0).toFixed(2) : 0, result: res ? res.kind : null, point: surf.toArray().map(v => +v.toFixed(2)) };
          events.emit('axe:embed', { kind: 'enemy', region: vol.name });
        } else {
          // turned aside (guard, parry, invulnerable): glance off and fall
          TH.deflected = true; TH.stats.deflects++;
          TH.v.multiplyScalar(-0.22); TH.v.y = 3.2; TH.spin *= -0.6; TH.fwd.set(TH.v.x, 0, TH.v.z); if (TH.fwd.lengthSq() < 1e-6) TH.fwd.set(0, 0, 1); TH.fwd.normalize();
          TH.p.copy(c0);
          if (fx) { fx.impact('metal', thHit, thC.copy(TH.fwd), thD.copy(TH.fwd).negate(), { strength: 0.8, floor: root.position.y, decal: false }); }
          impactFeel('metal', false, thHit, TH.fwd);
          TH.last.deflect = res ? res.kind : 'null';
        }
      });
      return done;
    }
    // The 2-D colliders are padded by the hero's radius and have no height: when the axe crosses one, one ray against the
    // real meshes ahead (bounding-sphere culled, skinned meshes and the hero skipped) finds the surface it will bite; no
    // surface within reach (a low parapet it sails over, a collider with no mesh) and it flies on.
    // axe-1.1 (iPhone frame drops during the throw): the old ray walked the WHOLE scene graph 3x per frame and ran three's
    // brute-force Mesh.raycast (every triangle) on each big mesh whose bounding sphere the ray touched (floors, walls, the
    // hall: tens of thousands of triangles). Now: a collider list gathered once per throw (visible, non-skinned meshes),
    // a segment-vs-world-sphere cull, and for big meshes a per-geometry uniform grid of triangles (built in the background
    // in small slices while the axe is in hand, shared by every mesh using that geometry), so a sub-step tests only the
    // triangles in the cells its short segment crosses. No allocation per query.
    const thRay = new T.Raycaster(), thHits = [], thSph = new T.Sphere(), thNn = new T.Vector3(), thIM = new T.Matrix4(), thRayHit = { point: new T.Vector3(), normal: new T.Vector3(), dist: 0 };
    const COL = { list: [], scene: null, at: -1, bigTris: 48, cells: 24, budgetMs: 1.2, flightMs: 0.4, queue: [], grids: new WeakMap() };   // every mesh over 48 triangles gets a grid (brute force only for tiny props)
    const thInv = new T.Matrix4(), thLa = new T.Vector3(), thLb = new T.Vector3(), thLd = new T.Vector3(), thTa = new T.Vector3(), thTb = new T.Vector3(), thTc = new T.Vector3(),
      thTp = new T.Vector3(), thLray = new T.Ray(), thNm = new T.Matrix3();
    const colSkip = o => !o.visible || o === model || o === root || o === axe || o.name === 'Axe' || o.isPoints || o.isLine || o.isSprite || (o.name && o.name.startsWith('SinAxeFX'));
    function gatherColliders(sc) {
      COL.list.length = 0; COL.scene = sc; COL.at = tNow;
      const visit = o => {
        if (colSkip(o)) return;
        if (o.isMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) {
          const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere();
          const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
          const big = !o.isInstancedMesh && tris > COL.bigTris && tris < 400000 && !g.morphAttributes?.position;
          COL.list.push({ o, big });
          if (big && !COL.grids.has(g)) { COL.grids.set(g, null); COL.queue.push(g); }
        }
        const ch = o.children; for (let i = 0; i < ch.length; i++) visit(ch[i]);
      };
      visit(sc);
    }
    // a uniform grid over the geometry's local box: cell -> triangle indices (built in slices: { next } = resume point)
    function gridStep(g, deadline) {
      let G = COL.grids.get(g);
      const pos = g.attributes && g.attributes.position, idx = g.index;
      if (!pos || !pos.array || (idx && !idx.array)) { COL.grids.set(g, false); return true; }   // CPU copy released after upload: brute force / skip
      const n = (idx ? idx.count : pos.count) / 3;
      if (!G) {
        if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox, sz = bb.getSize(new T.Vector3());
        const c = Math.max(sz.x, sz.y, sz.z) / COL.cells || 1, dims = [Math.max(1, Math.ceil(sz.x / c)), Math.max(1, Math.ceil(sz.y / c)), Math.max(1, Math.ceil(sz.z / c))];
        G = { min: bb.min.clone(), c, dims, cells: new Map(), next: 0, done: false, n, mark: new Uint32Array(n), stamp: 0 };
        COL.grids.set(g, G);
      }
      const vi = k => idx ? idx.getX(k) : k;
      while (G.next < n) {
        const t = G.next++;
        thTa.fromBufferAttribute(pos, vi(3 * t)); thTb.fromBufferAttribute(pos, vi(3 * t + 1)); thTc.fromBufferAttribute(pos, vi(3 * t + 2));
        const x0 = Math.floor((Math.min(thTa.x, thTb.x, thTc.x) - G.min.x) / G.c), x1 = Math.floor((Math.max(thTa.x, thTb.x, thTc.x) - G.min.x) / G.c);
        const y0 = Math.floor((Math.min(thTa.y, thTb.y, thTc.y) - G.min.y) / G.c), y1 = Math.floor((Math.max(thTa.y, thTb.y, thTc.y) - G.min.y) / G.c);
        const z0 = Math.floor((Math.min(thTa.z, thTb.z, thTc.z) - G.min.z) / G.c), z1 = Math.floor((Math.max(thTa.z, thTb.z, thTc.z) - G.min.z) / G.c);
        for (let x = Math.max(0, x0); x <= Math.min(G.dims[0] - 1, x1); x++) for (let y = Math.max(0, y0); y <= Math.min(G.dims[1] - 1, y1); y++) for (let z = Math.max(0, z0); z <= Math.min(G.dims[2] - 1, z1); z++) {
          const key = (x * G.dims[1] + y) * G.dims[2] + z; let a = G.cells.get(key); if (!a) G.cells.set(key, a = []); a.push(t); }
        if ((t & 255) === 0 && performance.now() > deadline) return false;
      }
      G.done = true; return true;
    }
    // background slices: while the axe is in the hand (never during the flight itself)
    function colWarm(ms) {
      if (!COL.queue.length) return;
      const deadline = performance.now() + (ms || COL.budgetMs);
      try { while (COL.queue.length && performance.now() < deadline) { if (gridStep(COL.queue[0], deadline)) COL.queue.shift(); } }
      catch (e) { const g = COL.queue.shift(); if (g) COL.grids.set(g, false); console.warn('[axe] collider grid', e); }
    }
    // the nearest front-facing triangle of a big mesh on the segment from -> from + dir * far (world), via its grid
    function gridRay(o, G, from, dir, far, best) {
      const g = o.geometry, pos = g.attributes.position, idx = g.index;
      thInv.copy(o.matrixWorld).invert();
      thLa.copy(from).applyMatrix4(thInv); thLb.copy(dir).multiplyScalar(far).add(from).applyMatrix4(thInv);
      thLd.subVectors(thLb, thLa); const llen = thLd.length(); if (llen < 1e-9) return best; thLd.divideScalar(llen);
      thLray.origin.copy(thLa); thLray.direction.copy(thLd);
      const mat = Array.isArray(o.material) ? o.material[0] : o.material, cull = !mat || mat.side === T.FrontSide;
      const cx0 = Math.max(0, Math.floor((Math.min(thLa.x, thLb.x) - G.min.x) / G.c)), cx1 = Math.min(G.dims[0] - 1, Math.floor((Math.max(thLa.x, thLb.x) - G.min.x) / G.c));
      const cy0 = Math.max(0, Math.floor((Math.min(thLa.y, thLb.y) - G.min.y) / G.c)), cy1 = Math.min(G.dims[1] - 1, Math.floor((Math.max(thLa.y, thLb.y) - G.min.y) / G.c));
      const cz0 = Math.max(0, Math.floor((Math.min(thLa.z, thLb.z) - G.min.z) / G.c)), cz1 = Math.min(G.dims[2] - 1, Math.floor((Math.max(thLa.z, thLb.z) - G.min.z) / G.c));
      if (cx0 > cx1 || cy0 > cy1 || cz0 > cz1) return best;
      const stamp = ++G.stamp; const vi = k => idx ? idx.getX(k) : k;
      for (let x = cx0; x <= cx1; x++) for (let y = cy0; y <= cy1; y++) for (let z = cz0; z <= cz1; z++) {
        const a = G.cells.get((x * G.dims[1] + y) * G.dims[2] + z); if (!a) continue;
        for (let i = 0; i < a.length; i++) {
          const t = a[i]; if (G.mark[t] === stamp) continue; G.mark[t] = stamp; TH.stats.tris++;
          thTa.fromBufferAttribute(pos, vi(3 * t)); thTb.fromBufferAttribute(pos, vi(3 * t + 1)); thTc.fromBufferAttribute(pos, vi(3 * t + 2));
          if (!thLray.intersectTriangle(thTa, thTb, thTc, cull, thTp)) continue;
          thTp.applyMatrix4(o.matrixWorld); const d = thTp.distanceTo(from);
          if (d <= 0.02 || d > far || (best.o && d >= best.d)) continue;
          best.o = o; best.d = d; best.p.copy(thTp);
          thNn.subVectors(thTc, thTb).cross(thTa.sub(thTb)).normalize(); best.n.copy(thNn).applyMatrix3(thNm.getNormalMatrix(o.matrixWorld)).normalize(); best.inst = undefined;
        }
      }
      return best;
    }
    const thBest = { o: null, d: 0, p: new T.Vector3(), n: new T.Vector3(), inst: undefined };
    function surfaceRay(from, dir, far) {
      if (COL.scene !== TH.scene || !COL.list.length) gatherColliders(TH.scene);
      thRay.set(from, dir); thRay.far = far; thHits.length = 0;
      const best = thBest; best.o = null; best.d = Infinity;
      for (let i = 0; i < COL.list.length; i++) {
        const e = COL.list[i], o = e.o; if (!o.visible || !o.parent || !o.geometry || !o.geometry.attributes.position || !o.geometry.attributes.position.array) continue;
        const bs = o.isInstancedMesh ? o.boundingSphere : o.geometry.boundingSphere; if (!bs) continue;
        thSph.copy(bs).applyMatrix4(o.matrixWorld);
        // segment vs sphere: the closest point of the segment to the centre within the radius
        const tc = Math.max(0, Math.min(far, thTp.subVectors(thSph.center, from).dot(dir)));
        if (thTp.copy(dir).multiplyScalar(tc).add(from).distanceToSquared(thSph.center) > thSph.radius * thSph.radius) continue;
        TH.stats.meshTests++;
        const G = e.big ? COL.grids.get(o.geometry) : null;
        if (G && G.done) { gridRay(o, G, from, dir, far, best); continue; }
        try { o.raycast(thRay, thHits); } catch (_) {}
      }
      for (const h of thHits) if (h.face && h.distance > 0.02 && h.distance < best.d) {
        best.o = h.object; best.d = h.distance; best.p.copy(h.point); best.n.copy(h.face.normal).transformDirection(h.object.matrixWorld); best.inst = h.instanceId;
        if (h.object.isInstancedMesh && h.instanceId !== undefined && h.instanceId !== null) {   // court columns: the instance's own rotation
          h.object.getMatrixAt(h.instanceId, thIM); thIM.premultiply(h.object.matrixWorld); best.n.copy(h.face.normal).transformDirection(thIM); }
      }
      thHits.length = 0;
      if (!best.o) return null;
      const nrm = thNn.copy(best.n);
      if (nrm.dot(thRay.ray.direction) > 0) nrm.negate();   // face the thrower
      if (nrm.dot(dir) > 0) nrm.negate();
      thRayHit.point.copy(best.p); thRayHit.normal.copy(nrm); thRayHit.dist = best.d; TH.hitObj = best.o.name + (best.inst !== undefined && best.inst !== null ? '#' + best.inst : '');
      return thRayHit;
    }
    function nearTarget(x, z) { let near = false; targets.forEach(tg => { if (near || (tg.alive && !tg.alive())) return; const q = tg.position(); if (Math.hypot(q.x - x, q.z - z) < (tg.radius || 1) + 0.9) near = true; }); return near; }
    function wallNormal(x, z, out) {
      let sx = 0, sz = 0;
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, px = x + Math.sin(a) * 0.3, pz = z + Math.cos(a) * 0.3; if (!thCtx.collide(px, pz)) { sx += Math.sin(a); sz += Math.cos(a); } }
      const l = Math.hypot(sx, sz);
      return l > 1e-3 ? out.set(sx / l, 0, sz / l) : out.set(-TH.fwd.x, 0, -TH.fwd.z);
    }
    function flightStep(dt) {
      TH.t += dt;
      const steps = Math.max(1, Math.ceil(TH.v.length() * dt / 0.2)), h = dt / steps;
      for (let i = 0; i < steps; i++) {
        thA.copy(TH.p);
        TH.v.y -= (TH.deflected ? 16 : THROW.gravity) * h; TH.p.addScaledVector(TH.v, h); TH.ang += TH.spin * h;
        if (!TH.deflected && hitEnemy(thA, TH.p)) return;
        // the floor: the ground query, believed only where it does not just echo its own reference height (the interior
        // returns the reference when no support is found) and where the axe is really moving down through it
        if (thCtx && thCtx.ground && TH.v.y < 0) {
          const ref = thA.y + 0.4, gy = thCtx.ground(TH.p.x, TH.p.z, ref);
          if (Number.isFinite(gy) && Math.abs(gy - ref) > 0.02 && TH.p.y <= gy + 0.03 && thA.y >= gy - 0.03) { thB.set(TH.p.x, gy, TH.p.z); embedAt(thB, thN.set(0, 1, 0), 'ground'); return; }
        }
        // every visible mesh on the segment (walls, rails, rocks, props, floors without a query): one ray per sub-step
        if (TH.scene) {
          const seg = thB.subVectors(TH.p, thA).length();
          if (seg > 1e-4) {
            const hit = surfaceRay(thA, thC.copy(thB).divideScalar(seg), seg + 0.02); TH.stats.rays++;
            if (hit && hit.dist <= seg + 0.02) { embedAt(hit.point, hit.normal, Math.abs(hit.normal.y) > 0.7 ? 'ground' : 'wall'); return; }
          }
        }
      }
      if (TH.t < 0.06) { spinQ(TH.ang, thQ); thQ2.copy(TH.q0).slerp(thQ, TH.t / 0.06); placeAxe(TH.p, thQ2); }
      else placeAxe(TH.p, spinQ(TH.ang, thQ));
      if (TH.t > 2.6 || TH.p.distanceTo(root.position) > THROW.range + 6) startRecall(true);   // lost in the void: come home
    }
    function startRecall(auto) {
      if (TH.state !== 'flying' && TH.state !== 'embedded') return false;
      TH.prev = TH.state; TH.state = 'recalling'; TH.recallT = 0; TH.auto = !!auto;
      if (S.axRecall) S.axRecall.time = THROW.recall.start || 0;   // axe-1.2: the arm is thrown out (the clip's slow lift from the side skipped), then held until the catch
      TH.stats.recalls++; if (auto) TH.stats.auto++;
      events.emit('axe:recall', { auto: !!auto });
      return true;
    }
    function beginReturn() {
      const tg = TH.target, node = TH.node;
      thE.copy(axe.position).add(thA.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(axe.quaternion));   // pivot now
      if (TH.prev === 'embedded' && node && tg) {
        // the rip: a small cut and shove where it sat
        thD.subVectors(root.position, thE); thD.y = 0; thD.normalize();
        const info = { attack: 'axeRip', damage: THROW.ripDmg, heavy: false, point: thE.clone(), dir: thD.clone(), push: .3, time: tNow, region: TH.region, weaponVelocity: thD.clone().multiplyScalar(8), ranged: true, charge: 0 };
        let res = null; try { if (!tg.alive || tg.alive()) res = tg.onHit?.(info); } catch (e) { console.warn(e); }
        if (res) { events.emit('combat:hit', info); TH.stats.damage += res.damage || 0; }
        TH.stats.rips++; TH.hits.add(tg);
        if (fx) fx.impact('flesh', thE, thD, thD, { strength: 0.5, floor: root.position.y, decal: false });
      } else if (TH.prev === 'embedded' && fx) {
        fx.impact(TH.surface === 'ground' && !(window.PalaceInterior && PalaceInterior.ownsGround && PalaceInterior.ownsGround()) ? 'dirt' : 'stone', TH.edgeW, TH.normal, thD.copy(TH.normal), { strength: 0.35, floor: TH.edgeW.y - 0.5, decal: false });
      }
      TH.from.copy(thE); TH.q0.copy(axe.quaternion);
      handPose(thP, thQ); thP.add(thA.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(thQ));
      const d = TH.from.distanceTo(thP);
      TH.dur = clamp(d / THROW.recall.speed, THROW.recall.minT, THROW.recall.maxT);
      // the curve bows out to Sîn's right (the catching side) and a little up
      thD.subVectors(thP, TH.from); thD.y = 0; if (thD.lengthSq() < 1e-6) thD.set(0, 0, 1); thD.normalize();
      TH.side.set(-thD.z, 0, thD.x).multiplyScalar(-0.24 * d); TH.side.y = 0.1 * d;
      TH.fwd.copy(thD).negate();
      thY.set(0, 1, 0).applyQuaternion(TH.q0); TH.ang = Math.atan2(thY.dot(TH.fwd), thY.y);
      TH.spin = -THROW.spin[0] * 1.1;
      TH.node = null; TH.target = null; TH.u = 0; TH.state = 'returning';
    }
    function returnStep(dt) {
      thA.copy(TH.u ? TH.lastP : TH.from);
      TH.u = Math.min(1, TH.u + dt / TH.dur);
      const s = Math.pow(TH.u, 1.35), r = 1 - s;
      const hs = handPose(thP, thQ2); thP.add(thC.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(thQ2));
      thE.copy(TH.from).add(thP).multiplyScalar(0.5).add(TH.side);                 // control point
      thB.copy(TH.from).multiplyScalar(r * r).addScaledVector(thE, 2 * r * s).addScaledVector(thP, s * s);
      TH.ang += TH.spin * dt;
      // cut through whoever is in the way (once each)
      if (window.SinCombat && TH.u > 0) targets.forEach(tg => {
        if (TH.hits.has(tg) || !tg.volumes || (tg.alive && !tg.alive())) return;
        const vol = window.SinCombat.sweep(thA, thA, thB, thB, 0.16, tg.volumes(), thHit);
        if (!vol) return;
        TH.hits.add(tg);
        thD.subVectors(thB, thA); thD.y = 0; thD.normalize();
        const info = { attack: 'axeRecall', damage: THROW.returnDmg, heavy: false, point: thHit.clone(), dir: thD.clone(), push: .4, time: tNow, region: vol.name, weaponVelocity: thD.clone().multiplyScalar(30), ranged: true, charge: 0 };
        let res = null; try { res = tg.onHit?.(info); } catch (e) { console.warn(e); }
        if (res) { events.emit('combat:hit', info); TH.stats.damage += res.damage || 0; TH.stats.returnHits++; if (fx) { fx.impact('flesh', thHit, thD, thD, { strength: 0.7, floor: root.position.y, decal: false }); } }
      });
      spinQ(TH.ang, thQ);
      const k = sstep((TH.u - 0.72) / 0.28);                                       // last stretch: settle into the grip
      thQ.slerp(thQ2, k);
      TH.scale = TH.scale + (hs - TH.scale) * k;
      if (sstep((TH.u - 0.55) / 0.43) > 0) {   // settling into the grip: the axe node goes to the hand-socket attach transform (no jump at the catch)
        handSock.updateWorldMatrix(true, false);
        thM.compose(thE.fromArray(ATT.hand.translation), thQ2.fromArray(ATT.hand.rotation), thS.set(1, 1, 1));
        thM2.multiplyMatrices(handSock.matrixWorld, thM).decompose(thE, thQ2, thS);
        thE.add(thA.copy(thCM).multiplyScalar(TH.scale).applyQuaternion(thQ2));   // the grip's spin pivot
        thB.lerp(thE, k); thQ.slerp(thQ2, k);
      }
      placeAxe(thB, thQ); TH.lastP.copy(thB);
      if (TH.u >= 1) catchAxe();
    }
    function catchAxe() {
      seat('hand'); weapon.state = 'Equipped'; weapon.queued = null;
      TH.state = 'none'; TH.recoil = 0; TH.freeze = THROW.hitstop.catch;
      TH.recoilDir.copy(TH.fwd);
      TH.stats.catches++;
      if (fx) fx.impulse(0.5);   // axe-1.2: sharp, aggressive shake on the catch frame (reference)
      vib(26);
      events.emit('axe:catch', {});
    }
    function snapHome() {   // zone change / reset: the axe is simply back in the hand
      if (TH.state === 'none' && !TH.anim) return;
      TH.anim = null; TH.state = 'none'; TH.node = TH.target = null; TH.recallW = 0; if (S.axRecall) S.axRecall.a = 0; if (S.axThrow) S.axThrow.u = 0;
      if (weapon.seat === 'thrown') { seat('hand'); weapon.state = 'Equipped'; }
    }
    // pre-pose: throw clip time (charge hold), recall clip time, layer weights
    function throwPre(dt, held) {
      if (TH.freeze > 0) { TH.freeze = Math.max(0, TH.freeze - dt); dt = 0; }
      const A = TH.anim, st = S.axThrow;
      if (A && (combat.react || combat.dodge || dead || jump || combat.act) && !A.released) TH.anim = null;   // interrupted before the release: the axe stays in hand
      if (TH.anim) {
        A.t += dt;
        if (A.charging) {
          A.charge = Math.min(1, A.charge + dt / THROW.chargeFull);
          if (!held) { A.charging = false; TH.heavy = A.charge >= 0.3; }
        } else {
          if (!A.checked && st.time >= THROW.chargeAt) { A.checked = true; if (held) { A.charging = true; st.time = THROW.chargeAt; } }
          if (!A.charging) st.time += dt * rateAt(THROW, st.time);
        }
        if (A.released && (st.time >= THROW.end || (A.moving && st.time >= THROW.moveCancel))) TH.anim = null;
      }
      if (st) {
        // once the axe is back in the hand after the throw, the follow-through (which opens the fingers) fades out at once,
        // so the armed idle grip closes the hand around the haft again
        const caught = TH.anim && TH.anim.released && weapon.seat === 'hand';
        const want = TH.anim && !caught ? 1 : 0;
        st.u += (want - st.u) * damp(caught ? 14 : want ? 22 : 11, dt || 1e-3); if (st.u < 1e-3) st.u = 0;
        if (caught) TH.anim = null;
      }
      const R = S.axRecall;
      if (R) {
        // the right-arm layer also drives the right fingers: after the catch it must let go of them at once, or the open
        // reaching hand stays open around the haft
        const want = TH.state === 'recalling' || TH.state === 'returning' ? 1 : 0;
        if (want && TH.state !== 'none') R.time = Math.min(THROW.recall.extended, R.time + dt * THROW.recall.rate);
        TH.recallW += (want - TH.recallW) * damp(want ? 20 : TH.state === 'none' && weapon.seat === 'hand' ? 24 : 7, dt || 1e-3); if (TH.recallW < 1e-3) TH.recallW = 0;
        R.a = TH.recallW;
      }
      if (TH.state === 'recalling') { TH.recallT += dt; if (TH.recallT >= THROW.recall.rip) beginReturn(); }
    }
    // post-pose (after the mixer and the hip / flinch layers): breathing while the charge is held, the catch recoil
    // (axe-1.1: no extra chest turn any more, the clip carries the whole, capped, turn)
    // ---- axe-1.2 lower body: hip dip / weight shift / left-foot step (throw) and the knee dip (catch). The pelvis goes down
    // and forward, then each leg is solved back (two-bone IK) onto its planted foot (the left one stepped forward and set
    // down again), foot orientation kept. Nothing when moving, airborne, reacting or dodging.
    const lb = { legs: [['thigh_l', 'calf_l', 'foot_l'], ['thigh_r', 'calf_r', 'foot_r']].map(([a, b, c]) => ({ up: model.getObjectByName(a), low: model.getObjectByName(b), hand: model.getObjectByName(c) })),
      pelvis: model.getObjectByName('pelvis'), set: new T.Vector3(), off: new T.Vector3(), has: false, P: [new T.Vector3(), new T.Vector3()], Q: [new T.Quaternion(), new T.Quaternion()], v: new T.Vector3(), w: new T.Vector3(), q: new T.Quaternion(), f: new T.Vector3(), ref: [null, null] };
    const lbWant = { drop: 0, fwd: 0, step: 0, lift: 0 };
    const lbOk = lb.pelvis && lb.pelvis.parent && lb.legs.every(l => l.up && l.low && l.hand);
    function lowerBody() {
      if (!lbOk) return;
      if (lb.has && lb.pelvis.position.equals(lb.set)) lb.pelvis.position.sub(lb.off);   // not re-keyed by the mixer this frame
      lb.has = false;
      const W = lbWant; const any = W.drop > 1e-4 || Math.abs(W.fwd) > 1e-4 || W.step > 1e-4 || W.lift > 1e-4;
      const L = lb.legs;
      if (!any || jump || dead || combat.react || combat.dodge) {
        // remember the standing ankle heights over the root (the throw's follow-through clip sinks the feet ~2 cm; the IK keeps them up)
        if (!any && !jump && !dead) { model.getWorldPosition(lb.v); for (let i = 0; i < 2; i++) { const y = L[i].hand.getWorldPosition(lb.P[i]).y - lb.v.y; lb.ref[i] = lb.ref[i] == null ? y : Math.min(y, lb.ref[i] + 0.0015); } }   // follows the planted (lowest) height, rises slowly
        W.drop = W.fwd = W.step = W.lift = 0; return;
      }
      lb.pelvis.updateMatrixWorld(true);
      const rootY = model.getWorldPosition(lb.v).y;
      L[0].hand.getWorldPosition(lb.P[0]); L[1].hand.getWorldPosition(lb.P[1]);
      for (let i = 0; i < 2; i++) if (lb.ref[i] != null) lb.P[i].y = Math.max(lb.P[i].y, rootY + lb.ref[i] - 0.004);
      lb.pelvis.getWorldPosition(lb.v);
      const hip = Math.max(0.05, lb.v.y - Math.min(lb.P[0].y, lb.P[1].y));
      lb.f.set(Math.sin(facing), 0, Math.cos(facing));
      for (let i = 0; i < 2; i++) L[i].hand.getWorldQuaternion(lb.Q[i]);
      lb.P[0].addScaledVector(lb.f, W.step * hip); lb.P[0].y += W.lift * hip;
      lb.w.copy(lb.v); lb.w.y -= W.drop * hip; lb.w.addScaledVector(lb.f, W.fwd * hip);
      const p0 = lb.pelvis.position.clone(); lb.pelvis.parent.worldToLocal(lb.w); lb.pelvis.position.copy(lb.w); lb.off.subVectors(lb.w, p0); lb.set.copy(lb.w); lb.has = true;
      lb.pelvis.updateMatrixWorld(true);
      for (let i = 0; i < 2; i++) {
        twoBoneTo(L[i], lb.P[i]);
        L[i].hand.parent.getWorldQuaternion(lb.q).invert(); L[i].hand.quaternion.copy(lb.q.multiply(lb.Q[i])); L[i].hand.updateMatrixWorld(true);
      }
      W.drop = W.fwd = W.step = W.lift = 0;
    }
    function throwBones(dt) {
      const st = S.axThrow;
      const A = TH.anim;
      if (A && st && st.u > 1e-3 && !A.moving && !A.charging) {
        const c = st.time, SP = THROW.step, sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
        const out = sm(0.22, 0.44, c), back = sm(0.78, 0.96, c);
        lbWant.drop += SP.dip * sm(0.28, 0.5, c) * (1 - sm(0.62, 0.96, c)) * st.u;
        lbWant.fwd += SP.fwd * sm(0.28, 0.5, c) * (1 - sm(0.66, 0.96, c)) * st.u;
        lbWant.step += SP.len * out * (1 - back) * st.u;
        lbWant.lift += SP.lift * (Math.sin(Math.PI * out) + Math.sin(Math.PI * back)) * st.u;
      }
      if (A && A.charging) A.breath = (A.breath || 0) + dt; else if (A) A.breath = 0;
      if (st && st.u > 1e-3 && A && A.charging) {
        const fxw = Math.sin(facing), fzw = Math.cos(facing);
        thX.set(fzw, 0, -fxw).negate();                 // body right: a slow chest rise (pitch back) and the collar bones lifting
        const b = Math.sin(A.breath * 2 * Math.PI * THROW.breath.hz) * THROW.breath.amp * Math.min(1, A.breath / 0.4) * st.u;
        bonePush(thBones.chest, thX, -b);
        if (thBones.neck) bonePush(thBones.neck, thX, b * 0.8);
      }
      if (TH.recoil < THROW.catchRecoil) {
        if (TH.freeze <= 0) TH.recoil += dt;
        const t = TH.recoil, k = Math.sin(Math.min(1, t / 0.04) * Math.PI / 2) * Math.exp(-t / 0.1);
        const fxw = Math.sin(facing), fzw = Math.cos(facing);
        thX.set(fzw, 0, -fxw).negate();    // body right
        // axe-1.2 (reference): the hand / arm snap back, the elbow bends sharply and drops back past the torso, the upper body
        // is pushed back and twists right, the knees dip; then straight back to ready (the layers fade), no flourish
        bonePush(thBones.chest, thX, 0.11 * k);           // pushed back
        bonePush(thBones.chest, TH_UP, -0.14 * k);        // twist right
        bonePush(thBones.up, TH_UP, -0.40 * k);
        bonePush(thBones.up, thX, -0.38 * k);             // elbow down / back past the torso
        bonePush(thBones.low, thX, 0.85 * k);             // sharp elbow bend
        bonePush(thBones.hand, thX, 0.45 * k);
        const kd = Math.min(1, t / 0.05) * Math.exp(-Math.max(0, t - 0.05) / 0.12);
        lbWant.drop += THROW.catchDip * kd;
      }
    }
    // post-IK: the thrown axe's pose (needs the final hand for the return)
    function throwPost(dt, ctx) {
      thCtx = ctx;
      const t0 = performance.now();
      throwPostInner(dt);
      if (fx) fx.update(dt);
      TH.ms += (performance.now() - t0 - TH.ms) * 0.05;
    }
    function throwPostInner(dt) {
      if (TH.anim && !TH.anim.released && S.axThrow.time >= THROW.release) releaseAxe();
      if (TH.state === 'none') {
        // axe in hand: keep the collider list current (every 5 s) and build the big meshes' triangle grids in small slices
        if (!TH.anim) { const sc = topScene(); if (sc && COL.scene !== sc && fx && COL.gl) { fx.attach(sc); fx.warm(COL.gl[0], COL.gl[1]); }   // a new scene: its own light setup, compile again
          if (sc && (COL.scene !== sc || tNow - COL.at > 8)) gatherColliders(sc); colWarm(); }
        return;
      }
      const sc = topScene();
      if (!sc || sc !== TH.scene) { snapHome(); return; }
      const fdt = TH.freeze > 0 ? 0 : dt;
      if (TH.queueWarm !== false && COL.queue.length) colWarm(COL.flightMs);   // geometry that appeared since the last idle pass: a small slice per frame
      if (TH.state === 'flying') flightStep(fdt);
      else if (TH.state === 'embedded') {
        if (TH.node) {
          if (!thInScene(TH.node)) { startRecall(true); }
          else { TH.node.updateWorldMatrix(true, false); thM.multiplyMatrices(TH.node.matrixWorld, TH.offset).decompose(axe.position, axe.quaternion, axe.scale); axe.updateMatrixWorld(true); }
        } else poseEmbedded(fdt);
        if (TH.state === 'embedded') {
          thE.copy(axe.position); const far = Math.hypot(thE.x - root.position.x, thE.z - root.position.z);
          TH.dist = far;
          if (far > THROW.autoRecall) startRecall(true);
        }
      } else if (TH.state === 'returning') returnStep(dt);
    }
    if (fx) { const sc0 = topScene(); if (sc0) fx.attach(sc0); }

    // ================================================================== action layer
    function beginAction(obj, inDur) {
      if (action.cur) action.fading.push({ st: action.cur.st, w: action.cur.w, dur: inDur, adv: action.cur.adv });
      obj.w = 0; obj.inDur = Math.max(1e-3, inDur); action.cur = obj;
      for (const f of action.fading) if (f.st === obj.st) f.w = 0;     // same clip restarting: no double weight
    }
    function endAction(outDur) {
      const c = action.cur; if (!c) return;
      action.fading.push({ st: c.st, w: c.w, dur: Math.max(1e-3, outDur), adv: c.adv });
      action.cur = null;
    }
    function actionWeights(dt) {
      if (action.cur) action.cur.w = Math.min(1, action.cur.w + dt / action.cur.inDur);
      for (let i = action.fading.length - 1; i >= 0; i--) {
        const f = action.fading[i]; f.w -= dt / f.dur;
        if (f.adv) f.st.time = Math.min(f.st.dur - 1e-4, f.st.time + dt);      // a fading clip keeps playing, never freezes
        if (f.w <= 0) action.fading.splice(i, 1);
      }
    }

    // ================================================================== CombatController
    function startAttack(key, inDir) {
      const authored = AXE_ATTACKS[key] || UNARMED[key];
      const A = authored ? { blendIn: .075, push: authored.heavy ? .74 : .48,
        wind: authored.act[0], move: authored.cancel, ...authored } : ATTACKS[key];
      const s = S[A.clip || key];
      const continuing = combat.act?.st === s && key.startsWith('triple');
      let yaw = inDir ? Math.atan2(inDir.x, inDir.z) : null, realign = false;
      const opponentTarget = opponent?.aim();
      let target = opponentTarget;
      if (!target && A.pivot) {
        // Side-on cleaves need a bearing even for passive or environmental
        // targets. This only aligns the stance; the sweep still decides hits.
        let nearest = 2.1;
        for (const candidate of targets) {
          if (candidate.alive && !candidate.alive()) continue;
          const point = candidate.position();
          if (!point) continue;
          const dx = point.x - root.position.x, dz = point.z - root.position.z;
          const distance = Math.hypot(dx, dz);
          if (distance > nearest || Math.abs(point.y - root.position.y) > 1.4 ||
            Math.abs(wrapA(Math.atan2(dx, dz) - (yaw ?? facing))) > .95) continue;
          nearest = distance;
          target = point;
        }
      }
      let aimDir = null;
      if (A.aim != null) {
        // fists and feet: the string keeps one line of attack (the target, the stick, or the line it started on)
        let near = 3.2;
        for (const candidate of targets) {
          if (candidate.alive && !candidate.alive()) continue;
          const point = candidate.position(); if (!point) continue;
          const dx = point.x - root.position.x, dz = point.z - root.position.z, d = Math.hypot(dx, dz);
          const base = yaw ?? (combat.act?.aimDir ?? facing);
          if (d > near || Math.abs(wrapA(Math.atan2(dx, dz) - base)) > 1.2) continue;
          near = d; aimDir = Math.atan2(dx, dz);
        }
        if (aimDir == null) aimDir = yaw ?? (combat.act?.aimDir ?? (tNow - (combat.recent?.t ?? -9) < COMBO.grace ? combat.recentAim ?? facing : facing));
        yaw = aimDir - A.aim * Math.PI / 180;
        target = null;
      }
      if (target) {
        const tx = target.x - root.position.x, tz = target.z - root.position.z;
        const bearing = Math.atan2(tx, tz), base = yaw ?? facing;
        const delta = wrapA(bearing - base);
        if (Math.hypot(tx, tz) < 5 && Math.abs(delta) < 1.05) yaw = base + clamp(delta, -.65, .65);
        if (A.pivot && Math.hypot(tx, tz) < 5) yaw = bearing + A.pivot;
        // out of a side-on cleave the next cut squares up to the target again, through its anticipation
        else if (combat.act?.A.pivot && Math.hypot(tx, tz) < 5) { yaw = bearing; realign = true; }
      }
      const chain = !!combat.act, prevA = combat.act?.A;
      if (combat.dodge) { combat.dodge = null; combat.iframes = false; }
      if (!continuing) s.time = A.from || 0;
      s.prev = s.time;
      // step-in toward the target, along the attack's own facing
      let warp = null;
      if (opponentTarget && WARP[key]) {
        const tx = opponentTarget.x - root.position.x, tz = opponentTarget.z - root.position.z, d = Math.hypot(tx, tz);
        const need = clamp(d - WARP[key].reach, 0, WARP[key].step);
        if (need > 0.02 && d < 4.5) warp = { x: tx / d * need, z: tz / d * need, done: 0, from: A.from || 0, to: A.act[0] };
      }
      const riposte = tNow < (combat.counterUntil || 0);                  // first cut after a perfect parry
      combat.counterUntil = 0;
      // travelling attacks: the target in front the authored root motion must not carry the hero through
      let stop = null;
      if (lib[s.key + 'Motion']) {
        let best = 7;
        const fy = yaw ?? facing;
        for (const candidate of targets) {
          if (candidate.alive && !candidate.alive()) continue;
          const point = candidate.position(); if (!point) continue;
          const dx = point.x - root.position.x, dz = point.z - root.position.z, d = Math.hypot(dx, dz);
          const off = wrapA(Math.atan2(dx, dz) - fy), ahead = d * Math.cos(off), side = Math.abs(d * Math.sin(off));
          const radius = candidate.radius || .4;
          if (ahead <= 0 || ahead > best || side > radius + .7) continue;       // only a target on the travel line
          best = ahead; stop = { p: point, reach: radius + (A.stopAt ?? (A.limb ? .55 : 1.05)) };
        }
      }
      combat.act = { key, A, st: s, queued: null, impactFired: false, landFired: false, yaw, started: tNow, sampleTime: s.time, stop,
        aimDir, charge: 0, chargeT: 0, chargeDone: !A.charge, chargeHeld: !!(A.charge && input?.st.held.heavy), counter: riposte, warp, realign };
      if (riposte) events.emit('combat:counter', { key, parry: true });
      if (A.finisher) events.emit('combat:finisher', { key, kind: A.finisher, phase: 'start' });
      if (!continuing) beginAction({ kind: 'attack', st: s, adv: true }, chain ? Math.max(XF.chain, A.chainIn || 0, prevA?.chainIn || 0) : A.blendIn);
      combat.hits.clear();
      events.emit('combat:attack', { key });
    }
    function openingAttack(kind, running, moving) {
      if (weapon.state === 'Holstered' && kind === 'heavy' && moving && S.uJumpKnee) return 'uJumpKnee';   // bare-handed, on the move: the flying knee
      if (weapon.state === 'Holstered' && S[UNARMED_OPEN[kind]]) return UNARMED_OPEN[kind];   // fists and feet, the axe stays on the back
      if (tNow < (combat.counterUntil || 0) && S.parryCut) return 'parryCut';
      // heavy: standing = the raised overhead cleave (chargeable); moving = the dash attack; sprinting = the leap slam
      if (kind === 'heavy' && running && S.mRunJump) return 'mRunJump';   // sprint H: the running leap attack
      if (kind === 'light' && running && S.mLunge) return 'mLunge';       // sprint L: the lunging cut
      if (kind === 'heavy' && running && S.runSlam) return 'runSlam';
      if (kind === 'heavy' && moving && S.charge) return 'charge';
      if (kind === 'light' && running && S.riseSlash) return 'riseSlash';
      return kind === 'light' ? COMBO.light[0] : COMBO.heavy;
    }
    function nextAttack(kind, act) {
      const branch = AXE_GRAPH[act?.key]?.[kind] || UNARMED_GRAPH[act?.key]?.[kind];
      if (branch && S[(AXE_ATTACKS[branch] || UNARMED[branch] || ATTACKS[branch] || {}).clip || branch]) return branch;
      if (UNARMED[act?.key]) return null;
      if (kind === 'heavy') return act && COMBO.light.indexOf(act.key) >= 0 && act.key !== 'finH' ? COMBO.heavyAfterLight : null;
      if (!act) return null;
      const i = COMBO.light.indexOf(act.key); return i >= 0 && i < COMBO.light.length - 1 ? COMBO.light[i + 1] : null;
    }
    function updateAxeSamples(reset) {
      axeHeadPrev.copy(axeHead); axeMidPrev.copy(axeMid);
      axeHead.copy(HEAD_LOCAL).applyMatrix4(axe.matrixWorld); axeMid.copy(MID_LOCAL).applyMatrix4(axe.matrixWorld);
      if (reset) { axeHeadPrev.copy(axeHead); axeMidPrev.copy(axeMid); }
      for (const k in limbs) for (const point of limbs[k]) {
        point.previous.copy(point.current);
        point.node.getWorldPosition(point.current);
        if (reset) point.previous.copy(point.current);
      }
      for (const point of edge) {
        point.previous.copy(point.current);
        point.current.copy(point.local).applyMatrix4(axe.matrixWorld);
        if (reset) point.previous.copy(point.current);
      }
    }
    // swept test: blade segment (mid -> head) between two frames against each target's vertical capsule
    const segA = new T.Vector3(), segB = new T.Vector3();
    const [blade0, blade1, blade2, blade3, bladeVelocity] = Array.from({ length: 5 }, () => new T.Vector3());
    function sweepHits(act) {
      const A = act.A, t = act.st.time;
      const previous = act.sampleTime ?? t;
      act.sampleTime = t;
      if (t < A.act[0] || (t > A.act[1] && previous >= A.act[1])) return;
      const limb = A.limb ? limbs[A.limb] : A.foot ? kick : null;
      const contacts = limb || edge;
      const tip = limb ? limb[1].current : axeHead;
      const oldTip = limb ? limb[1].previous : axeHeadPrev;
      const speed = tip.distanceTo(oldTip) / Math.max(1e-3, lastDt);
      if (speed < 2.2) return;                                              // a resting / slow axe does not wound
      targets.forEach(tg => {
        if (combat.hits.has(tg) || (tg.alive && !tg.alive())) return;
        if (tg.volumes && window.SinCombat) {
          const span = t - previous || 1;
          const start = clamp((A.act[0] - previous) / span, 0, 1);
          const end = clamp((A.act[1] - previous) / span, 0, 1);
          const volumes = tg.volumes();
          let hit = null;
          for (let i = 0; i < contacts.length - 1 && !hit; i++) {
            const a = contacts[i], b = contacts[i + 1];
            blade0.lerpVectors(a.previous, a.current, start);
            blade1.lerpVectors(b.previous, b.current, start);
            blade2.lerpVectors(a.previous, a.current, end);
            blade3.lerpVectors(b.previous, b.current, end);
            hit = window.SinCombat.sweep(blade0, blade1, blade2, blade3, limb ? .105 : .085, volumes, segA);
          }
          if (hit && (!tg.validate || tg.validate(segA))) {
            combat.hits.add(tg);
            const dir = segB.copy(tg.position()).sub(root.position);
            dir.y = 0;
            dir.normalize();
            const info = { attack: act.key, damage: A.dmg, heavy: !!A.heavy, point: segA,
              dir, push: A.push, time: t, region: hit.name, weaponVelocity: bladeVelocity.subVectors(tip, oldTip).divideScalar(lastDt), foot: !!A.foot || /^f/.test(A.limb || ''), unarmed: !!A.limb,
              charge: act.charge, counter: act.counter, rage: rage.active };
            const result = tg.onHit?.(info);
            if (result) {
              combat.hitstop = A.heavy ? .075 : .035;
              events.emit('combat:hit', info);
            }
          }
          return;
        }
        if (t > A.act[1]) return;
        const p = tg.position(), r = (tg.radius || 0.4) + 0.12, h0 = p.y + 0.1, h1 = p.y + (tg.height || 1.8);
        for (let i = 0; i <= 4; i++) {
          const u = i / 4;
          segA.lerpVectors(limb ? limb[0].previous : axeMidPrev, oldTip, u);
          segB.lerpVectors(limb ? limb[0].current : axeMid, tip, u);
          for (let j = 0; j <= 3; j++) {
            const x = segA.x + (segB.x - segA.x) * j / 3, y = segA.y + (segB.y - segA.y) * j / 3, z = segA.z + (segB.z - segA.z) * j / 3;
            if (y < h0 || y > h1) continue;
            const dx = x - p.x, dz = z - p.z;
            if (dx * dx + dz * dz <= r * r) {
              combat.hits.add(tg);
              const dirx = p.x - root.position.x, dirz = p.z - root.position.z, l = Math.hypot(dirx, dirz) || 1;
              const info = { attack: act.key, damage: A.dmg, heavy: !!A.heavy, point: new T.Vector3(x, y, z), dir: new T.Vector3(dirx / l, 0, dirz / l), push: A.push, time: t };
              try { tg.onHit && tg.onHit(info); } catch (e) { console.warn(e); }
              combat.hitstop = A.heavy ? 0.075 : 0.045;
              events.emit('combat:hit', info);
              return;
            }
          }
        }
      });
    }
    // the side the current evade travels to (world), for a double-tap roll with the stick released
    function rollDirOf(D) { const sx = D.key === 'sideL' ? 1 : -1; return new T.Vector3(sx * Math.cos(facing), 0, -sx * Math.sin(facing)); }
    function startDodge(direction, runInput, roll) {
      combat.act = null; combat.recent = null;
      const x = direction ? direction.x * Math.cos(facing) - direction.z * Math.sin(facing) : 0;
      const z = direction ? direction.x * Math.sin(facing) + direction.z * Math.cos(facing) : 0;
      // no stick or stick back: the quick back-step evade (1.4 m); any other stick direction: the combat roll toward it
      // (the body turns into the roll). Dodge_Left / Dodge_Right are 0.6 m weight shifts that do not leave a blow's path.
      // stick to a side: the quick side evade (derived from Dodge_Left/Right, ~1 m in 0.45 s, GoW's single-tap evade);
      // a second tap during it, or a forward / diagonal-forward stick: the combat roll
      const back = !direction || z < -.35 && Math.abs(x) < -z * 1.2;
      const side = !roll && direction && Math.abs(x) > Math.abs(z) * .8 && S.sideL && S.sideR;
      const fwd = !roll && direction && z > .5 && Math.abs(x) < z * .8 && S.evadeFwd;
      const hop = direction && back && S.hopBack;                    // a deliberate back stick: the long back-step
      const key = runInput && direction && S.rollRun && !back ? 'rollRun' : hop ? 'hopBack' : back ? 'evadeBack' : side ? (x > 0 ? 'sideL' : 'sideR') : fwd ? 'evadeFwd' : S.evadeRoll ? 'evadeRoll' : x > Math.abs(z) ? 'sideL' : -x > Math.abs(z) ? 'sideR' : 'evadeBack';
      const enhanced = S[key];
      const legacy = x < -.25 ? 'dodgeM' : 'dodge';
      const st = enhanced || S[legacy];
      const spec = enhanced ? { from: 0, to: st.dur, ...ENHANCED_DODGE[key] } : DODGE;
      const yaw = direction && (key === 'evadeRoll' || key === 'rollRun' || key === 'evadeFwd' || !enhanced && opponent)
        ? wrapA(Math.atan2(direction.x, direction.z) + (enhanced ? 0 : Math.PI)) : facing;
      facing = yaw;
      st.time = spec.from; st.prev = st.time;
      combat.dodge = { st, spec, curve: enhanced ? lib[key + 'Motion'] : motion.root[legacy], yaw, key };
      beginAction({ kind: 'dodge', st, adv: true }, enhanced ? 0.08 : DODGE.blendIn);
      events.emit('combat:dodge');
    }
    // light hit: procedural additive flinch (see FLINCH); medium: the first stumble of `fall`; heavy: knockdown + get-up
    const flinch = { t: 9, axis: new T.Vector3(), dir: new T.Vector3(), amp: 0 };
    const TWIST_PELVIS = model.getObjectByName('pelvis'), TWIST_SPINE = HIP_TWIST.counter.map(([n, w]) => [model.getObjectByName(n), w]).filter(b => b[0]);
    const twQ = new T.Quaternion(), twP = new T.Quaternion(), twW = new T.Quaternion(), twUp = new T.Vector3(0, 1, 0);
    function yawBone(bone, a) {
      bone.getWorldQuaternion(twW); twQ.setFromAxisAngle(twUp, a).multiply(twW);
      bone.parent.getWorldQuaternion(twP).invert(); bone.quaternion.copy(twP.multiply(twQ)); bone.updateMatrixWorld(true);
    }
    function applyHipTwist() {
      const a = loco.twist * clamp(loco.w.walk, 0, 1);
      if (Math.abs(a) < 1e-3 || !TWIST_PELVIS) return;
      yawBone(TWIST_PELVIS, a);
      for (const [b, w] of TWIST_SPINE) yawBone(b, -a * w);
    }
    const FLINCH_BONES = [['spine_01', .22], ['spine_02', .3], ['spine_03', .26], ['neck_01', .12], ['head', .1]].map(([n, w]) => [model.getObjectByName(n), w]).filter(b => b[0]);
    const flinchQ = new T.Quaternion(), flinchP = new T.Quaternion(), flinchA = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
    function applyFlinch() {
      if (flinch.t >= FLINCH.time) return;
      const t = flinch.t, e = Math.sin(Math.min(1, t / 0.06) * Math.PI / 2) * Math.exp(-Math.max(0, t - 0.06) * 8.5) * (1 - sstep((t - FLINCH.time + .08) / .08));
      for (const [bone, w] of FLINCH_BONES) {
        bone.parent.getWorldQuaternion(flinchP).invert();
        flinchA.copy(flinch.axis).applyQuaternion(flinchP);
        bone.quaternion.premultiply(flinchQ.setFromAxisAngle(flinchA, flinch.amp * w * e));
        bone.updateMatrixWorld(true);
      }
    }
    function startReaction(key, { yaw = facing, rate = 1, hold = 0, heavy = true, blend = .05 } = {}) {
      const st = S[key];
      st.time = st.prev = 0;
      combat.react = { st, curve: lib[key + 'Motion'], yaw, rate, hold, heavy, end: st.dur };
      beginAction({ kind: 'react', st, adv: false }, blend);
    }

    function hitReaction(info, full) {
      if (dead || combat.iframes || (combat.react && [S.down, S.rise].includes(combat.react.st))) return false;
      // a full move (whirlwind, leaping cleave) has hyper armour: a light or medium blow only bends the spine
      if (!full && info && (rage.active ? true : !info.heavy && combat.act?.A.full)) {   // rage: every blow only bends the spine
        flinch.dir.set(info.dir ? info.dir.x : -Math.sin(facing), 0, info.dir ? info.dir.z : -Math.cos(facing)).normalize();
        flinch.axis.crossVectors(UP, flinch.dir).normalize(); flinch.amp = FLINCH.amp * .6 * (info.strength || 1); flinch.t = 0;
        events.emit('hero:hit', { ...info, light: true, armored: true });
        return true;
      }
      cancelJump();
      if (!full && info && !info.heavy && weapon.state === 'Equipped') {
        const source = info.dir ? Math.atan2(-info.dir.x, -info.dir.z) : facing;
        const side = HIT_SIDES[(Math.round(wrapA(source - facing) / (Math.PI / 2)) + 4) % 4];
        const key = (info.medium ? 'Heavy' : 'Light') + side;
        // These clips contain the full pose. They replace the base animation
        // for the reaction, using the existing action blend.
        if (S[key]) {
          if (combat.react && (!info.medium || combat.react.st.key.startsWith('Heavy'))) return false;
          combat.act = combat.dodge = combat.pending = combat.recent = null;
          flinch.t = 9;
          startReaction(key, { heavy: false, blend: .035 });
          events.emit('hero:hit', { ...info, light: !info.medium });
          return true;
        }
      }
      if (!full && info && !info.heavy && !info.medium) {
        // the blow bends the upper body along its travel; an attack in progress is interrupted on the contact frame
        flinch.dir.set(info.dir ? info.dir.x : -Math.sin(facing), 0, info.dir ? info.dir.z : -Math.cos(facing)).normalize();
        flinch.axis.crossVectors(UP, flinch.dir).normalize();
        flinch.amp = FLINCH.amp * (info.strength || 1);
        flinch.t = 0;
        if (combat.act || combat.dodge) { combat.act = null; combat.dodge = null; endAction(0.1); }
        combat.stun = tNow + FLINCH.lock;
        combat.recent = null;
        events.emit('hero:hit', { ...info, light: true });
        return true;
      }
      combat.act = null; combat.dodge = null;
      const heavy = !!info?.heavy;
      if (heavy && S.down && S.rise) {
        const yaw = info.dir ? Math.atan2(-info.dir.x, -info.dir.z) : facing;
        startReaction('down', { yaw, hold: .18 });
        events.emit('hero:hit', info);
        return true;
      }
      const s = heavy ? S.knock : S.stagger;
      if (info && info.dir) facing = Math.atan2(-info.dir.x, -info.dir.z);       // face the blow; the clip carries the stumble
      s.time = 0; s.prev = 0;
      combat.react = { st: s, heavy, end: heavy ? s.dur - 0.05 : STAGGER.to, curve: heavy ? motion.root.knock : motion.root.stagger, yaw: facing };
      beginAction({ kind: 'react', st: s, adv: true }, 0.05);
      events.emit('hero:hit', info || {});
      return true;
    }

    function cancelJump() {
      if (!jump) return;
      jump = null;
      endAction(.08);
    }

    function resetCombat() {
      cancelJump();
      dead = false;
      combat.act = combat.dodge = combat.react = combat.pending = null; relax = null; relaxT = 0;
      combat.iframes = combat.blocking = guardHeld = false;
      combat.stun = 0; combat.recent = null; combat.counterUntil = 0; flinch.t = 9;
      if (rage.active || rage.activating) events.emit('hero:rage', { phase: 'end' });
      rage.meter = 0; rage.active = rage.activating = false;
      guardSince = -Infinity;
      guardRecoil = 0; guardPose = null; combat.block = 0; guardTravel = 0;
      for (const state of guardParts) state.u = 0;
      combat.hitstop = 0;
      combat.hits.clear();
      action.cur = null;
      action.fading.length = 0;
      hasLast = false;
      snapHome();
    }
    function die(direction) {
      if (dead) return;
      cancelJump();
      combat.iframes = false;
      if (S.deathFall && S.deathCollapse) {
        const front = !direction || direction.x * Math.sin(facing) + direction.z * Math.cos(facing) <= 0;
        const key = front ? 'deathFall' : 'deathCollapse';
        combat.act = combat.dodge = null;
        flinch.t = 9;
        startReaction(key);
      } else {
        hitReaction({ dir: direction, heavy: false }, true);
      }
      dead = true;
      combat.pending = null;
      combat.blocking = false;
      weapon.queued = null;
    }

    // ================================================================== push (door cinematics) — same contract as before
    function startPush(opts) {
      if (push.mode) return false;
      const skip = opts && opts.skipEnter;
      combat.act = null; combat.dodge = null; combat.react = null; combat.iframes = false;
      endAction(0.12);
      combat.blocking = false; forceHolster();
      push.scale = (opts && opts.timeScale) || 0.52;
      push.w = 0; push.blend = 0;
      if (skip) { S.push.time = (opts && opts.startFrac ? S.push.dur * opts.startFrac : 0); push.mode = 'play'; }
      else { S.pushEnter.time = 0; S.push.time = 0; push.mode = 'enter'; }
      return true;
    }
    function releasePush() { if (push.mode && push.mode !== 'out') push.mode = 'out'; }
    function pushState() {
      if (!push.mode) return null;
      const s = push.mode === 'enter' ? S.pushEnter : S.push;
      return { mode: push.mode, time: s.time, duration: s.dur, weight: push.w, name: s.clip.name };
    }
    function pushStep(dt) {   // timing contract shared with the door modules (unchanged)
      if (!push.mode) return false;
      const f = damp(push.mode === 'out' ? 12.5 : 6.25, dt);
      push.w += ((push.mode === 'out' ? 0 : 1) - push.w) * f;
      if (push.mode === 'enter') {
        S.pushEnter.time = Math.min(S.pushEnter.dur, S.pushEnter.time + dt * 0.62);
        if (S.pushEnter.time >= S.pushEnter.dur - 0.02) { push.mode = 'blend'; push.blend = 1; S.push.time = 0; }
      } else if (push.mode === 'blend') {
        S.push.time += dt * push.scale; push.blend = Math.max(0, push.blend - dt / 0.28); if (push.blend <= 0) push.mode = 'play';
      } else if (push.mode === 'play') {
        S.push.time = Math.min(S.push.dur, S.push.time + dt * push.scale);
      }
      if (push.mode === 'out' && push.w < 0.02) { push.mode = null; push.w = 0; return false; }
      return true;
    }

    // ================================================================== LocomotionController
    // normalized phase of a locomotion clip (0 = left-foot contact)
    const phaseOf = k => k === 'walk' && DW ? loco.ph : ((S[k].time - G[k].ph0) / G[k].cycle % 1 + 1) % 1;
    const timeAt = (k, ph) => G[k].ph0 + ((ph % 1) + 1) % 1 * G[k].cycle;
    function xfDur(from, to) {
      const mv = k => k === 'walk' || k === 'run';
      if (!mv(from) && !mv(to)) return XF.idleSwap;
      if (!mv(from)) return to === 'walk' ? XF.idleWalk : XF.idleRun;
      if (!mv(to)) return from === 'walk' ? XF.walkIdle : XF.runIdle;
      return from === 'walk' ? XF.walkRun : XF.runWalk;
    }
    function setLocoTarget(key) {
      if (key === loco.target) return;
      const from = loco.target;
      loco.dur = xfDur(from, key);
      if ((key === 'walk' || key === 'run') && loco.w[key] < 1e-3) {
        // a step that starts from a moving clip keeps its foot phase; from idle it starts at left mid-stance
        const other = key === 'walk' ? 'run' : 'walk';
        const ph = loco.w[other] > 0.05 ? phaseOf(other) : G[key].start;
        if (key === 'walk' && DW) { loco.ph = ph; dirTimes(); for (const k of DIR_KEYS) S[k].prev = S[k].time; }
        else { S[key].time = timeAt(key, ph); S[key].prev = S[key].time; }
      }
      loco.target = key;
    }
    function locoWeights(dt, walkCycle, walkRate, runRate) {
      const r = dt / loco.dur;
      for (const k of LOCO_KEYS) { const g = k === loco.target ? 1 : 0, w = loco.w[k]; loco.w[k] = g > w ? Math.min(g, w + r) : Math.max(g, w - r); }
      for (const k of ['walk', 'run']) if (loco.w[k] > 0) {
        const s = S[k], t0 = s.time;
        if (k === 'walk' && DW) {
          // Animation and motor share exactly this retimed cycle, including during a directional blend.
          loco.ph += dt / walkCycle;
          if (loco.ph >= 1) { loco.ph -= Math.floor(loco.ph); loco.stride++; }
          dirTimes();
        } else s.time = (s.time + dt * (k === 'run' ? runRate : walkRate)) % s.dur;
        const cl = G[k].contactL, cr = G[k].contactR;
        if (loco.w[k] > 0.5) {
          const crossed = c => (t0 < c && s.time >= c) || (s.time < t0 && (c >= t0 || c < s.time));
          if (crossed(cl)) events.emit('foot', { side: 'l', gait: k }); else if (crossed(cr)) events.emit('foot', { side: 'r', gait: k });
        }
      }
    }

    // ================================================================== InteractionController
    function registerInteractable(it) { interactables.push(it); return () => { const i = interactables.indexOf(it); if (i >= 0) interactables.splice(i, 1); }; }
    function availableInteract() { for (const it of interactables) { try { if (it.available(root.position)) return it; } catch (_) {} } return null; }

    // ================================================================== main update
    const inDir = new T.Vector3();
    const result = { speed: 0, gait: 0, moving: false, facing: 0, running: false };
    let reverseUntil = -1;
    /* ctx: { dt, dirX, dirZ (camera-relative stick direction in world space), mag (0..1),
              run (held), allowMove, allowAct, paced (an outside module moves the root), cap (m/s), collide(x,z), ground(x,z,y), facing, ik } */
    function update(ctx) {
      const dt0 = ctx.dt; tNow += dt0; lastDt = dt0;
      facing = ctx.facing;
      // Keep input and rendering on real time, but freeze the pose and
      // collision sampling together for the duration of hit stop.
      const freeze = Math.min(combat.hitstop, dt0);
      combat.hitstop -= freeze;
      const dt = dt0 - freeze;
      const stunned = tNow < combat.stun;
      const allowAct = !!ctx.allowAct && !push.mode && !dead;
      const mag = ctx.allowMove && !dead && !stunned ? ctx.mag : 0;
      let hasDir = mag >= STICK.dead;
      if (hasDir) inDir.set(ctx.dirX, 0, ctx.dirZ).normalize(); else inDir.set(0, 0, 0);
      // a reversal of the walk (stick turned > 110 deg against the travel): a person plants and stops for an instant,
      // then sets off the other way; cross-fading two opposite strides dragged the grounded feet ~50 cm. The walk takes
      // its normal (foot-pinned) stop for REVERSE_PAUSE s, then starts again from the stance.
      if (hasDir && DW && tNow > reverseUntil + 0.35 && loco.strafe && !ctx.run && loco.speed > 0.45 && !loco.run && (inDir.x * loco.vx + inDir.z * loco.vz) / loco.speed < -0.34) reverseUntil = tNow + REVERSE_PAUSE;
      if (hasDir && tNow < reverseUntil) hasDir = false;
      const wantsRun = hasDir && !!ctx.run;

      // ---------- 0. relaxed armed idle (axe on the shoulder): leave it on any intent before the input is handled
      const IN = input;
      const fighting = !!(combat.act || combat.dodge || combat.react || combat.blocking || (opponent?.locked?.()));
      if (fighting) lastFight = tNow;
      if (relax) {
        const pending = IN && IN.st.presses && IN.st.presses.length > 0;
        const wake = hasDir || pending || !!(IN && IN.st.held.block) || fighting || !allowAct || weapon.state !== 'Equipped' || dead || stunned;
        if (relax.phase === 'exit') {
          relax.st.time += dt0 * RELAX.exitRate;
          if (hasDir || pending || relax.st.time >= relax.st.dur) { relax = null; endAction(hasDir ? RELAX.toMove : RELAX.exitOut); }
        } else if (wake) {
          if (hasDir || pending || !allowAct || dead || stunned || weapon.state !== 'Equipped') { relax = null; endAction(RELAX.toMove); }
          else { relax.phase = 'exit'; S.relaxExit.time = 0; relax.st = S.relaxExit; beginAction({ kind: 'relax', st: S.relaxExit }, 0.12); }
        } else {
          relax.st.time += dt0;
          if (relax.phase === 'enter' && relax.st.time >= relax.st.dur - 0.02) { relax.phase = 'loop'; S.relaxLoop.time = 0; relax.st = S.relaxLoop; beginAction({ kind: 'relax', st: S.relaxLoop }, RELAX.toLoop); }
        }
      }
      const calm = !relax && !action.cur && !push.mode && !ctx.paced && !hasDir && allowAct && weapon.state === 'Equipped' && loco.target === 'cidle' && loco.w.cidle > 0.95 && !fighting && tNow - lastFight > RELAX.quiet;
      relaxT = calm ? relaxT + dt0 : 0;
      // axe-2: out of a fight the armed stand is the natural idle (Standing Idle + breathing + a look round 5.5 s into its
      // 16.8 s cycle; already during the draw, whose end is that pose); the crouched combat idle comes back with a fight
      if (S.aidle) { const want = weapon.state !== 'Holstered' && !fighting && !relax && !push.mode && tNow - lastFight > 1.5 ? 1 : 0; aidleW += (want - aidleW) * damp(want ? 3.5 : 9, dt0); if (aidleW < 1e-3) aidleW = 0; }
      // so the shoulder rest waits one cycle of it
      if (calm && relaxT >= (S.aidle ? 18 : RELAX.after) && S.relaxEnter && S.relaxLoop && S.relaxExit) {
        relaxT = 0; S.relaxEnter.time = 0; relax = { phase: 'enter', st: S.relaxEnter };
        beginAction({ kind: 'relax', st: S.relaxEnter }, RELAX.blendIn);
      }

      if (rage.active && !rage.activating) {
        rage.meter -= RAGE.drain * dt0;
        if (rage.meter <= 0 || dead) { rage.meter = 0; rage.active = false; events.emit('hero:rage', { phase: 'end' }); }
      }
      // ---------- 1. inputs -> actions (buffered)
      const press = IN && allowAct && !stunned ? IN.take(tNow, combat.act ? STRING_BUFFER : BUFFER) : null;   // a press during a flinch stays buffered
      if (!allowAct && IN) IN.take(tNow + 1, 0);   // presses made during cinematics are dropped, never replayed later
      const blockHeld = !!(IN && IN.st.held.block) && allowAct;
      const lockTarget = allowAct && opponent?.locked?.() ? opponent.aim() : null;
      const lockYaw = lockTarget ? Math.atan2(lockTarget.x - root.position.x, lockTarget.z - root.position.z) : null;
      const desiredYaw = hasDir ? Math.atan2(inDir.x, inDir.z) : facing;
      if (jump && !allowAct) cancelJump();
      if (press) {
        const n = press.name, act = combat.act, A = act && act.A;
        let used = true;
        if (n === 'jump') {
          if (!jump && !action.cur && !ctx.paced && hasDir && S.jumpLeap) {
            S.jumpLeap.time = LEAP.from;
            jump = { phase: 'leap', speed: wantsRun ? motion.priorGait.run * loco.runRate : LEAP.walkSpeed, vx: inDir.x, vz: inDir.z, vy: 0, landed: false };
            beginAction({ kind: 'jump', st: S.jumpLeap }, LEAP.blendIn);
          } else if (!jump && !action.cur && !ctx.paced && ctx.ground && S.jumpStart && S.jumpAir && S.jumpLand &&
            Math.abs(root.position.y - ctx.ground(root.position.x, root.position.z, root.position.y)) <= .18) {
            S.jumpStart.time = JUMP.entry;
            jump = { phase: 'prepare', speed: hasDir ? (wantsRun ? motion.priorGait.run : motion.priorGait.walk) : 0,
              vx: inDir.x, vz: inDir.z, vy: 0 };
            beginAction({ kind: 'jump', st: S.jumpStart }, .07);
          } else used = false;
        } else if (jump) {
          used = false;
        } else if (n === 'throw' || n === 'recall') {
          // throw (hold = charged heavy) while the axe is in hand; with the axe out either button recalls it
          if (TH.state === 'flying' || TH.state === 'embedded') startRecall(false);
          else if (n === 'recall' || TH.state !== 'none' || TH.anim) { /* nothing out to call back / already busy: consumed */ }
          else if (act || combat.dodge || combat.react || jump) used = !!(combat.react || jump) ? true : false;
          else if (weapon.state === 'Equipped') startThrow(Number.isFinite(ctx.viewYaw) ? ctx.viewYaw : facing);
          else if (weapon.state === 'Holstered' || weapon.state === 'Unequipping' || weapon.state === 'Equipping') { requestEquip(); TH.pending = { t: tNow, yaw: Number.isFinite(ctx.viewYaw) ? ctx.viewYaw : facing }; }
        } else if (n === 'axe') {
          if (weapon.seat === 'thrown') { if (TH.state === 'flying' || TH.state === 'embedded') startRecall(false); }
          else if (!act && !combat.dodge && !combat.react) (weapon.state === 'Holstered' || weapon.state === 'Unequipping') ? requestEquip() : requestUnequip();
        } else if (n === 'dodge') {
          const canD = !combat.react && !combat.dodge && (!act || (A.full ? act.st.time >= A.cancel : act.st.time < A.act[0] || act.st.time >= A.impact));   // a full move plays through
          const D0 = combat.dodge, chain = !combat.react && D0 && (D0.key === 'sideL' || D0.key === 'sideR') && D0.st.time >= D0.spec.iframes[0];
          if (canD) startDodge(hasDir ? inDir : null, wantsRun);
          else if (chain) { combat.dodge = null; combat.iframes = false; startDodge(hasDir ? inDir : rollDirOf(D0), wantsRun, true); }   // double tap: roll on
          else used = false;
        } else if ((n === 'light' || n === 'heavy') && ((TH.anim && !TH.anim.released) || TH.state === 'recalling' || TH.state === 'returning')) {
          used = false;                                                    // held until the axe has left / is back in the hand
        } else if (n === 'light' || n === 'heavy') {
          if (TH.anim) TH.anim = null;                                     // a strike cuts the throw's follow-through
          const bare = weapon.state === 'Holstered' && !!S[UNARMED_OPEN[n]];
          if (weapon.state !== 'Equipped' && !bare) { if (!combat.react && !combat.dodge) { requestEquip(); combat.pending = { name: n, t: tNow }; } }   // draw, then swing
          else if (n === 'light' && combat.dodge && !combat.react && combat.dodge.st.time >= (combat.dodge.spec.rate ? combat.dodge.spec.cancel : COUNTER.after)) {
            startAttack(bare ? UNARMED_OPEN.light : COMBO.light[0], hasDir ? inDir : null);   // dodge counter (slash, or a jab bare-handed)
            combat.act.counter = true;
            events.emit('combat:counter', { key: combat.act.key });
          }
          else if (!combat.react && !combat.dodge) {
            if (!act) {
              const gap = combat.recent ? tNow - combat.recent.t : 9;
              let recent = gap < COMBO.grace ? nextAttack(n, combat.recent) : null;
              if (recent && recent.startsWith('triple') && recent !== 'triple') recent = null;   // a mid-take cut needs its clip still playing
              // pause combo: a beat in the stance after an axe cut opens the second stance (whirlwind / leap slam)
              if (!recent && gap >= PAUSE.from && gap < PAUSE.to && weapon.state === 'Equipped' && !UNARMED[combat.recent.key] && S[PAUSE[n]]) { recent = PAUSE[n]; combat.recent = null; }
              startAttack(recent || openingAttack(n, loco.run, hasDir), hasDir ? inDir : null);
            }
            else if (act.st.time >= A.open) {
              // one cut queued, plus one more behind it: three quick taps give three strikes, not two
              if (!act.queued) { const nk = nextAttack(n, act); if (nk) act.queued = nk; else used = false; }
              else if (!act.queued2) { const nk = nextAttack(n, { key: act.queued }); if (nk) act.queued2 = nk; else used = false; }
              else used = false;
            }
            else used = false;                                             // stays buffered until the combo window opens
          } else used = false;
        } else if (n === 'rage') {
          // Spartan-style rage: only with a full meter, from the stance, a swing or a dodge (never mid-stumble or airborne)
          if (rage.meter >= RAGE.max && !rage.active && !rage.activating && !combat.react && !dead && S.rageAct) {
            combat.act = null; combat.dodge = null; combat.pending = null; combat.recent = null;
            rage.activating = true; rage.since = tNow;
            startReaction('rageAct', { heavy: false, blend: RAGE.blendIn });
            combat.react.rage = true; combat.react.burst = false; combat.iframes = true;
            events.emit('hero:rage', { phase: 'start' });
          } else used = false;
        } else if (n === 'interact') {
          const it = availableInteract(); if (it) { try { it.activate(); } catch (e) { console.warn(e); } }
        }
        if (used) IN.consume();
      }

      // ---------- 2. weapon
      if (!dead) weaponStep(dt);
      else { S.equip.a = 0; S.unequip.a = 0; S.equip.u = 0; S.unequip.u = 0; }
      if (TH.pending) {
        if (tNow - TH.pending.t > 1.2 || combat.react || combat.dodge || !allowAct) TH.pending = null;
        else if (weapon.state === 'Equipped' && !combat.act) startThrow(TH.pending.yaw);
      }
      if (TH.anim) TH.anim.moving = hasDir;
      throwPre(dt0, !!(IN && IN.st.held.throw));
      if (combat.pending) {
        const P = combat.pending;
        if (tNow - P.t > 1.0 || combat.react || combat.dodge || !allowAct) combat.pending = null;
        else if (!combat.act && (weapon.state === 'Equipped' || (weapon.state === 'Equipping' && weapon.t >= 0.3 && weapon.seat === 'hand'))) {
          if (weapon.state === 'Equipping') { weapon.state = 'Equipped'; S.equip.a = 0; S.equip.u = 0; if (D2) seat('hand'); events.emit('weapon:equipped'); }
          combat.pending = null;
          startAttack(openingAttack(P.name, loco.run, hasDir), hasDir ? inDir : null);
        }
      }

      // ---------- 3. action layer progress + authored root motion
      const pushing = pushStep(dt);
      let rmX = 0, rmZ = 0;                                           // root motion this frame (world metres)
      function rootMotion(curve, yaw, t0, t1, w) {
        curveAt(curve, t0, rmA); curveAt(curve, t1, rmB);
        const dx = (rmB.x - rmA.x) * hs * w, dz = (rmB.z - rmA.z) * hs * w, c = Math.cos(yaw), s = Math.sin(yaw);
        rmX += dx * c + dz * s; rmZ += -dx * s + dz * c;               // model space -> world (rotation about +Y by yaw)
      }
      if (jump) {
        const st = action.cur.st;
        if (jump.phase === 'leap') {
          st.time += dt;
          if (!jump.landed && st.time >= LEAP.land) { jump.landed = true; events.emit('jump:land', { leap: true }); }
          if (st.time >= LEAP.out) { jump = null; endAction(LEAP.blendOut); }
        } else if (jump.phase === 'prepare') {
          st.time = Math.min(JUMP.takeoff, st.time + dt * JUMP.prepareRate);
          if (st.time >= JUMP.takeoff) { jump.phase = 'air'; jump.vy = JUMP.lift; }
        } else if (jump.phase === 'air') {
          st.time += dt;
          if (st === S.jumpStart && st.time >= st.dur) {
            st.time = st.dur;
            S.jumpAir.time = 0;
            beginAction({ kind: 'jump', st: S.jumpAir }, .065);
          }
        } else {
          st.time += dt;
          if (st.time >= JUMP.recovery) cancelJump();
        }
      }
      if (flinch.t < FLINCH.time) {
        const t0 = flinch.t; flinch.t += dt;
        const k = (sstep(flinch.t / 0.14) - sstep(t0 / 0.14)) * FLINCH.push * Math.min(1.6, flinch.amp / FLINCH.amp);
        rmX += flinch.dir.x * k; rmZ += flinch.dir.z * k;
      }
      if (combat.react) {
        const R = combat.react, t0 = R.st.time;
        R.st.time = Math.min(R.st.dur, t0 + dt * (R.rate || 1));
        const turn = lib[R.st.key + 'Turn'];
        if (turn) { R.yaw = wrapA(R.yaw + turn.total * (turn.f(R.st.time) - turn.f(t0))); }   // rotational root motion
        if (R.rate) facing = R.yaw;
        if (R.curve && (R.rate || !dead)) rootMotion(R.curve, R.yaw, t0, R.st.time, R.rate ? 1 : (action.cur?.w ?? 1));
        if (R.rage) {
          combat.iframes = true;
          if (!R.burst && R.st.time >= RAGE.burst) { R.burst = true; rage.active = true; rage.meter = RAGE.max; events.emit('hero:rage', { phase: 'burst' }); }
          if (R.st.time >= R.end) { rage.activating = false; combat.iframes = false; if (!R.burst) { rage.active = true; events.emit('hero:rage', { phase: 'burst' }); } }
        }
        if (!dead && R.st.time >= R.end) {
          if (R.st === S.down) {
            R.hold -= dt;
            if (R.hold <= 0) startReaction('rise', { yaw: R.yaw, rate: 1.5 });
          } else {
            combat.react = null;
            endAction(XF.actionToIdle);
          }
        }
      } else if (combat.dodge) {
        const D = combat.dodge, t0 = D.st.time;
        D.st.time = Math.min(D.spec.to, t0 + dt * (D.spec.rate || 1));
        rootMotion(D.curve, D.yaw, t0, D.st.time, D.spec.rate ? 1 : (action.cur?.w ?? 1));
        combat.iframes = D.st.time >= D.spec.iframes[0] && D.st.time <= D.spec.iframes[1];
        const cancel = D.st.time >= D.spec.cancel && hasDir;
        if (D.st.time >= D.spec.to || cancel) { combat.dodge = null; combat.iframes = false; endAction(cancel ? XF.actionToMove : XF.actionToIdle); }
      } else if (combat.act) {
        const act = combat.act, A = act.A;
        let ts = rateAt(A, act.st.time) * (rage.active ? RAGE.tempo : 1);   // rage: every swing faster
        if (!act.chargeDone && act.st.time >= A.charge.at) {
          const held = act.chargeHeld && IN && IN.st.held.heavy && allowAct;
          if (held && act.chargeT < A.charge.max) {
            ts = 0;                                                     // the raised axe holds while the charge builds
            act.chargeT += dt0;
            act.charge = Math.min(1, act.chargeT / A.charge.full);
            events.emit('combat:charge', { key: act.key, level: act.charge });
          } else {
            act.chargeDone = true;
            if (act.charge > 0) events.emit('combat:charge-release', { key: act.key, level: act.charge });
          }
        }
        const previous = act.st.time;
        act.st.time = Math.min(act.st.dur - 1e-4, previous + dt * ts);
        const authoredMotion = lib[act.st.key + 'Motion'];
        if (authoredMotion) {
          const bx = rmX, bz = rmZ;
          rootMotion(authoredMotion, facing, previous, act.st.time, 1);
          // a travelling attack (dash, leap) stops at striking distance of the target ahead instead of running through it
          const stop = act.stop;
          if (stop) {
            const dx = rmX - bx, dz = rmZ - bz;
            const px = stop.p.x - root.position.x, pz = stop.p.z - root.position.z, d = Math.hypot(px, pz) || 1;
            const along = (dx * px + dz * pz) / d, room = Math.max(0, d - stop.reach);
            if (along > room) { const cut = (along - room) / d; rmX -= px * cut; rmZ -= pz * cut; }
          }
        }
        const tt = act.st.time;
        if (act.warp) {
          const W = act.warp, f = sstep((tt - W.from) / Math.max(0.05, W.to - W.from)), k = f - W.done;
          W.done = f; rmX += W.x * k; rmZ += W.z * k;
        }
        // attacks are in place: the body only turns toward the stick while the swing blends in (feet not yet planted)
        if (act.yaw != null && action.cur && (action.cur.w < 1 || ((A.pivot || act.realign || A.aim != null) && tt < A.wind))) facing += wrapA(act.yaw - facing) * damp(TURN_K * (A.pivot || act.realign || A.aim != null ? 1.1 : 1.6), dt0);
        if (!act.impactFired && tt >= A.impact) { act.impactFired = true; events.emit('combat:impact', { key: act.key, heavy: !!A.heavy }); if (A.finisher) events.emit('combat:finisher', { key: act.key, kind: A.finisher, phase: 'impact' }); }
        if (A.rehit && !act.rehitDone && tt >= A.rehit) { act.rehitDone = true; combat.hits.clear(); }   // the second cut of the turn hits again
        if (A.landing && !act.landFired && tt >= A.landing) { act.landFired = true; events.emit('combat:land', { key: act.key }); }
        if (act.queued && tt >= A.cancel) { const q2 = act.queued2; startAttack(act.queued, hasDir ? inDir : null); if (q2 && combat.act && combat.act !== act) combat.act.queued = q2; }
        else if (blockHeld && tt >= A.cancel) { combat.act = null; endAction(XF.chain); }       // guard cancels the follow-through
        else if ((hasDir && tt >= A.move) || tt >= A.end) { combat.recent = { key: act.key, t: tNow }; combat.recentAim = act.aimDir; combat.act = null; endAction(hasDir ? XF.actionToMove : XF.actionToIdle); }
      }
      actionWeights(dt);
      let aw = action.cur ? action.cur.w : 0; for (const f of action.fading) aw += f.w;
      aw = Math.min(1, Math.max(aw, push.w));
      const owned = !!(action.cur || push.mode);                       // something other than locomotion drives the body

      // ---------- 4. locomotion state + facing
      const shielded = !!shieldMesh && SHIELD_KEYS.slice(0, 3).every(k => S[k]) && (weapon.state === 'Equipped' || weapon.state === 'Holstered');
      const bare = !shielded && weapon.state === 'Holstered' && !!S.fistGuard;
      const blocking = blockHeld && (weapon.state === 'Equipped' || bare || shielded) && !owned && !TH.anim && TH.state !== 'recalling' && TH.state !== 'returning';
      if (blockHeld && !guardHeld) guardSince = tNow;
      guardHeld = blockHeld;
      if (blockHeld && weapon.state === 'Holstered' && !owned && !bare && !shielded) requestEquip();   // no bare-hand guard clip: draw the axe
      if (!blocking || !hasDir || shielded) guardTravel = 0;
      else if (!guardTravel && guardPose?.key === 'guardLoop') {
        const relative = wrapA(desiredYaw - facing);
        const turnRight = relative < -.65;
        const backward = Math.abs(relative) > 1.85;
        setGuardPose(backward ? (turnRight ? 'guardTurnBack' : 'guardStepBack') : (turnRight ? 'guardTurnHigh' : 'guardStepUp'));
        guardTravel = 1;
      }
      if (shielded) {                                                   // the shield replaces the hand / axe guards
        if (blocking && (!combat.blocking || !guardPose || !guardPose.key.startsWith('shield'))) setGuardPose('shieldIn');
      } else {
        if (blocking && !combat.blocking && guardPose?.key !== 'guardParry') setGuardPose(bare ? 'fistGuard' : 'guardEnter');
        if (blocking && bare && guardPose && !guardPose.key.startsWith('fist')) setGuardPose('fistGuard');
        if (blocking && !bare && guardPose && guardPose.key.startsWith('fist')) setGuardPose('guardLoop');
      }
      combat.blocking = blocking;
      const cap = Math.min(ctx.cap == null ? 99 : ctx.cap, blocking ? 1.5 : 99);
      // axe-2.2: through the throw wind-up / charge the body is squared to the aim: no sprint (its steering fought the aim
      // square-up every frame and the camera followed the compromise, so the hero kept turning), no steering, no hip twist
      const charging = !!(TH.anim && !TH.anim.released);
      // Authored/cinematic pacing, interaction, stairs, existing jumps and action-owned motion retain their timings.
      const playerPace = !ctx.paced && !owned && !pushing && !jump && !blocking && !charging
        && lockYaw === null && cap >= V.run;
      const walkRate = playerPace ? gaitRates.walk : 1;
      const sprintRate = playerPace ? gaitRates.run : 1;
      const idleKey = (weapon.seat === 'hand' || weapon.state === 'Equipping') ? 'cidle' : 'idle';
      if (ctx.paced) {
        // an outside module moves the root (door approach, hall entrance): walk blended by the measured ground speed
        setLocoTarget(loco.extSpeed > 0.05 ? 'walk' : idleKey);
      } else if (pushing) setLocoTarget(idleKey);
      else if (!hasDir) {
        // releasing the stick from a run steps down through the walk (phase-matched) before settling: a sprint
        // stride cannot blend straight into a standing pose without the feet gliding
        if (loco.target === 'run' && loco.w.run > 0.5 && loco.runRate > RUN_RAMP.down + 1e-3) {
          // braking: the sprint keeps its weight while its cadence drops, then the walk takes over phase-matched
          loco.runRate = Math.max(RUN_RAMP.down, loco.runRate - dt * (1 - RUN_RAMP.down) / RUN_RAMP.brake);
        }
        else if (loco.target === 'run' || (loco.target === 'walk' && loco.settle && loco.w.run > 0.05)) { loco.settle = true; loco.hold = 0; setLocoTarget('walk'); }
        else if (loco.target === 'walk' && loco.w.walk > 0.5) {
          // stop on a stop-friendly walk phase (feet within a natural stance), at most 0.25 s after the release
          loco.hold += dt0;
          const ok = G.walk.stopOk[Math.min(G.walk.stopOk.length - 1, Math.floor(phaseOf('walk') * G.walk.stopOk.length))];
          if (ok || loco.hold > 0.4) { loco.settle = false; setLocoTarget(idleKey); }
        } else { loco.settle = false; setLocoTarget(idleKey); }
        loco.run = false;
      } else {
        loco.settle = false; loco.hold = 0;
        loco.run = wantsRun;
        if (cap < V.run || lockYaw !== null || charging) loco.run = false;
        setLocoTarget(loco.run ? 'run' : 'walk');
        if (loco.run) loco.runRate = Math.min(1, loco.runRate + dt * (1 - RUN_RAMP.from) / RUN_RAMP.up);
      }
      if (loco.w.run < 0.02 && loco.target !== 'run') loco.runRate = RUN_RAMP.from;
      // Facing. Run: the body turns toward the travel direction (forward sprint clip, unchanged).
      // Walk with the directional set: the body holds the camera heading (or the locked target) and the travel direction
      // picks the clip (forward / strafe / backpedal / blended diagonal); a backward stick never turns the body around.
      // The camera heading comes in as ctx.viewYaw; the travel direction itself never depends on the body or the camera
      // follow (the caller converts the stick with its own latched camera basis).
      const steering = !owned && !ctx.paced && !charging;
      loco.strafe = !!DW && !loco.run && !ctx.paced;
      const strafeYaw = lockYaw ?? (Number.isFinite(ctx.viewYaw) ? ctx.viewYaw : desiredYaw);
      const targetYaw = hasDir ? (loco.strafe ? strafeYaw : desiredYaw) : loco.speed < .05 ? lockYaw : null;
      if (steering && targetYaw !== null) {
        const error = wrapA(targetYaw - facing);
        const limit = T.MathUtils.lerp(TURN_MAX[0], TURN_MAX[1], loco.w.run) * dt;
        facing += clamp(error * damp(TURN_K, dt), -limit, limit);
      }
      if (TH.anim && !TH.anim.released) facing += wrapA(TH.anim.yaw - facing) * damp(16, dt);   // square up to the aim through the wind-up
      facing = wrapA(facing);
      if (DW) {
        // travel direction in body space (0 = forward, + = left); the run and external movers use the forward clip
        if (ctx.paced || loco.run) dirTarget(0);
        else if (hasDir) {
          const c = Math.cos(facing), s = Math.sin(facing);
          loco.local = Math.atan2(inDir.x * c - inDir.z * s, inDir.x * s + inDir.z * c);
        }
        // (the backpedal diagonals the same way: the hips turn their back toward the travel)
        const af = Math.abs(loco.local ?? 0), ab = Math.PI - af, sg = Math.sign(loco.local ?? 0);
        const tw = a => Math.min(a, HIP_TWIST.max) * (1 - sstep((a - HIP_TWIST.full) / (HIP_TWIST.end - HIP_TWIST.full)));
        const twWant = !(hasDir && loco.strafe) || charging ? 0 : af < HIP_TWIST.end ? sg * tw(af) : ab < HIP_TWIST.end ? -sg * tw(ab) : 0;
        loco.twist += (twWant - loco.twist) * damp(HIP_TWIST.k, dt);
        if (!(ctx.paced || loco.run) && hasDir) dirTarget(loco.local - loco.twist);
        dirStep(dt);
      }
      const walkCycle = DW ? dirCycle(playerPace) : 0;
      const runRate = loco.runRate * sprintRate;
      locoWeights(dt, walkCycle, walkRate, runRate);
      if (ctx.paced) { const k = clamp(loco.extSpeed / V.walk, 0, 1); if (loco.w.walk > k) { loco.w[idleKey] += loco.w.walk - k; loco.w.walk = k; } }

      // ---------- 5. motor: root speed = sum(weight x measured clip speed), scaled by what locomotion still owns
      let lw = 0; for (const k of LOCO_KEYS) lw += loco.w[k];
      const lk = (1 - aw) / Math.max(1e-6, lw);
      // body-space velocity (x = left, z = forward): walk = blended stride / blended cycle, run = forward
      let lvx = 0, lvz = 0;
      if (DW) {
        const m = loco.w.walk * dirPulse() / walkCycle;
        for (const k of DIR_KEYS) { lvx += dirW[k] * DW[k].x; lvz += dirW[k] * DW[k].z; }
        lvx *= m; lvz *= m;
        if (loco.twist) { const tc = Math.cos(loco.twist), ts = Math.sin(loco.twist), x0 = lvx; lvx = x0 * tc + lvz * ts; lvz = -x0 * ts + lvz * tc; }
      }
      else lvz = loco.w.walk * V.walk * walkRate;
      lvz += loco.w.run * V.run * runRate;
      lvx *= lk; lvz *= lk;
      loco.speed = Math.hypot(lvx, lvz);
      if (loco.speed > cap) { lvx *= cap / loco.speed; lvz *= cap / loco.speed; loco.speed = cap; }
      const fc = Math.cos(facing), fs = Math.sin(facing);
      loco.vx = lvx * fc + lvz * fs; loco.vz = -lvx * fs + lvz * fc;   // body -> world (rotation about +Y by facing)
      const p = root.position;
      let sx = 0, sz = 0;
      if (!ctx.paced) {
        sx = loco.vx * dt + rmX;
        sz = loco.vz * dt + rmZ;
        if (jump) {
          const travel = jump.phase === 'land' ? jump.speed * Math.max(0, 1 - S.jumpLand.time / JUMP.recovery) : jump.speed;
          sx = jump.vx * travel * dt; sz = jump.vz * travel * dt;
        }
        if (hitStopFrozen()) { sx = rmX; sz = rmZ; }
      }
      const dist = Math.hypot(sx, sz);
      if (dist > 1e-7) {
        const n = Math.max(1, Math.ceil(dist / MAX_STEP)), ix = sx / n, iz = sz / n;
        for (let i = 0; i < n; i++) {
          if (!ctx.collide || !ctx.collide(p.x + ix, p.z)) p.x += ix;
          if (!ctx.collide || !ctx.collide(p.x, p.z + iz)) p.z += iz;
        }
      }
      if (jump?.phase === 'air') {
        const floor = ctx.ground(p.x, p.z, p.y);
        const next = p.y + jump.vy * dt - .5 * JUMP.gravity * dt * dt;
        jump.vy -= JUMP.gravity * dt;
        if (jump.vy <= 0 && Number.isFinite(floor) && next <= floor) {
          p.y = floor;
          jump.phase = 'land';
          S.jumpLand.time = 0;
          beginAction({ kind: 'jump', st: S.jumpLand }, .075);
        } else p.y = next;
      }
      // external movers: the walk weight follows their measured ground speed
      let measured = 0;
      if (hasLast) { measured = Math.hypot(p.x - lastPos.x, p.z - lastPos.z) / Math.max(1e-4, dt0); if (measured > 12) measured = 0; }
      if (hasLast && measured > 0) { loco.mx = (p.x - lastPos.x) / Math.max(1e-4, dt0); loco.mz = (p.z - lastPos.z) / Math.max(1e-4, dt0); } else loco.mx = loco.mz = 0;
      lastPos.copy(p); hasLast = true;
      loco.extSpeed += (measured - loco.extSpeed) * damp(12, dt0);

      // ---------- 6. animation: base weights from locomotion x (1 - action), then one mixer evaluation
      for (const s of anim.list) s.b = 0;
      for (const k of LOCO_KEYS) S[k].b = loco.w[k] * lk;
      if (S.aidle) { S.aidle.b = S.cidle.b * aidleW; S.cidle.b *= 1 - aidleW; S.aidle.time += dt; }
      if (DW) { const wb = S.walk.b; for (const k of DIR_KEYS) S[k].b = wb * dirW[k]; }
      if (action.cur) S[action.cur.st.key].b += action.cur.w;
      for (const f of action.fading) S[f.st.key].b += Math.max(0, f.w);
      if (pushing) { S.push.b = push.w * (push.mode === 'enter' ? 0 : push.mode === 'blend' ? 1 - push.blend : 1); S.pushEnter.b = push.w - S.push.b; }
      S.idle.time += dt; S.cidle.time += dt;
      combat.block += ((blocking ? 1 : 0) - combat.block) * damp(blocking ? 16 : 10, dt);
      guardRecoil = Math.max(0, guardRecoil - dt0 * 5.8);
      if (AXE_GUARD_KEYS.every(k => S[k])) {
        if (guardPose) {
          const rate = guardPose.key === 'shieldIn' ? 1.7 : guardPose.key.startsWith('shieldHit') ? 1.25 : guardPose.key === 'guardParry' ? 1.65 : guardPose.key === 'fistGuardHit' ? 1.15 : guardPose.key === 'guardHit' || guardPose.key.startsWith('guardStep') || guardPose.key.startsWith('guardTurn') ? 1.2 : 1;
          guardPose.time += dt * rate;
          if (guardPose.key !== 'guardLoop' && guardPose.key !== 'fistGuard' && guardPose.key !== 'shieldLoop' && guardPose.time >= guardPose.dur) {
            if (blocking) setGuardPose(guardPose.key.startsWith('shield') ? 'shieldLoop' : guardPose.key.startsWith('fist') ? 'fistGuard' : 'guardLoop');
            else guardPose = null;
          }
        }
        for (const state of guardParts) {
          const active = guardPose === state && !owned && (blocking || state.key === 'guardParry');
          state.u += ((active ? 1 : 0) - state.u) * damp(active ? 25 : 20, dt);
          if (state.u < .001) state.u = 0;
        }
        const guardTotal = guardParts.reduce((sum, state) => sum + state.u, 0);
        if (guardTotal > 1) for (const state of guardParts) state.u /= guardTotal;
      } else {
        S.guard.u = combat.block < 1e-3 ? 0 : combat.block;
        S.guard.time = GUARD_T + .16 * Math.sin(guardRecoil * Math.PI);
      }
      S.grip.time = 0;
      anim.evaluate(dt);
      maintainWeaponAttachment();
      weaponGlow(dt0);
      shieldFrame(dt0);

      // ---------- 7. root transform, then IK on the final pose
      model.position.y = modelBaseY;
      root.rotation.y = facing; root.updateMatrixWorld(true);
      applyHipTwist();
      applyFlinch();
      throwBones(dt0);
      const idleNow = loco.target === 'idle' || loco.target === 'cidle';
      const stanceSwap = idleNow && loco.target !== lastIdleKey; lastIdleKey = idleNow ? loco.target : lastIdleKey;
      const footMode = owned || !idleNow || ctx.paced || stanceSwap || loco.w.idle * loco.w.cidle > 0 ? 'move' : (!wasIdle ? 'stop-begin' : 'hold');
      wasIdle = idleNow && !owned;
      // floor contact / walk foot lock only for the directional (non-forward) walk: the approved forward walk, the run and
      // its stop keep their tuned behaviour
      let dirGap = 0; if (DW) for (const k of DIR_KEYS) dirGap += Math.abs(dirT[k] - dirW[k]);
      const dirLift = loco.strafe && !owned && !!DW && loco.w.run < 0.05 && (loco.w.walk > 0.1 || hasDir && !wantsRun) ? (dirGap > 0.3 ? 3 : dirW.walk < 0.95 ? 2 : 1) : 0;
      // getting up: the walk lock holds whichever sole is down and lets it go as it lifts (the crawl-to-stand dragged the
      // planted foot ~8 cm at 0.2 m/s)
      const riseLock = combat.react && S.rise && combat.react.st === S.rise && combat.react.st.time > 0.35 ? RISE_LIFT : 0;
      const blendFloor = action.fading.length && (combat.act || combat.dodge || !owned) && (!action.cur || action.cur.w < 1) ? BLEND_FLOOR : 0;   // attack / dodge cross-fades and their fade back to idle
      if (ctx.ik !== false) ik.apply(root, ctx.ground, dt0, !owned || !!combat.react, footMode, dirLift || riseLock || blendFloor); else ik.apply(root, null, dt0, false, 'move');
      // Preserve run/turn/brake steering and the authored gait; only solve a steady grounded sprint stance.
      const sprintContact = ctx.ik !== false && !!ctx.ground && playerPace && wantsRun && loco.run
        && loco.w.run > .98 && loco.runRate > .97 && !action.fading.length && !combat.react
        && Math.abs(wrapA(desiredYaw - facing)) < .12 && loco.mx * inDir.x + loco.mz * inDir.z > V.run * .75;
      ik.sprintSupport(root, ctx.ground, sprintContact ? G.run.support : null, S.run.time);
      lowerBody();   // axe-1.2: after the floor IK, so its pelvis / foot pass does not undo the dip and the step
      offHandGrip(dt0);
      if (combat.act && dt > 0) { updateAxeSamples(false); sweepHits(combat.act); }
      else updateAxeSamples(true);
      throwPost(dt0, ctx);
      if (D2) backClear(0);

      const moving = hasDir && !owned;
      result.vertical = jump?.phase === 'air';
      result.speed = loco.speed; result.gait = moving ? (loco.target === 'run' ? 2 : 1) : 0;
      result.moving = moving; result.running = moving && loco.target === 'run'; result.facing = facing;
      result.strafe = moving && loco.strafe;
      return result;
    }
    function hitStopFrozen() { return combat.hitstop > 0 && !!combat.act; }

    // ================================================================== public
    const hero = {
      running: () => result.running,
      root, model, mixer: anim.mixer, events, lib, rig, motion, vitals,
      update,
      attachShield,
      // axe-1.1: called once the hero is in the scene: compile the impact FX programs now (not on the first hit) and
      // start gathering the throw colliders
      warmFx(renderer, scene, camera) { COL.gl = [renderer, camera]; if (!scene) return; if (fx) { fx.attach(scene); fx.warm(renderer, camera); } gatherColliders(scene); },
      speeds: playerSpeeds,
      weapon: { state: () => weapon.state, t: () => weapon.t, draw2: () => D2, aidle: () => aidleW, clear: () => ({ w: +backClearW.toFixed(3), local: axe.position.toArray().map(v => +v.toFixed(3)), parent: axe.parent && axe.parent.name }), dbg: () => anim.list.filter(s => s.w[2] > 0.01 || s.w[1] > 0.01).map(s => [s.key, +s.time.toFixed(3), ...s.w.map(x => +x.toFixed(2))]), equip: requestEquip, unequip: requestUnequip, seat: () => weapon.seat, canThrow: () => weapon.state === 'Equipped' && canThrow() },
      // round 6: thrown axe (tests and the HUD)
      axe: { state: () => TH.anim && TH.state === 'none' ? (TH.anim.released ? 'none' : TH.anim.charging ? 'charging' : 'windup') : TH.state,
        throw: yaw => startThrow(yaw), recall: () => startRecall(false), snapHome,
        // dev / tests: one throw-collision query (the flight's sub-step ray) from -> dir * far in the current scene; grids: built / queued
        ray: (from, dir, far) => { const sc = topScene(); if (!sc) return null; const keep = TH.scene; TH.scene = sc; const h = surfaceRay(from, dir, far); TH.scene = keep; return h ? { dist: h.dist, obj: TH.hitObj } : null; },
        buildColliders: () => { const t0 = performance.now(); const sc = topScene(); if (sc) gatherColliders(sc); colWarm(1e6); return +(performance.now() - t0).toFixed(1); },   // dev: finish the background grids now (tests)
        colliders: () => ({ list: COL.list.length, big: COL.list.filter(e => e.big).length, queued: COL.queue.length, built: COL.list.filter(e => e.big && COL.grids.get(e.o.geometry)?.done).length }),
        debug: () => ({ state: TH.state, recoil: +Math.min(9, TH.recoil).toFixed(3), freeze: +TH.freeze.toFixed(3), recallT: +(S.axRecall?.time || 0).toFixed(2), anim: TH.anim ? { t: +S.axThrow.time.toFixed(3), released: TH.anim.released, charging: TH.anim.charging, charge: +TH.anim.charge.toFixed(2) } : null,
          heavy: TH.heavy, seat: weapon.seat, weapon: weapon.state, parent: axe.parent && (axe.parent.isScene ? 'scene' : axe.parent.name), region: TH.region, surface: TH.surface,
          pos: axe.getWorldPosition(new T.Vector3()).toArray().map(v => +v.toFixed(2)),
          head: axe.localToWorld(thCM.clone()).toArray().map(v => +v.toFixed(2)), dist: TH.dist != null ? +TH.dist.toFixed(2) : null, layers: { throw: +(S.axThrow?.u || 0).toFixed(2), recall: +(S.axRecall?.a || 0).toFixed(2) }, ms: +TH.ms.toFixed(3),
          stats: { ...TH.stats }, last: TH.last, fx: fx ? fx.stats() : null }) },
      combat: {
        state: () => dead ? 'death' : combat.act ? combat.act.key : combat.dodge ? 'dodge' : combat.react ? (combat.react.rage ? 'rage' : combat.react.heavy ? 'knockdown' : 'stagger') : tNow < combat.stun ? 'flinch' : combat.blocking ? 'block' : 'none',
        registerTarget(t) { targets.add(t); return () => targets.delete(t); }, targets: () => targets.size,
        hit: hitReaction, guardImpact: heavy => { guardRecoil = .98; setGuardPose(shieldShown() ? (heavy && S.shieldHitHeavy ? 'shieldHitHeavy' : 'shieldHit') : weapon.state === 'Holstered' && S.fistGuard ? 'fistGuard' : 'guardHit'); }, parried: () => { guardRecoil = 1; setGuardPose(shieldShown() ? 'shieldHit' : weapon.state === 'Holstered' && S.fistGuard ? 'fistGuard' : 'guardParry'); combat.counterUntil = tNow + COUNTER.parry; }, blocking: () => combat.blocking, shieldPoint: () => shieldShown() ? shieldCentre() : null, guardAge: () => tNow - guardSince,
        invulnerable: () => combat.iframes, fight(target) { opponent = target; },
        rage: () => ({ meter: rage.meter / RAGE.max, active: rage.active, activating: rage.activating, ready: rage.meter >= RAGE.max && !rage.active && !rage.activating, dmg: rage.active ? RAGE.dmg : 1, taken: rage.active || rage.activating ? RAGE.taken : 1, posture: rage.active ? RAGE.posture : 1 }),
        fillRage(v = 1) { rage.meter = Math.max(0, Math.min(RAGE.max, v * RAGE.max)); }, opponentAim: () => (opponent && opponent.aim ? opponent.aim() : null), reset: resetCombat, die,
        timeline: () => ({ clip: action.cur?.st.clip.name ?? LOCO_KEYS.find(k => loco.w[k] > .5),
          time: action.cur?.st.time, window: combat.act?.A.act, heavy: !!combat.act?.A.heavy, groundStrike: !!combat.act?.A.landing, foot: !!combat.act?.A.foot, started: combat.act?.started, dodge: combat.dodge?.spec.iframes, dodgeKey: combat.dodge?.key,
          key: combat.act?.key, charge: combat.act?.charge || 0, charging: !!(combat.act && !combat.act.chargeDone && combat.act.chargeT > 0), counter: !!combat.act?.counter }),
        axeContact: () => [edge[0].current, edge[2].current]
      },
      interact: { register: registerInteractable, available: availableInteract },
      // compatibility facade used by the royal door, temple doors and wing doors
      compat: {
        startPush, releasePush, pushing: () => !!push.mode, pushState,
        locked: () => !!(combat.act || combat.dodge || combat.react) && !(combat.act && combat.act.st.time >= combat.act.A.move),
        state: () => push.mode ? 'push' : combat.act ? combat.act.key : combat.dodge ? 'dodge' : loco.target === 'cidle' ? 'idle' : loco.target,
        pushClipRef: () => lib.push, setWalkScale() {}, runSample: () => ({ time: S.run.time, dur: S.run.dur, loop: T.LoopRepeat, w: S.run.w[0] })
      },
      // locomotion probe (debug HUD and tests): clips with their final base weights, travel request and result
      loco() {
        const clips = [];
        for (const s of anim.list) if (s.w[0] > 0.01) clips.push({ key: s.key, name: s.clip.name, w: +s.w[0].toFixed(3) });
        clips.sort((a, b) => b.w - a.w);
        return { clips, target: loco.target, strafe: loco.strafe, directional: !!DW, local: loco.local, facing,
          dirWeights: DW ? Object.fromEntries(DIR_KEYS.map(k => [k, +dirW[k].toFixed(3)])) : null, phase: loco.ph,
          vel: { x: loco.vx, z: loco.vz }, moved: { x: loco.mx || 0, z: loco.mz || 0 }, speed: loco.speed,
          strides: DW ? Object.fromEntries(DIR_KEYS.map(k => [k, { name: lib[k].name, deg: +(DW[k].angle * 180 / Math.PI).toFixed(1), speed: +DW[k].speed.toFixed(3), cycle: +DW[k].cycle.toFixed(3) }])) : null };
      },
      debug() {
        const w = {}; for (const s of anim.list) if (s.w[0] + s.w[1] + s.w[2] + s.w[3] > 1e-3) w[s.key] = s.w.map(x => +x.toFixed(3));
        const clipTimes = {}, clipDur = {}; for (const k of ['idle', 'cidle', 'walk', 'run']) { clipTimes[k] = S[k].time; clipDur[k] = S[k].dur; }
        return {
          weapon: weapon.state, seat: weapon.seat, axeParent: axe.parent && axe.parent.name, axeVisible: axe.visible !== false, axeScale: +axe.scale.x.toFixed(3),
          speed: +loco.speed.toFixed(3), target: loco.target, gait: loco.target === 'run' ? 2 : loco.target === 'walk' ? 1 : 0, locoClip: loco.target,
          locoWeights: Object.fromEntries(LOCO_KEYS.map(k => [k, +loco.w[k].toFixed(3)])), clipTimes, clipDur,
          speeds: playerSpeeds(), authoredSpeeds: { ...V },
          gaitRates: { walk: gaitRates.walk, run: gaitRates.run }, licensedGait: lib.licensedGait, sprintSupportWindows: G.run.support, cycle: { walk: +G.walk.cycle.toFixed(3), run: +G.run.cycle.toFixed(3) },
          combat: hero.combat.state(), action: action.cur ? action.cur.kind : null, actionWeight: action.cur ? +action.cur.w.toFixed(3) : 0, fading: action.fading.length,
          attackTime: combat.act ? +combat.act.st.time.toFixed(3) : null, queued: combat.act ? combat.act.queued : null,
          push: pushState(), offHand: +grip.w.toFixed(2), weights: w, activeActions: anim.activeActions(), totalActions: anim.totalActions(), listeners: events.count(), ik: ik.state()
        };
      },
      dispose() {
        anim.mixer.stopAllAction(); for (const s of anim.list) for (const a of s.acts || []) if (a) anim.mixer.uncacheClip(a.getClip());
        anim.mixer.uncacheRoot(model);
        model.traverse(o => { if (o.isMesh) { o.geometry.dispose(); const m = Array.isArray(o.material) ? o.material : [o.material]; m.forEach(x => { for (const k in x) if (x[k] && x[k].isTexture) x[k].dispose(); x.dispose(); }); } });
      }
    };
    return hero;
  }

  window.SinHero = { create, resolveRig, InputController, buildHUD, hudSync, CONFIG: { STICK, XF, TURN_K, TURN_MAX, MAX_STEP, BUFFER, ATTACKS, COMBO, COUNTER, DODGE, STAGGER, FLINCH, CLIPS, HERO_SCALE, AXE_ATTACKS, AXE_ATTACK_CLIPS, AXE_GRAPH, PAUSE, RAGE, RAGE_CLIPS, AXE_SYNTH } };
})();
