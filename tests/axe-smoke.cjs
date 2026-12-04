// quick smoke: boot + a real throw tap + recall + catch, camera alive, no errors (used after merging other work) in the real game (U1-03), iPhone-like 1196x720 @2x = 2392x1440, SinGfx 'high'.
// Light throw timing (press -> release -> end), the held charge: chest twist vs pelvis (total / per spine bone),
// right shoulder / elbow / wrist, axe-in-body penetration, close-ups of the wind-up, the cocked charge and the release.
// usage: THREE_DIR=… PW=… OUT=<dir> node tests/axe-throw-11.cjs   (server on :8080)
const { chromium } = require(process.env.PW || 'playwright'); const path = require('path'); const fs = require('fs');
const THREE_DIR = process.env.THREE_DIR || path.join(__dirname, '..', 'node_modules', 'three');
const OUT = process.env.OUT || path.join(__dirname, '..', 'evidence', 'axe-smoke'); fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const results = []; const ok = (name, pass, info) => { results.push({ name, pass: !!pass, info }); console.log((pass ? 'PASS ' : 'FAIL ') + name, info ? JSON.stringify(info) : ''); };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.VW || 852), height: +(process.env.VH || 393) }, deviceScaleFactor: +(process.env.DPR || 1), isMobile: true, hasTouch: true, userAgent: UA });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  await p.addInitScript(() => { window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await p.goto((process.env.BASE || 'http://127.0.0.1:8080') + '/index.html?dev=1&level=U1-03');
  await p.waitForFunction('window.__sinDev && (window.__sinDev.ready || window.__sinDev.error)', null, { timeout: 900000, polling: 1000 });
  ok('boot', !(await p.evaluate(() => window.__sinDev.error)));
  await p.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 400000, polling: 500 });
  await p.evaluate(() => { window.PalaceInterior.encounter().lab.fresh(); if (window.SinGfx) window.SinGfx.setMode('high'); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitGame = async sec => { const a = await p.evaluate(() => window.__gt); while ((await p.evaluate(() => window.__gt)) - a < sec) await sleep(30); };
  const cdp = await ctx.newCDPSession(p); const touches = new Map();
  const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches.values()].map(t => ({ x: t.x, y: t.y, id: t.id, radiusX: 4, radiusY: 4, force: 1 })) });
  async function touch(id, x, y, ph) { if (ph === 'end') { touches.delete(id); if (touches.size) await send('touchMove'); else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return; } touches.set(id, { id, x, y }); await send(ph === 'start' ? 'touchStart' : 'touchMove'); }
  const btn = k => p.evaluate(k => { const r = document.getElementById('b-' + k).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
  await p.evaluate(() => window.__sinHero().weapon.equip());
  for (let i = 0; i < 40 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Equipped'; i++) await sleep(250);
  await sleep(1500);

  const c = await btn('throw');
  await p.evaluate(() => { window.__tl = []; const h = window.__sinHero(); const s0 = window.__gt; const f = () => { const s = h.axe.state(); const L = window.__tl; if (!L.length || L[L.length - 1][1] !== s) L.push([+(window.__gt - s0).toFixed(2), s]); if (window.__gt - s0 < 6) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await touch(5, c.x, c.y, 'start'); await waitGame(0.06); await touch(5, 0, 0, 'end');
  await waitGame(1.8);
  await p.evaluate(() => window.__sinHero().axe.recall());
  await waitGame(2.5);
  const tl = await p.evaluate(() => window.__tl);
  const cam = await p.evaluate(() => { const g = window.SinDevHub.game(); const cp = g.camera.position, h = g.hero().getWorldPosition(new THREE.Vector3()); return { d: +cp.distanceTo(h).toFixed(2), ok: [cp.x, cp.y, cp.z].every(Number.isFinite) }; });
  await p.screenshot({ path: OUT + '/smoke.jpg', type: 'jpeg', quality: 80 }).catch(() => null);
  const seq = tl.map(x => x[1]);
  ok('throw -> flying -> embedded/recall -> caught', seq.includes('flying') && seq.includes('returning') && seq[seq.length - 1] === 'none', { timeline: tl });
  ok('camera alive near Sin', cam.ok && cam.d > 0.3 && cam.d < 15, cam);
  ok('no console errors', errs.length === 0, errs.slice(0, 4));
  console.log(results.filter(r => r.pass).length + '/' + results.length + ' passed');
  await b.close(); process.exit(results.every(r => r.pass) ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(2); });
