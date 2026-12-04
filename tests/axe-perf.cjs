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
  const ctx = await b.newContext({ viewport: { width: +(process.env.VW || 640), height: +(process.env.VH || 360) }, deviceScaleFactor: +(process.env.DPR || 1), isMobile: true, hasTouch: true, userAgent: UA });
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
  for (let i = 0; i < 60 && (await H()).w !== 'Equipped'; i++) await sleep(250);
  console.log('weapon', await H());
  await sleep(4000);   // let the background collider grids build (new code)
  const gridMs = await p.evaluate(() => { const a = window.__sinHero().axe; return a.buildColliders ? a.buildColliders() : null; });   // on a phone they build in 1.2 ms slices over ~1-2 s of idle; SwiftShader runs ~2 fps, so finish them here (unthrottled)
  console.log('grids', gridMs, await p.evaluate(() => window.__sinHero().axe.colliders ? window.__sinHero().axe.colliders() : null));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: +(process.env.THROTTLE || 4) });
  const stats = a => { const s = [...a].sort((x, y) => x - y); const q = k => s[Math.min(s.length - 1, Math.floor(k * s.length))]; return { n: s.length, mean: +(s.reduce((x, y) => x + y, 0) / (s.length || 1)).toFixed(1), p50: +(q(.5) || 0).toFixed(1), p95: +(q(.95) || 0).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1) }; };
  const window_ = async ms => { await p.evaluate(() => { window.__ft = []; window.__ftOn = true; }); await sleep(ms); return p.evaluate(() => { window.__ftOn = false; return window.__ft.slice(); }); };
  await sleep(1500);
  const res = { quality: await p.evaluate(() => window.SinGfx ? [window.SinGfx.mode(), window.SinGfx.tier()] : null), canvas: await p.evaluate(() => { const c = document.querySelector('canvas'); return [c.width, c.height]; }) };
  res.idle = stats(await window_(4000));
  // ---- the throw's collision query, CPU only: 240 flight-like sub-step segments (0.6 m) fanned around Sîn, old vs new
  res.rays = await p.evaluate(() => {
    const T = THREE, g = window.SinDevHub.game(), h = g.hero(); let sc = h; while (sc.parent) sc = sc.parent;
    const ray = new T.Raycaster(), hits = [], sph = new T.Sphere();
    function legacy(from, dir, far) {   // axe-1 surfaceRay: whole-scene walk + brute-force Mesh.raycast
      ray.set(from, dir); ray.far = far; hits.length = 0;
      const visit = o => { if (!o.visible || o === h || o.name === 'Axe' || o.isPoints || o.isLine || o.isSprite || (o.name && o.name.startsWith('SinAxeFX'))) return;
        if (o.isMesh && !o.isSkinnedMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position) { let bs = null;
          if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); bs = o.boundingSphere; } else { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); bs = o.geometry.boundingSphere; }
          if (bs && ray.ray.intersectsSphere(sph.copy(bs).applyMatrix4(o.matrixWorld))) { try { o.raycast(ray, hits); } catch (_) {} } }
        const ch = o.children; for (let i = 0; i < ch.length; i++) visit(ch[i]); };
      visit(sc); let best = null; for (const x of hits) if (x.face && x.distance > 0.02 && (!best || x.distance < best.distance)) best = x; return best ? best.distance : null; }
    const segs = []; const c = h.position.clone(); c.y += 1.4;
    for (let a = 0; a < 24; a++) for (let k = 0; k < 10; k++) { const yaw = a / 24 * Math.PI * 2, d = new T.Vector3(Math.sin(yaw), -0.04, Math.cos(yaw)).normalize(); segs.push([c.clone().addScaledVector(d, k * 0.6 + 0.3), d]); }
    const run = f => { const t0 = performance.now(); const out = segs.map(([o, d]) => f(o, d, 0.62)); return [performance.now() - t0, out]; };
    const [tOld, rOld] = run(legacy);
    const api = window.__sinHero().axe;
    let tNew = null, agree = null, cols = api.colliders ? api.colliders() : null;
    if (api.ray) { const [tn, rNew] = run((o, d, f) => { const x = api.ray(o, d, f); return x ? x.dist : null; }); tNew = tn;
      agree = rOld.reduce((n, v, i) => n + ((v == null) === (rNew[i] == null) && (v == null || Math.abs(v - rNew[i]) < 0.01) ? 1 : 0), 0) + '/' + segs.length; }
    return { segments: segs.length, hits: rOld.filter(v => v != null).length, legacyMsPerRay: +(tOld / segs.length).toFixed(3), newMsPerRay: tNew != null ? +(tNew / segs.length).toFixed(3) : null, agree, colliders: cols,
      legacyMsPerFlightFrame: +(3 * tOld / segs.length).toFixed(2), newMsPerFlightFrame: tNew != null ? +(3 * tNew / segs.length).toFixed(2) : null };
  });
  console.log('rays', JSON.stringify(res.rays));
  res.throws = [];
  for (let k = 0; k < 3; k++) {
    if (k === 0) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); }
    const tw = window_(3000);
    const st0 = await p.evaluate(() => { const h = window.__sinHero(); h.axe.throw(); return [h.weapon.canThrow(), h.axe.state()]; });
    if (k === 0) console.log('throw start', st0);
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
