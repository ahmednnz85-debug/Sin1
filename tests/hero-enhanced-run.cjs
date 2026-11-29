// Run after preparing the hero and starting static-server.mjs.
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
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
      const place = (x = 0, z = -4) => { H.combat.reset(); L.set(0, 0, 0, true); L.place(x, z, 0); L.step(15); };
      for (const [name, input] of [['back',[0,0,0]], ['left',[0,-1,.5]], ['right',[0,1,.5]], ['roll',[1,0,1]]]) {
        place();
        L.set(...input, true);
        L.press('dodge'); L.step(1);
        const clip = H.combat.timeline().clip;
        L.set(0,0,0,true);
        const from = [0, -4];
        let immune = false;
        for (let i = 0; i < 23; i++) { L.step(3, 1/60); immune ||= H.combat.invulnerable(); }
        tests[name] = { clip, dx: H.root.position.x-from[0], dz: H.root.position.z-from[1], immune, final: H.combat.state() };
      }
      place(11,-4);
      L.set(0,-1,.5,true); L.press('dodge'); L.step(1); L.set(0,0,0,true); L.step(70);
      tests.wall = { x: H.root.position.x, blocked: L.collide(H.root.position.x,H.root.position.z) };
      place();
      H.weapon.equip();
      L.step(45);
      tests.directional = {};
      for (const [side, travel] of [['Front', [0, 0, -1]], ['Back', [0, 0, 1]],
        ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]]]) {
        for (const medium of [false, true]) {
          place();
          const direction = new THREE.Vector3(...travel);
          H.combat.hit({ dir: direction, medium });
          const key = (medium ? 'Heavy_' : 'Light_') + side;
          tests.directional[key] = H.combat.timeline().clip;
          L.step(2);
          if (H.combat.hit({ dir: direction, medium })) throw Error('reaction restarted during recoil');
        }
      }
      place();
      H.combat.hit({ dir: new THREE.Vector3(0,0,-1), heavy: true });
      const down = H.combat.timeline().clip; L.step(75);
      const rise = H.combat.timeline().clip; L.step(115);
      tests.reaction = { down, rise, after: H.combat.state() };
      H.combat.die(new THREE.Vector3(0,0,-1)); L.step(190);
      const death = H.combat.timeline(); L.press('light'); L.set(1,0,1,true); L.step(90);
      tests.death = { clip: death.clip, frozen: death.time === H.combat.timeline().time, state: H.combat.state() };
      H.combat.reset(); L.set(0,0,0,true); L.step(1); tests.retry = H.combat.state();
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
    assert.equal(result.retry, 'none');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
