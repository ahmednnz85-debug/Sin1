#!/usr/bin/env node
/* Combat overhaul check, U1-03 (Guardian of the Covenant), in the real game by direct entry.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/combat-check.cjs --out combat-check [--shots 1] [--only Name,Name]

   1. Every Guardian move, alone (chains off), against a Sîn standing still at the move's ideal range:
      real contact (the logged sin-hit comes from the swept weapon vs Sîn's bone capsules), the weapon height
      at contact, the locked aim point, the pelvis drop of the height correction, Sîn's reaction, a screenshot
      on the contact frame.
   2. Sîn's light string against a frozen Guardian: press-to-contact time, gaps (any frame with no action
      between two strikes), the cut of every hit.
   3. Free AI (chains on) against a passive Sîn: attacks, chained strings, share of time spent attacking.
   Output: <out>/report.json, <out>/shots/*.jpg */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'combat-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html');
const SHOTS = opt('shots', '1') === '1', ONLY = opt('only', '') ? opt('only').split(',') : null;
const AI_SECONDS = +opt('ai', '24');
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const report = { started: new Date().toISOString(), moves: {}, steps: [] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 400)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300)); });
  await page.addInitScript(() => { window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(OUT, 'shots', name + '.jpg'), quality: 84, type: 'jpeg' }); };
  const step = async (name, fn) => { let r; try { r = await fn(); } catch (e) { r = { error: String(e).slice(0, 300) }; } report.steps.push({ name, ...r }); save(); console.log(name, JSON.stringify(r).slice(0, 400)); return r; };
  const E = 'window.PalaceInterior.encounter()';
  const dbg = () => page.evaluate(() => { const d = window.PalaceInterior.encounter().debug(); return { phase: d.phase, attack: d.attack, attackTime: d.attackTime, windows: d.windows, hero: d.hero.health, guardian: d.guardian.health, hits: d.hits, contacts: d.physicalContacts, body: d.body, ai: d.ai, sin: d.sinClip, attacks: d.attacks, heroState: window.SinDevHub.game().hero && null }; });
  const heroState = () => page.evaluate(() => window.PalaceInterior.encounter().debug().sinClip);
  const gameTime = () => page.evaluate(() => window.__gt);
  const waitGame = async s => { const t0 = await gameTime(); while ((await gameTime()) - t0 < s) await sleep(40); };
  const key = async (code, hold = 0.06) => { await page.keyboard.down(code); await waitGame(hold); await page.keyboard.up(code); };
  const placeHero = d => page.evaluate(d => {
    const g = window.SinDevHub.game(), h = g.hero(), e = window.PalaceInterior.encounter();
    const p = new THREE.Vector3().fromArray(e.debug().guardianPosition);
    const dir = new THREE.Vector3(h.position.x - p.x, 0, h.position.z - p.z); if (dir.lengthSq() < 1e-4) dir.set(-1, 0, 0); dir.normalize();
    h.position.set(p.x + dir.x * d, h.position.y, p.z + dir.z * d);
  }, d);

  try {
    await step('load', async () => {
      const t0 = Date.now();
      await page.goto(BASE + '?dev=1&level=U1-03', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 420000 });
      const err = await page.evaluate(() => window.__sinDev.error);
      if (err) throw new Error(err);
      await page.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 240000 });
      await page.waitForFunction(() => /^sin-vfx$|failed/.test(window.PalaceInterior.encounter().debug().vfx.engine), null, { timeout: 180000 });
      await page.evaluate(() => window.PalaceInterior.encounter().lab.fresh());
      await placeHero(6.5);
      await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase !== 'dormant', null, { timeout: 60000 });
      await page.evaluate(() => window.PalaceInterior.encounter().skip());
      await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase === 'active', null, { timeout: 60000 });
      return { ms: Date.now() - t0 };
    });
    const ranges = await page.evaluate(() => Object.fromEntries((window.SinGuardianEncounter.attacks || []).map(a => [a.name, a.range])));
    const all = (await dbg()).attacks.filter(n => !ONLY || ONLY.includes(n));
    // ---- 1. every move alone
    await page.evaluate(() => window.PalaceInterior.encounter().lab.chains(false));
    for (const name of all) {
      if (/Leap|Enraged|Seal/.test(name)) continue;
      await step('move:' + name, async () => {
        const range = ranges[name] || [1.5, 2.6];
        const distance = Math.min(range[1] - .25, Math.max(range[0] + .2, (range[0] + range[1]) / 2));
        await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.health('hero', 100); e.lab.health('boss', 1400); });
        await waitGame(.6);
        await placeHero(distance);
        await waitGame(.3);
        const before = (await dbg()).hits.length;
        await page.evaluate(n => window.PalaceInterior.encounter().lab.attack(n), name);
        let d, contact = null, maxDrop = 0, maxRate = 0, shotTaken = false; const t0 = await gameTime();
        do {
          d = await dbg();
          maxDrop = Math.max(maxDrop, d.body.pelvisDrop); maxRate = Math.max(maxRate, d.body.rate);
          const fresh = d.hits.slice(before).find(h => h.type === 'sin-hit');
          if (fresh && !contact) {
            await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(true));
            contact = { result: fresh.result, damage: +fresh.damage.toFixed(1), at: d.attackTime && +d.attackTime.toFixed(3), weaponHeight: d.contacts.lastWeaponHeight,
              aim: d.body.aim, aimHeight: d.body.aimHeight, pelvisDrop: d.body.pelvisDrop, reaction: (await heroState()) };
            if (!shotTaken) { await shot('contact-' + name); shotTaken = true; }
            await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(false));
          }
          await sleep(40);
        } while (d.attack === name && (await gameTime()) - t0 < 10);
        const st = await page.evaluate(() => window.PalaceInterior.encounter().debug().sinClip);
        const events = (await dbg()).hits.slice(before).map(h => h.type + (h.result ? ':' + h.result : ''));
        const r = { distance, contact, maxPelvisDrop: maxDrop, maxRate, gameSeconds: +((await gameTime()) - t0).toFixed(2), events, adjusted: d.contacts.heightAdjusted };
        report.moves[name] = r;
        return r;
      });
    }
    // ---- 2. Sîn's light string against a frozen Guardian
    await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.pause(true); e.lab.health('boss', 1400); e.lab.health('hero', 100); });
    await placeHero(1.9);
    await waitGame(1);
    await step('sin:light-string', async () => {
      const before = (await dbg()).hits.length, t0 = await gameTime();
      const samples = [];
      let presses = 0, nextPress = 0;
      while ((await gameTime()) - t0 < 3.2) {
        const t = (await gameTime()) - t0;
        if (presses < 3 && t >= nextPress) { await key('KeyJ', .04); presses++; nextPress = t + .32; }
        const tl = await heroState();
        samples.push({ t: +t.toFixed(3), key: tl.key || null, clip: tl.clip, time: tl.time && +tl.time.toFixed(3) });
        await sleep(25);
      }
      const hits = (await dbg()).hits.slice(before).filter(h => h.type === 'guardian-hit');
      const keys = samples.map(s => s.key);
      const firstHit = samples.find(s => s.key);
      // a gap: no attack between the first and the last attack sample
      const firstI = keys.findIndex(k => k), lastI = keys.length - 1 - [...keys].reverse().findIndex(k => k);
      const gaps = keys.slice(firstI, lastI + 1).filter(k => !k).length;
      const order = keys.filter((k, i) => k && k !== keys[i - 1]);
      await shot('sin-string-end');
      return { order, gaps, firstResponse: firstHit && firstHit.t, hits: hits.map(h => h.attack + ':' + h.damage.toFixed(1) + ':' + h.region), lastAttackSample: samples[lastI] };
    });
    // ---- 3. free AI against a passive Sîn
    await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.chains(true); e.lab.pause(false); e.lab.health('hero', 100); });
    await placeHero(2.3);
    await step('ai:free-run', async () => {
      const t0 = await gameTime(), before = (await dbg()).hits.length;
      let attacking = 0, total = 0, last = await gameTime();
      const seen = [];
      while ((await gameTime()) - t0 < AI_SECONDS) {
        const d = await dbg(), now = await gameTime();
        const dt = now - last; last = now; total += dt; if (d.attack) attacking += dt;
        if (d.attack && seen[seen.length - 1] !== d.attack + '#' + d.body.chainDepth) seen.push(d.attack + '#' + d.body.chainDepth);
        if (d.hero < 40) await page.evaluate(() => window.PalaceInterior.encounter().lab.health('hero', 100));
        await sleep(60);
      }
      const ev = (await dbg()).hits.slice(before);
      return { attackShare: +(attacking / total).toFixed(2), sequence: seen, chains: ev.filter(h => h.type === 'chain').length,
        telegraphs: ev.filter(h => h.type === 'telegraph').length, sinHits: ev.filter(h => h.type === 'sin-hit').length };
    });
    // CPU cost of the Guardian's pose layer (height correction + additive reactions), real clock
    report.poseLayer = await page.evaluate(() => { const b = window.PalaceInterior.encounter().debug().body; return { avgMs: b.poseMs, maxMs: b.poseMaxMs }; });
    console.log('pose-layer', JSON.stringify(report.poseLayer));
  } catch (e) { report.fatal = String(e).slice(0, 500); }
  report.errors = errors;
  save();
  await browser.close();
  console.log('errors', errors.length, errors.slice(0, 4));
})();
