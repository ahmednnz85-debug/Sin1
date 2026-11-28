#!/usr/bin/env node
/* The real game, U1-03 (Guardian of the Covenant), with the Sîn VFX engine wired through vfx/sin-vfx-combat.js.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/vfx/game-combat-check.cjs --out game-check [--mobile 1] [--shots 1]

   Direct entry (?dev=1&level=U1-03), then: engine ready (not the fallback), every Guardian move through the
   encounter's own lab API with hit windows / VFX stats, Sîn's real inputs (light chain, charged heavy hold,
   dodge counter, block / parry, perfect dodge), the enraged phase, errors, renderer resources before/after.
   Output: <out>/report.json and shots/*.jpg */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'game-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html');
const MOBILE = opt('mobile', '0') === '1', SHOTS = opt('shots', '1') === '1';
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });
const report = { started: new Date().toISOString(), steps: [] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext(MOBILE ? { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true } : { viewport: { width: 960, height: 540 } });
  const page = await ctx.newPage();
  const errors = [], warns = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 400)));
  page.on('console', m => { const t = m.text(); if (/SinVFX|error/i.test(t) && m.type() !== 'log') warns.push(m.type() + ': ' + t.slice(0, 300)); });
  await page.addInitScript(() => { window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const shot = async name => { if (!SHOTS) return; await page.screenshot({ path: path.join(OUT, 'shots', name + '.jpg'), quality: 82, type: 'jpeg' }); };
  const step = async (name, fn) => { const t0 = Date.now(); let r; try { r = await fn(); } catch (e) { r = { error: String(e).slice(0, 300) }; } report.steps.push({ name, ms: Date.now() - t0, ...((r && typeof r === 'object') ? r : { value: r }) }); save(); console.log(name, JSON.stringify(r).slice(0, 220)); return r; };
  const dbg = () => page.evaluate(() => { const e = window.PalaceInterior?.encounter?.(); if (!e) return null; const d = e.debug(); return { phase: d.phase, ai: d.ai, phaseNumber: d.phaseNumber, clip: d.clip, attack: d.attack, attackTime: d.attackTime, hero: d.hero?.health, guardian: d.guardian.health, posture: d.guardian.posture, broken: d.guardian.broken, vfx: d.vfx, hits: d.hits.slice(-6), recoverUntil: d.recoverUntil, slowTime: d.slowTime, heroStreak: d.heroStreak, windows: d.windows, attacks: d.attacks }; });
  const info = () => page.evaluate(() => { const r = window.__R?.info; return r ? { calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, programs: r.programs?.length } : null; });
  // waits in GAME seconds: software rendering runs the game far slower than real time
  const gameTime = () => page.evaluate(() => window.__gt);
  const waitGame = async s => { const t0 = await gameTime(); while ((await gameTime()) - t0 < s) await sleep(60); };
  const key = async (code, hold = 0.06) => { await page.keyboard.down(code); await waitGame(hold); await page.keyboard.up(code); };
  const waitAttackEnd = async (name, maxGame = 9) => { const t0 = await gameTime(); let d; do { await sleep(150); d = await dbg(); } while (d.attack === name && (await gameTime()) - t0 < maxGame); return d; };
  // place Sîn facing the Guardian at a given distance (local arena space is handled by the game; we use world coordinates)
  const placeHero = d => page.evaluate(d => {
    const g = window.SinDevHub.game(), h = g.hero(), e = window.PalaceInterior.encounter();
    const p = new THREE.Vector3().fromArray(e.debug().guardianPosition);
    const dir = new THREE.Vector3(h.position.x - p.x, 0, h.position.z - p.z); if (dir.lengthSq() < 1e-4) dir.set(-1, 0, 0); dir.normalize();
    h.position.set(p.x + dir.x * d, h.position.y, p.z + dir.z * d);
    return [h.position.x, h.position.z];
  }, d);

  try {
    await step('load', async () => {
      const t0 = Date.now();
      await page.goto(BASE + '?dev=1&level=U1-03', { waitUntil: 'load' });
      await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 420000 });
      const err = await page.evaluate(() => window.__sinDev.error);
      if (err) throw new Error(err);
      await page.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 240000 });
      return { ms: Date.now() - t0 };
    });
    await shot('00-arrival');
    report.before = await info();
    await step('engine-ready', async () => {
      await page.waitForFunction(() => /^sin-vfx$|failed/.test(window.PalaceInterior.encounter().debug().vfx.engine), null, { timeout: 180000 });
      const d = await dbg();
      return { engine: d.vfx.engine, weapons: d.vfx.engineStats && Object.keys(d.vfx.engineStats.capacity), tier: d.vfx.engineStats && d.vfx.engineStats.tier, attacks: d.attacks };
    });
    await step('start-combat', async () => {
      await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.fresh(); });
      await placeHero(6.5);
      await page.waitForFunction(() => { const p = window.PalaceInterior.encounter().debug().phase; return p !== 'dormant'; }, null, { timeout: 60000 });
      await page.evaluate(() => window.PalaceInterior.encounter().skip());
      await waitGame(1.2);
      await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase === 'active', null, { timeout: 60000 });
      return dbg();
    });
    // ---- the Guardian's curated moveset, one by one (hero kept out of reach so every move plays to its end)
    const moves = (await dbg()).attacks;
    for (const name of moves) {
      if (/Leap|Enraged|Seal/.test(name)) continue;               // phase 2 below
      await step('guardian:' + name, async () => {
        await placeHero(/Thrust|Overhead|Slam/.test(name) ? 2.6 : 2.2);
        await page.evaluate(n => { const e = window.PalaceInterior.encounter(); e.lab.health('hero', 100); e.lab.attack(n); }, name);
        let peak = { particles: 0, trails: 0, decals: 0, debris: 0 }, shotTaken = false, d; const t0 = await gameTime();
        await page.waitForFunction(n => window.PalaceInterior.encounter().debug().attack === n, name, { timeout: 20000 }).catch(() => {});
        do {
          d = await dbg();
          const st = d.vfx.engineStats; if (st) for (const k in peak) peak[k] = Math.max(peak[k], st[k] || 0);
          const w = d.windows && (d.windows.find(x => x.socket === 'ground_impact' || x.socket === 'chest_seal') || d.windows[0]);
          if (!shotTaken && d.attack === name && w && d.attackTime >= w.from + .04) { await shot('g-' + name); shotTaken = true; }
          await sleep(120);
        } while (d.attack === name && (await gameTime()) - t0 < 9);
        await waitGame(.25);
        d = await dbg();
        return { peak, hits: d.hits.filter(h => h.attack === name).map(h => h.type + ':' + h.result + ':' + (h.damage || 0).toFixed(1)), recoverUntil: d.recoverUntil, impacts: d.vfx.engineImpacts, trails: d.vfx.engineTrails };
      });
    }
    // ---- Sîn's real inputs
    await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.pause(true); e.lab.health('boss', 1500); });
    await placeHero(1.9);
    await step('sin:light-chain', async () => {
      const h0 = (await dbg()).guardian;
      for (let i = 0; i < 3; i++) { await key('KeyJ'); await waitGame(.5); }
      await waitGame(1.3); await shot('s-light-chain');
      const d = await dbg();
      return { damage: +(h0 - d.guardian).toFixed(1), hits: d.hits.filter(h => h.type === 'guardian-hit').slice(-3), trails: d.vfx.engineTrails };
    });
    await placeHero(1.9);
    await step('sin:charged-heavy', async () => {
      const h0 = (await dbg()).guardian;
      await waitGame(1.5);                                       // the previous chain is over: a fresh heavy, not a combo finisher
      await page.keyboard.down('KeyK'); await waitGame(.9); await shot('s-charging');
      const charging = (await dbg()).vfx.charged;
      await waitGame(.6); await page.keyboard.up('KeyK'); await waitGame(1.6); await shot('s-charged-release');
      const d = await dbg();
      return { damage: +(h0 - d.guardian).toFixed(1), last: d.hits.slice(-2), charged: d.vfx.charged, charging };
    });
    await step('sin:block-and-guard', async () => {
      await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(false));
      await placeHero(2.3);
      await page.keyboard.down('KeyU');
      await page.evaluate(() => window.PalaceInterior.encounter().lab.attack('Attack_Staff_Swing_Left'));
      await waitAttackEnd('Attack_Staff_Swing_Left');
      await page.keyboard.up('KeyU');
      const d = await dbg();
      return { last: d.hits.slice(-3), hero: d.hero };
    });
    await step('sin:perfect-dodge', async () => {
      await placeHero(2.4);
      await page.evaluate(() => window.PalaceInterior.encounter().lab.health('hero', 100));
      const r = [];
      for (const lead of [.12, .08, .16, .05, .2]) {              // dodge this many GAME seconds before the strike window opens
        await page.evaluate(() => window.PalaceInterior.encounter().lab.attack('Attack_Staff_Thrust'));
        await page.waitForFunction(() => { const d = window.PalaceInterior.encounter().debug(); return d.attack === 'Attack_Staff_Thrust'; }, null, { timeout: 8000 }).catch(() => {});
        const from = .29;
        let now;
        do { now = await page.evaluate(() => window.PalaceInterior.encounter().debug().attackTime); if (now < from - lead - .02) await sleep(30); } while (now < from - lead - .02);
        await key('Space', .04);
        await waitAttackEnd('Attack_Staff_Thrust');
        const d = await dbg();
        r.push({ lead, events: d.hits.slice(-3).map(h => h.type), slow: d.slowTime });
        if (d.hits.slice(-3).some(h => h.type === 'perfect-dodge')) { await shot('s-perfect-dodge'); break; }
        await waitGame(1.6);
      }
      return { tries: r, perfect: (await dbg()).vfx.perfectDodge };
    });
    await step('sin:dodge-counter', async () => {
      await placeHero(1.25);
      await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(true));
      const h0 = (await dbg()).guardian;
      await key('Space'); await waitGame(.95); await key('KeyJ'); await waitGame(1.4);
      const d = await dbg();
      await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(false));
      return { damage: +(h0 - d.guardian).toFixed(1), last: d.hits.slice(-2) };
    });
    // ---- broken guard -> critical
    await step('sin:critical-on-broken-guard', async () => {
      await placeHero(1.9);
      await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.pause(true); });
      // break the posture with repeated hits, then a heavy
      let d;
      for (let i = 0; i < 14; i++) { await key('KeyJ'); await waitGame(.45); d = await dbg(); if (d.broken) break; }
      await waitGame(1.0);
      d = await dbg();
      const wasBroken = d.broken;
      await key('KeyK'); await waitGame(1.0); await shot('s-critical'); await waitGame(.8);
      d = await dbg();
      await page.evaluate(() => window.PalaceInterior.encounter().lab.pause(false));
      return { wasBroken, last: d.hits.slice(-3), critical: d.vfx.critical };
    });
    // ---- enraged phase and its moves
    await step('phase-2', async () => {
      await placeHero(5);
      await page.evaluate(() => { const e = window.PalaceInterior.encounter(); e.lab.health('boss', 749); e.lab.health('hero', 100); });
      await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phaseNumber === 2, null, { timeout: 30000 }).catch(() => {});
      await waitGame(1.5); await shot('p2-transition');
      await page.waitForFunction(() => window.PalaceInterior.encounter().debug().phase === 'active', null, { timeout: 240000 }).catch(() => {});
      await waitGame(1.2); await shot('p2-enraged');
      return dbg();
    });
    for (const name of ['Special_Leap_Slam', 'Special_Enraged_Combo', 'Special_Seal_Activation']) {
      await step('guardian:' + name, async () => {
        await placeHero(name === 'Special_Leap_Slam' ? 3.6 : 2.6);
        await page.evaluate(n => { const e = window.PalaceInterior.encounter(); e.lab.health('hero', 100); e.lab.attack(n); }, name);
        let shotN = 0, d; const t0 = await gameTime();
        await page.waitForFunction(n => window.PalaceInterior.encounter().debug().attack === n, name, { timeout: 20000 }).catch(() => {});
        do {
          d = await dbg();
          const w = d.windows && (d.windows.find(x => x.socket === 'ground_impact' || x.socket === 'chest_seal') || d.windows[0]);
          if (d.attack === name && w && shotN === 0 && d.attackTime >= w.from - .45) { await shot('g-' + name + '-prep'); shotN = 1; }
          if (d.attack === name && w && shotN === 1 && d.attackTime >= w.from + .06) { await shot('g-' + name + '-hit'); shotN = 2; }
          await sleep(100);
        } while (d.attack === name && (await gameTime()) - t0 < 10);
        await waitGame(.4);
        d = await dbg();
        return { hits: d.hits.slice(-4).map(h => h.type + ':' + (h.damage || 0).toFixed(1)), vfx: { impacts: d.vfx.engineImpacts, trails: d.vfx.engineTrails, stats: d.vfx.engineStats && { particles: d.vfx.engineStats.particles, decals: d.vfx.engineStats.decals, debris: d.vfx.engineStats.debris } } };
      });
    }
    report.after = await info();
    await step('clear', async () => { await page.evaluate(() => window.PalaceInterior.encounter().lab.fresh()); await sleep(1500); const d = await dbg(); report.afterClear = await info(); return { phase: d.phase, engineStats: d.vfx.engineStats }; });
  } finally {
    report.errors = errors; report.warnings = warns.slice(0, 40);
    report.finished = new Date().toISOString(); save();
    await browser.close();
  }
})().catch(e => { console.error(e); report.fatal = String(e); save(); process.exit(1); });
