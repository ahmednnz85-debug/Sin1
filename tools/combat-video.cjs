#!/usr/bin/env node
/* Real-speed combat video of U1-03 (Guardian of the Covenant), recorded frame by frame on a virtual clock.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/combat-video.cjs --out video-new [--seconds 16] [--fps 30] [--url http://127.0.0.1:8080/index.html]

   Software rendering runs the game far below real time, so a screen recording would look slowed down. Here
   requestAnimationFrame and performance.now are driven by a virtual clock once the encounter is live: every
   frame advances the game by exactly 1/fps s, the frame is captured, and ffmpeg assembles the frames at fps:
   the result plays at the game's true speed. The same video is also written at 1/3 speed (slow motion).
   Sîn is driven by the same scripted player for every build (old vs new comparison): he closes in, cuts light
   strings and heavies when the Guardian is open, and answers the Guardian's strikes in turn by dodging,
   guarding and taking the blow. The Guardian is his own AI.
   Uses only APIs present on both builds: encounter().debug(), lab.fresh / skip / health, SinDevHub.game(). */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'combat-video'), BASE = opt('url', 'http://127.0.0.1:8080/index.html');
const SECONDS = +opt('seconds', '16'), FPS = +opt('fps', '30'), TITLE = opt('title', '');
const THREE_DIR = process.env.THREE_DIR;
const FRAMES = path.join(OUT, 'frames');
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  // virtual clock: off while loading, on for the recording
  await page.addInitScript(() => {
    const realRAF = window.requestAnimationFrame.bind(window), realNow = performance.now.bind(performance);
    let virtual = false, vt = 0; const queue = [];
    performance.now = () => virtual ? vt : realNow();
    window.requestAnimationFrame = cb => { if (virtual) { queue.push(cb); return 1; } return realRAF(ts => virtual ? queue.push(cb) : cb(ts)); };
    window.__virtualClock = on => { if (on) { vt = realNow(); virtual = true; } };
    window.__advance = ms => { vt += ms; const cbs = queue.splice(0); for (const cb of cbs) { try { cb(vt); } catch (e) { console.error(e); } } return cbs.length; };
  });
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await page.goto(BASE + '?dev=1&level=U1-03', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 420000 });
  await page.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 240000 });
  await page.waitForFunction(() => { const v = window.PalaceInterior.encounter().debug().vfx; return !v.engine || /^sin-vfx$|failed/.test(v.engine) || v.engine === 'legacy'; }, null, { timeout: 180000 }).catch(() => {});
  await sleep(3000);
  const placeHero = d => page.evaluate(d => {
    const h = window.SinDevHub.game().hero(), e = window.PalaceInterior.encounter();
    const p = new THREE.Vector3().fromArray(e.debug().guardianPosition);
    const dir = new THREE.Vector3(h.position.x - p.x, 0, h.position.z - p.z); if (dir.lengthSq() < 1e-4) dir.set(-1, 0, 0); dir.normalize();
    h.position.set(p.x + dir.x * d, h.position.y, p.z + dir.z * d);
  }, d);
  await page.evaluate(() => window.PalaceInterior.encounter().lab.fresh());
  await placeHero(6.5);
  await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase !== 'dormant', null, { timeout: 60000 });
  await page.evaluate(() => window.PalaceInterior.encounter().skip());
  await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase === 'active', null, { timeout: 60000 });
  await placeHero(3.2);
  await page.evaluate(() => window.__virtualClock(true));
  for (let i = 0; i < 4; i++) await page.evaluate(ms => window.__advance(ms), 1000 / FPS);

  // scripted player: exactly one game step and one captured frame per loop; a tap is down before the step, up after
  const held = new Set(), taps = [];
  const down = async k => { if (!held.has(k)) { held.add(k); await page.keyboard.down(k); } };
  const up = async k => { if (held.has(k)) { held.delete(k); await page.keyboard.up(k); } };
  const tap = async k => { await page.keyboard.down(k); taps.push(k); };
  let answer = 0, answered = null, lastPress = -9, pressed = 0, blockUntil = -1;
  const log = [];
  const N = Math.round(SECONDS * FPS);
  for (let f = 0; f < N; f++) {
    const t = f / FPS;
    const s = await page.evaluate(() => {
      const d = window.PalaceInterior.encounter().debug();
      const h = d.heroPosition, g = d.guardianPosition;
      return { attack: d.attack, attackTime: d.attackTime, windows: d.windows, distance: Math.hypot(h[0] - g[0], h[2] - g[2]), health: d.hero && d.hero.health, moves: d.hits.filter(x => x.type === 'telegraph').length };
    });
    if (s.health < 35) await page.evaluate(() => window.PalaceInterior.encounter().lab.health('hero', 100));
    // answer each Guardian strike once, in turn: dodge, guard, take it
    const first = s.windows && (s.windows.find(w => w.socket !== 'ground_impact' && w.socket !== 'chest_seal') || s.windows[0]);
    if (s.attack && first && answered !== s.moves && s.attackTime >= first.from - .16 && s.attackTime < first.to) {
      answered = s.moves;
      const how = ['dodge', 'block', 'take'][answer++ % 3];
      log.push({ t: +t.toFixed(2), attack: s.attack, how });
      if (how === 'dodge') { await up('KeyW'); await tap('Space'); }
      else if (how === 'block') { await up('KeyW'); await down('KeyU'); blockUntil = t + .9; }
    }
    if (blockUntil >= 0 && t > blockUntil) { await up('KeyU'); blockUntil = -1; }
    const busy = blockUntil >= 0 || !!(s.attack && first && s.attackTime < first.to + .1);
    // close in, then cut: three lights, then a heavy
    if (!busy && s.distance > 2.05) await down('KeyW'); else await up('KeyW');
    if (!busy && !taps.length && s.distance <= 2.3 && t - lastPress > .34) {
      lastPress = t;
      await tap(pressed % 4 === 3 ? 'KeyK' : 'KeyJ');
      pressed++;
      if (pressed % 4 === 0) lastPress = t + .9;
    }
    await page.evaluate(ms => window.__advance(ms), 1000 / FPS);
    for (const k of taps.splice(0)) await page.keyboard.up(k);
    await page.screenshot({ path: path.join(FRAMES, String(f).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 86 });
  }
  for (const k of [...held]) await up(k);
  const d = await page.evaluate(() => window.PalaceInterior.encounter().debug());
  fs.writeFileSync(path.join(OUT, 'script.json'), JSON.stringify({ log, events: d.hits.map(h => [h.at, h.type, h.attack, h.result, +(h.damage || 0).toFixed(1)]), errors }, null, 1));
  await browser.close();
  const files = fs.readdirSync(FRAMES).filter(f => f.endsWith('.jpg')).sort();
  files.forEach((f, i) => fs.renameSync(path.join(FRAMES, f), path.join(FRAMES, 'n' + String(i).padStart(5, '0') + '.jpg')));
  const label = TITLE ? ['-vf', `drawtext=text='${TITLE}':x=12:y=h-34:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.5`] : [];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(FRAMES, 'n%05d.jpg'), ...label, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', path.join(OUT, 'combat.mp4')]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS / 3), '-i', path.join(FRAMES, 'n%05d.jpg'), ...label, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-r', '30', path.join(OUT, 'combat-slow.mp4')]);
  console.log('frames', files.length, 'errors', errors.length, errors.slice(0, 3));
})();
