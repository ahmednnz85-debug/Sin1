// Run after preparing the hero and starting static-server.mjs.
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 }, hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(String(error)));
    if (process.env.THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, route => route.fulfill({
      path: path.join(process.env.THREE_DIR, route.request().url().split('three@0.187.0/')[1].split('?')[0]),
      contentType: 'text/javascript'
    }));
    const url = new URL(process.env.SIN1_LAB || 'http://127.0.0.1:8080/tests/hero-lab.html');
    url.searchParams.set('manual', '1');
    url.searchParams.set('file', 'Sin_Final_Enhanced');
    await page.goto(url.href);
    await page.waitForFunction(() => window.__lab?.ready, { timeout: 90000 });
    const result = await page.evaluate(() => {
      const L = __lab, H = L.hero;
      const tests = {};
      const place = (x = 0, z = -4) => { H.combat.reset(); L.set(0, 0, 0, true); L.place(x, z, 0); L.advance(15); };
      for (const [name, input] of [['back',[0,0,0]], ['left',[0,-1,.5]], ['right',[0,1,.5]], ['roll',[1,0,1]]]) {
        place();
        L.set(...input, true, name === 'roll');
        L.press('dodge'); L.advance(1);
        const clip = H.combat.timeline().clip;
        L.set(0,0,0,true);
        const from = [0, -4];
        let immune = false;
        for (let i = 0; i < 23; i++) { L.advance(3, 1/60); immune ||= H.combat.invulnerable(); }
        tests[name] = { clip, dx: H.root.position.x-from[0], dz: H.root.position.z-from[1], immune, final: H.combat.state() };
      }
      place(11,-4);
      L.set(0,-1,.5,true); L.press('dodge'); L.advance(1); L.set(0,0,0,true); L.advance(70);
      tests.wall = { x: H.root.position.x, blocked: L.collide(H.root.position.x,H.root.position.z) };
      place();
      H.weapon.equip();
      L.advance(45);
      tests.directional = {};
      for (const [side, travel] of [['Front', [0, 0, -1]], ['Back', [0, 0, 1]],
        ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]]]) {
        for (const medium of [false, true]) {
          place();
          const direction = new THREE.Vector3(...travel);
          H.combat.hit({ dir: direction, medium });
          const key = (medium ? 'Heavy_' : 'Light_') + side;
          tests.directional[key] = H.combat.timeline().clip;
          L.advance(2);
          if (H.combat.hit({ dir: direction, medium })) throw Error('reaction restarted during recoil');
        }
      }
      place();
      H.combat.hit({ dir: new THREE.Vector3(0,0,-1), heavy: true });
      const down = H.combat.timeline().clip; L.advance(75);
      const rise = H.combat.timeline().clip; L.advance(115);
      tests.reaction = { down, rise, after: H.combat.state() };
      H.combat.die(new THREE.Vector3(0,0,-1)); L.advance(190);
      const death = H.combat.timeline(); L.press('light'); L.set(1,0,1,true); L.advance(90);
      tests.death = { clip: death.clip, frozen: death.time === H.combat.timeline().time, state: H.combat.state() };
      H.combat.reset(); L.set(0,0,0,true); L.advance(1); tests.retry = H.combat.state();
      tests.walk = [];
      for (let i = 0; i < 8; i++) {
        place();
        L.advance(30);
        L.place(0, -4, 0);
        const angle = i * Math.PI / 4;
        L.set(Math.cos(angle), -Math.sin(angle), .42, true);
        L.advance(80);
        const Hpos = H.root.position;
        tests.walk.push({ weight: H.debug().weights.walk?.[0], alignment: Math.cos(L.facing() - angle),
          progress: Hpos.x * Math.sin(angle) + (Hpos.z + 4) * Math.cos(angle) });
      }
      place();
      L.set(1, 0, .42, true);
      tests.camera = [];
      for (const degrees of [0, 90, 180, 360]) {
        const yaw = degrees * Math.PI / 180;
        L.setYaw(yaw);
        L.advance(65);
        const origin = H.root.position.clone();
        L.advance(14);
        const change = H.root.position.clone().sub(origin);
        tests.camera.push({ progress: change.x * Math.sin(yaw) + change.z * Math.cos(yaw), alignment: Math.cos(L.facing() - yaw) });
      }
      place();
      L.set(1, 0, 1, true);
      L.advance(30);
      tests.fullStick = H.debug().target;
      L.set(1, 0, 1, true, true);
      L.advance(42);
      tests.run = { weight: H.debug().weights.run?.[0], clip: H.lib.run.name, speed: H.debug().speed };
      L.set(0, 0, 0, true);
      L.advance(52);
      tests.stop = { speed: H.debug().speed, weight: H.debug().weights.cidle?.[0] };
      tests.jump = [];
      for (const hz of [30, 60, 120]) {
        place();
        L.press('jump');
        let takeoff, max = 0;
        const clips = new Set();
        for (let i = 1; i <= hz * 2; i += 2) {
          L.advance(2, 1 / hz);
          const y = H.root.position.y;
          if (takeoff === undefined && y > 0) takeoff = (i + 1) / hz;
          max = Math.max(y, max);
          clips.add(H.combat.timeline().clip);
        }
        tests.jump.push({ hz, takeoff, max, clips: [...clips], floor: H.root.position.y });
      }
      place();
      H.weapon.equip();
      L.advance(40);
      L.hold('block', true);
      L.advance(12); tests.guardEnter = H.debug().weights.guardEnter?.[1];
      L.advance(42); tests.guardLoop = H.debug().weights.guardLoop?.[1];
      H.combat.guardImpact();
      L.advance(9); tests.guardHit = H.debug().weights.guardHit?.[1];
      H.combat.parried();
      L.advance(9); tests.guardParry = H.debug().weights.guardParry?.[1];
      L.hold('block', false);
      place();
      H.combat.parried();
      L.press('light'); L.advance(1);
      tests.counter = H.combat.timeline().clip;
      place();
      const chargeSequence = [];
      const unsubscribe = H.events.on('combat:attack', event => chargeSequence.push(event.key));
      L.press('light'); L.advance(17);
      L.press('light'); L.advance(25);
      L.press('light'); L.advance(30);
      const continueAt = (key, at) => {
        for (let i = 0; i < 90 && H.combat.timeline().key === key && H.combat.timeline().time < at; i++) L.advance(1);
        L.press('light');
        L.advance(25);
      };
      if (H.combat.timeline().key === 'triple') continueAt('triple', .36);
      if (H.combat.timeline().key === 'tripleTwo') continueAt('tripleTwo', .73);
      L.advance(65);
      unsubscribe();
      tests.chain = chargeSequence;
      place();
      L.set(0,-1,.42,true);
      L.advance(10); tests.turn = L.facing();
      L.advance(45); tests.turnEnd = L.facing();
      return tests;
    });
    console.log(JSON.stringify(result, null, 2));
    assert.deepEqual(errors, []);
    assert.ok(result.back.dz < -.9 && Math.abs(result.back.dx) < .05);
    assert.ok(result.left.dx > .45 && result.right.dx < -.45);
    assert.ok(result.roll.dz > 2 && Math.abs(result.roll.dx) < .05);
    for (const key of ['back', 'left', 'right', 'roll']) {
      assert.equal(result[key].immune, true);
      assert.equal(result[key].final, 'none');
    }
    assert.equal(result.wall.blocked, false);
    assert.ok(result.wall.x > 11 && result.wall.x <= 11.15);
    assert.deepEqual(Object.fromEntries(['back', 'left', 'right', 'roll'].map(key => [key, result[key].clip])),
      { back: 'Axe_Dodge_Back', left: 'Dodge_Left', right: 'Dodge_Right', roll: 'Axe_Dodge_Roll' });
    assert.equal(Object.keys(result.directional).length, 8);
    for (const [key, clip] of Object.entries(result.directional)) assert.equal(clip, 'Hit_' + key);
    assert.deepEqual(result.reaction, { down: 'Combat_Knockdown', rise: 'Combat_Get_Up', after: 'none' });
    assert.deepEqual(result.death, { clip: 'Combat_Death', frozen: true, state: 'death' });
    for (const view of result.camera) assert.ok(view.progress > .22 && view.alignment > .999);
    for (const walk of result.walk) assert.ok(walk.weight > .95 && walk.alignment > .999 && walk.progress > 1);
    assert.equal(result.fullStick, 'walk');
    assert.equal(result.run.clip, 'sprint_loop_quaternius');
    assert.ok(result.run.weight > .95 && result.run.speed > 1.5);
    assert.deepEqual(result.stop, { speed: 0, weight: 1 });
    for (const jump of result.jump) {
      assert.ok(jump.takeoff > .08 && jump.takeoff <= .2);
      assert.ok(jump.max > .65 && jump.max < .88);
      assert.deepEqual(jump.clips.slice(0, 3), ['Jump_Start', 'Jump_Air', 'Jump_Land']);
      assert.equal(jump.floor, 0);
    }
    for (const phase of ['guardEnter', 'guardLoop', 'guardHit', 'guardParry']) assert.ok(result[phase] > .7, phase);
    assert.equal(result.counter, 'Axe_Parry_Counter');
    assert.deepEqual(result.chain, ['atkR', 'sweep', 'triple', 'tripleTwo', 'tripleThree']);
    assert.ok(result.turn > .25 && result.turn < 1.5 && Math.abs(result.turnEnd - Math.PI / 2) < .04);
    assert.equal(result.retry, 'none');
    await page.evaluate(() => {
      const L = __lab;
      L.hero.combat.reset();
      L.set(0, 0, 0, true);
      L.place(0, -4, 0);
      L.advance(30);
    });
    const button = await page.locator('#b-jump').boundingBox();
    assert.ok(button && button.width > 0);
    await page.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);
    const touchJump = await page.evaluate(() => {
      __lab.advance(10);
      return __lab.hero.combat.timeline().clip;
    });
    assert.equal(touchJump, 'Jump_Start');
    await page.evaluate(() => {
      __lab.hero.combat.reset();
      __lab.set(0, 0, null);
      __lab.place(0, -8, 0);
      __lab.advance(40);
    });
    const runButton = await page.locator('#b-run').boundingBox();
    assert.ok(runButton && runButton.width > 0);
    const touch = await page.context().newCDPSession(page);
    const touchPoint = { x: runButton.x + runButton.width / 2, y: runButton.y + runButton.height / 2 };
    await page.keyboard.down('KeyW');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint] });
    const touchRun = await page.evaluate(() => {
      __lab.advance(42);
      return __lab.hero.debug().target;
    });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const releaseRun = await page.evaluate(() => {
      __lab.advance(42);
      return __lab.hero.debug().target;
    });
    await page.keyboard.up('KeyW');
    assert.equal(touchRun, 'run');
    assert.equal(releaseRun, 'walk');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
