// axe-1.1 — throw-path performance in the real game (U1-03), iPhone-like: 1196x720 CSS @2x = 2392x1440, SinGfx 'high',
// CPU throttled x4 (CDP). Frame times (rAF deltas) idle vs during throws, the throw system's own ms/frame, and a CPU
// profile of the first throw (top self-time functions).
// usage: THREE_DIR=… PW=… OUT=<dir> node tests/axe-perf.cjs   (server on :8080)
const { chromium } = require(process.env.PW || 'playwright'); const path = require('path'); const fs = require('fs');
const THREE_DIR = process.env.THREE_DIR || path.join(__dirname, '..', 'node_modules', 'three');
const OUT = process.env.OUT || path.join(__dirname, '..', 'evidence', 'axe-perf'); fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.VW || 1196), height: +(process.env.VH || 720) }, deviceScaleFactor: +(process.env.DPR || 2), isMobile: true, hasTouch: true, userAgent: UA });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 300)));
  await p.addInitScript(() => { window.__ft = []; let last = 0; const f = ts => { if (last && window.__ftOn) window.__ft.push(ts - last); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await p.goto((process.env.BASE || 'http://127.0.0.1:8080') + '/index.html?dev=1&level=U1-03');
  await p.waitForFunction('window.__sinDev && (window.__sinDev.ready || window.__sinDev.error)', null, { timeout: 900000, polling: 1000 });
  console.log('boot', await p.evaluate(() => ({ err: window.__sinDev.error || null, enc: !!window.PalaceInterior?.encounter })));
  await p.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 400000, polling: 500 }).catch(async e => { console.log('no encounter', errs, await p.evaluate(() => ({ st: window.PalaceInterior?.state?.(), lvl: location.search }))); throw e; });
  await p.evaluate(() => { window.PalaceInterior.encounter().lab.fresh(); if (window.SinGfx) window.SinGfx.setMode('high'); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const H = () => p.evaluate(() => { const h = window.__sinHero(); return { w: h.weapon.state(), s: h.axe.state() }; });
  await p.evaluate(() => window.__sinHero().weapon.equip());
  for (let i = 0; i < 40 && (await H()).w !== 'Equipped'; i++) await sleep(250);
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +(process.env.THROTTLE || 4) });
  const stats = a => { const s = [...a].sort((x, y) => x - y); const q = k => s[Math.min(s.length - 1, Math.floor(k * s.length))]; return { n: s.length, mean: +(s.reduce((x, y) => x + y, 0) / (s.length || 1)).toFixed(1), p50: +(q(.5) || 0).toFixed(1), p95: +(q(.95) || 0).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1) }; };
  const window_ = async ms => { await p.evaluate(() => { window.__ft = []; window.__ftOn = true; }); await sleep(ms); return p.evaluate(() => { window.__ftOn = false; return window.__ft.slice(); }); };
  await sleep(1500);
  const res = { quality: await p.evaluate(() => window.SinGfx ? [window.SinGfx.mode(), window.SinGfx.tier()] : null), canvas: await p.evaluate(() => { const c = document.querySelector('canvas'); return [c.width, c.height]; }) };
  res.idle = stats(await window_(4000));
  res.throws = [];
  for (let k = 0; k < 3; k++) {
    if (k === 0) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    const tw = window_(3000);
    await p.evaluate(() => { const g = window.SinDevHub.game(); window.__sinHero().axe.throw(g.yaws ? g.yaws()[0] + Math.PI : undefined); });
    const ft = await tw; const d = await p.evaluate(() => window.__sinHero().axe.debug());
    let prof = null;
    if (k === 0) { const { profile } = await cdp.send('Profiler.stop'); const self = new Map(); const dt = profile.timeDeltas; const idx = new Map(profile.nodes.map(n => [n.id, n]));
      for (let i = 0; i < profile.samples.length; i++) { const n = idx.get(profile.samples[i]); const key = n.callFrame.functionName + ' ' + path.basename(n.callFrame.url || '') + ':' + n.callFrame.lineNumber; self.set(key, (self.get(key) || 0) + (dt[i] || 0) / 1000); }
      prof = [...self.entries()].filter(([k]) => !/^\(idle\)|^\(program\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => [k, +v.toFixed(1)]); }
    res.throws.push({ k, frames: stats(ft), state: d.state, surface: d.surface, throwMs: d.ms, rays: d.stats.rays, meshTests: d.stats.meshTests, tris: d.stats.tris, prof });
    await p.evaluate(() => window.__sinHero().axe.recall());
    for (let i = 0; i < 40 && (await H()).s !== 'none'; i++) await sleep(250);
    await sleep(800);
  }
  res.errs = errs;
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1));
  await b.close();
})().catch(e => { console.error('ERR', e); process.exit(2); });
