#!/usr/bin/env node
/* U3 — Hubur River (water, banks, boat) in the real game, Chromium / SwiftShader.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/irkalla-u3-check.cjs --out u3-check [--mode views|cross|perf|all]

   views   ?dev=1&level=U3_HuburRiver: water module state (field, maps, reflection), shader programs linked,
           the review views (dock A, mid-river, banks / cliffs, shallows, deep water, dock E, a high panorama)
           with the shared reflection rendered from each view's camera
   cross   the full crossing: board at A (the real prompt), the route by autopilot with the game's stick,
           screenshots of Sîn in the boat on the way, buoyancy = surface height check, docking at E, stepping
           off, a few steps up the U4 road
   perf    frame time (SwiftShader: relative numbers only, not a phone), draw calls and triangles of the main
           pass and of the reflection pass, memory estimate, per reflection rung
   Output: <out>/report.json and <out>/*.jpg */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'u3-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html'), MODE = opt('mode', 'all');
const W = +opt('width', 1280), Hh = +opt('height', 640), RUNG = opt('rung', '0');
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(OUT, { recursive: true });
const report = { started: new Date().toISOString(), base: BASE, viewport: [W, Hh] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const I = require('../irkalla-world.js');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const run = (MODE === 'all') ? () => true : m => MODE.split(',').includes(m);
const ONLY = opt('views', null);

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], failed: [], notFound: [] };
  page.on('pageerror', e => log.errors.push(String(e).slice(0, 400)));
  page.on('console', m => {
    if (m.type() === 'error') log.errors.push('console: ' + m.text().slice(0, 400));
    if (m.type() === 'warning' && /shader|program|irk|hubur|water|texture/i.test(m.text())) log.warnings.push(m.text().slice(0, 300));
  });
  page.on('requestfailed', r => log.failed.push(r.url().slice(-140)));
  page.on('response', r => { if (r.status() >= 400) log.notFound.push(r.status() + ' ' + decodeURIComponent(r.url()).slice(-140)); });
  await page.addInitScript(() => {
    try { Object.defineProperty(Performance.prototype, 'memory', { get() { return undefined; }, configurable: true }); } catch (_) {}
    window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const t0 = Date.now();
  await page.goto(BASE + '?dev=1&level=U3_HuburRiver', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 900000 });
  const error = await page.evaluate(() => window.__sinDev.error || null);
  const readyMs = Date.now() - t0;
  if (!error) await page.waitForFunction(() => { const st = window.PalaceInterior.irkalla?.(); return st && st.state() === 'ready'; }, null, { timeout: 600000 });
  return { ctx, page, log, readyMs, error };
}
const gameTime = page => page.evaluate(() => window.__gt);
async function waitGame(page, s) { const t0 = await gameTime(page); while ((await gameTime(page)) - t0 < s) await sleep(50); }
const info = page => page.evaluate(() => {
  const g = window.SinDevHub.game(), r = g.renderer, i = r.info, st = window.PalaceInterior.irkalla?.();
  const est = window.SinProcessMemory?.estimate({ scene: g.scene, renderer: r, phase: 'u3-check', room: 'IRK' });
  const w = st?.water;
  return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length,
    cpuMB: est?.cpuMB ?? null, gpuMB: est?.gpuMB ?? null,
    water: w ? { stats: { ...w.stats }, reflection: w.reflection(), maps: [w.uniforms.uSwell.value.name, w.uniforms.uRipple.value.name, w.uniforms.uField.value.name],
      env: w.uniforms.uEnvOn.value, envLod: w.uniforms.uEnvLod.value } : null,
    fieldMs: st?.stats.waterFieldMs ?? null,
    stream: st ? { resident: { ...st.stats.resident }, bytes: st.stats.geometryBytes, built: st.stats.built } : null };
});
// every shader program of the scene: linked? (the game turns three's own shader error checks off)
const programs = page => page.evaluate(() => {
  const g = window.SinDevHub.game(), gl = g.renderer.getContext(), out = { total: 0, failed: [] };
  for (const p of g.renderer.info.programs || []) {
    out.total++;
    const prog = p.program;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const shaders = gl.getAttachedShaders(prog) || [];
      out.failed.push({ name: p.name, log: gl.getProgramInfoLog(prog), shaders: shaders.map(s => (gl.getShaderInfoLog(s) || '').slice(0, 1500)) });
    }
  }
  return out;
});
// render the live scene from a camera given in Irkalla local space; the water's mirror from that camera
async function shot(page, file, { at, look, fov = 55, far = 4000 }) {
  const mirror = args.includes('--mirror');
  const data = await page.evaluate(({ at, look, fov, far, mirror }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.3, far);
    cam.position.copy(toW(at)); cam.lookAt(toW(look)); cam.updateMatrixWorld();
    for (const d of st.districts()) d.frame(0, cam);
    st.root.traverse(n => { if (n.isLOD) n.update(cam); });
    if (st.water) { st.water.frame(0, cam, g.hero()); st.water.render(true); }
    g.renderer.render(g.scene, cam);
    const main = g.renderer.domElement.toDataURL('image/jpeg', 0.92);
    // --mirror: what the water's mirror camera sees (its layer only), drawn to the screen (flipped)
    let mir = null;
    if (mirror && st.water?.reflectionCamera?.()) {
      g.renderer.render(g.scene, st.water.reflectionCamera());
      mir = g.renderer.domElement.toDataURL('image/jpeg', 0.92);
    }
    return [main, mir];
  }, { at, look, fov, far, mirror });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data[0].split(',')[1], 'base64'));
  if (data[1]) fs.writeFileSync(path.join(OUT, 'mirror-' + file), Buffer.from(data[1].split(',')[1], 'base64'));
}
// stream the kingdom around a local point (sectors, districts) and let the loads finish
async function focus(page, p) {
  await page.evaluate(({ p }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla();
    st.place(g.hero(), v => g.setFacing(v), p, 0);
  }, { p });
  await waitGame(page, 1.5);
  await page.evaluate(() => window.PalaceInterior.irkalla().settled());
}

const A = I.PLAN.landmarks.moorings.find(q => q.id === 'A'), E = I.PLAN.landmarks.moorings.find(q => q.id === 'E');
const R = I.ROUTE, at = k => R[Math.round(k * (R.length - 1))];
const ahead = (k, d = 0.02) => { const p = at(k), q = at(Math.min(1, k + d)); return [p, q]; };
const VIEWS = (() => {
  const v = [];
  const deckFwd = [Math.sin(A.yaw), Math.cos(A.yaw)];
  // dock A: from the landing, over the deck and the moored boat, down the river
  // the reference plate's framing: from the landing beside the mooring (the relief's side), down the river
  // (u: downstream along the shore, v: out over the water): upstream of the deck on the landing, looking down the
  // river past the moored boat — the cylinder in the shallows on the left, the lamassu on the right
  { const r = [-deckFwd[1], deckFwd[0]], P = (u, w) => [A.shore[0] + r[0] * u + deckFwd[0] * w, A.shore[1] + r[1] * u + deckFwd[1] * w];
    const c = P(-30, -4), l = P(40, 32);
    v.push({ name: 'reference', focus: [A.shore[0], 0.5, A.shore[1]], at: [c[0], 2.6, c[1]], look: [l[0], 1, l[1]], fov: 62 }); }
  v.push({ name: 'dock-A', focus: [A.shore[0], 0.5, A.shore[1]], at: [A.shore[0] - deckFwd[0] * 6, 4.2, A.shore[1] - deckFwd[1] * 6], look: [A.tip[0] + deckFwd[0] * 40, -2, A.tip[1] + deckFwd[1] * 40] });
  const [m0, m1] = ahead(0.3);
  v.push({ name: 'mid-river', focus: [m0.x, 0.5, m0.z], at: [m0.x, 3.2, m0.z], look: [m1.x, 0, m1.z] });
  // the reach below the islands lake, toward Kurnugi (the banks rise into the moved Kurnugi highland)
  const g0 = at(0.6), g1 = at(0.66);
  v.push({ name: 'banks-cliffs', focus: [g0.x, 0.5, g0.z], at: [g0.x, 2.5, g0.z], look: [g1.x, 8, g1.z] });
  // shallows: the landing shore beside A, looking along the bank
  v.push({ name: 'shallows', focus: [A.shore[0], 0.5, A.shore[1]], at: [A.shore[0] + 14, 3.5, A.shore[1] - 6], look: [A.shore[0] - 20, -1.5, A.shore[1] - 30] });
  const d0 = at(0.72), d1 = at(0.76);
  v.push({ name: 'deep-water', focus: [d0.x, 0.5, d0.z], at: [d0.x, 5, d0.z], look: [d1.x, -3, d1.z] });
  const eFwd = [Math.sin(E.yaw), Math.cos(E.yaw)];
  v.push({ name: 'dock-E', focus: [E.shore[0], 0.5, E.shore[1]], at: [E.tip[0] + eFwd[0] * 26 + eFwd[1] * 10, 6, E.tip[1] + eFwd[1] * 26 - eFwd[0] * 10], look: [E.shore[0], 0, E.shore[1]] });
  const p0 = at(0.45), p1 = at(0.62);
  v.push({ name: 'panorama', focus: [p0.x, 0.5, p0.z], at: [p0.x - 120, 130, p0.z + 160], look: [p1.x, 0, p1.z], fov: 60 });
  return v;
})();

async function crossing(page) {
  return page.evaluate(async ({ route, eDeck }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), b = st.boat, w = st.water;
    const m = st.plan.landmarks.moorings.find(d => d.id === 'A');
    const u = m.b.hx - .6, v = m.b.hz - 4.5;
    st.place(g.hero(), g.setFacing, [m.b.cx + u * Math.cos(m.yaw) + v * Math.sin(m.yaw), .5, m.b.cz - u * Math.sin(m.yaw) + v * Math.cos(m.yaw)], m.yaw + Math.PI / 2);
    const action = document.getElementById('boat-action');
    for (let i = 0; i < 300 && action.hidden; i++) await new Promise(r => setTimeout(r, 100));
    if (action.hidden) return { error: 'boarding prompt unavailable at A' };
    action.click();
    for (let i = 0; i < 200 && !st.boatSteering(); i++) await new Promise(r => setTimeout(r, 100));
    if (!st.boatSteering()) return { error: 'boarding did not complete at A' };
    window.__sinTimeScale = 3;
    let i = 0, best = Infinity, still = 0, back = 0, last = performance.now();
    route.forEach((q, k) => { const d = Math.hypot(q[0] - b.x, q[1] - b.z); if (d < best) { best = d; i = k; } });
    const phases = { reverse: 0, turnL: 0, turnR: 0, stop: 0 };
    let tt = 0;
    // the boat lies alongside the deck (a few cm clear): after the manoeuvres, row straight out past the deck's
    // end as a player does, then follow the route (turning at the berth swings the hull into the deck)
    const out = [Math.sin(m.yaw), Math.cos(m.yaw)];
    let unberth = true;
    const eM = st.plan.landmarks.moorings.find(d => d.id === 'E');
    let coast = 0, tries = 0;
    st.testStick = boat => {
      const now = performance.now(), dt = (now - last) / 1000; last = now; tt += dt;
      // a short manoeuvre test at the start: reverse, stop, turn both ways, then the route
      if (tt < 1.4) { phases.reverse++; return { fw: -1, st: 0 }; }
      if (tt < 2.2) { phases.stop++; return { fw: 0, st: 0 }; }
      if (tt < 3.0) { phases.turnL++; return { fw: .4, st: 1 }; }
      if (tt < 3.8) { phases.turnR++; return { fw: .4, st: -1 }; }
      if (unberth && (boat.x - m.tip[0]) * out[0] + (boat.z - m.tip[1]) * out[1] > 8) unberth = false;
      if (unberth) return { fw: 1, st: 0 };
      if (Math.abs(boat.speed) < 0.12) still += dt; else still = 0;
      if (still > 1.5 && back <= 0) { back = 1.6; still = 0; }
      while (i < route.length - 1 && Math.hypot(route[i][0] - boat.x, route[i][1] - boat.z) < 30) i++;
      // arrival, like a player: row to a point alongside the outer half of the E deck (the boat's side of it),
      // let go of the oar there (the dock is offered only to an idle boat), dock when offered; else come closer
      if (i >= route.length - 1) {
        const c = Math.cos(eM.yaw), s = Math.sin(eM.yaw), side = (boat.x - eM.b.cx) * c - (boat.z - eM.b.cz) * s >= 0 ? 1 : -1;
        const off = eM.b.hx + 1.2 + Math.max(0, 3 - tries), al = eM.b.hz - 6;
        const tx = eM.b.cx + side * off * c + al * s, tz = eM.b.cz - side * off * s + al * c;
        const d = Math.hypot(tx - boat.x, tz - boat.z);
        if (back > 0 && coast <= 0) { back -= dt; return { fw: -1, st: 0 }; }
        if (coast > 0 || d < 4) {
          if (coast <= 0) coast = 5;
          coast -= dt; still = 0;
          if (st.boatCanDock()) st.requestBoatDock();
          else if (coast <= 0) tries++;
          return { fw: 0, st: 0 };
        }
        const error = Math.atan2(tx - boat.x, tz - boat.z) - boat.yaw, power = d < 25 ? .45 : 1;
        return { fw: Math.max(0, Math.cos(error)) * power, st: -Math.sin(error) * power };
      }
      const tgt = i >= route.length - 1 ? eDeck : route[i];
      if (back > 0) { back -= dt; return { fw: -1, st: 0 }; }
      const dx = tgt[0] - boat.x, dz = tgt[1] - boat.z, d = Math.hypot(dx, dz) || 1;
      if (i >= route.length - 1 && d < 12 && st.boatCanDock()) { st.requestBoatDock(); return { fw: 0, st: 0 }; }
      const error = Math.atan2(dx, dz) - boat.yaw;
      const power = i >= route.length - 1 && d < 25 ? .42 : 1;
      return { fw: Math.max(0, Math.cos(error)) * power, st: -Math.sin(error) * power };
    };
    const t0 = window.__gt, w0 = performance.now(), track = [], float = [];
    let stuck = 0, lastD = b.distance, rings0 = w ? w.stats.rings : 0;
    window.__u3shots = [];
    while (b.sailing && window.__gt - t0 < 1200 && performance.now() - w0 < 2400000) {
      await new Promise(r => setTimeout(r, 250));
      track.push([+b.x.toFixed(0), +b.z.toFixed(0), +b.speed.toFixed(2)]);
      if (w && b.node) {
        const err = Math.abs(b.node.position.y - w.heightAt(b.x, b.z) - Math.sin(performance.now() * .0016) * .012);
        float.push(+b.node.position.y.toFixed(4));
      }
      if (Math.abs(b.distance - lastD) < 0.05) stuck++; else stuck = 0;
      lastD = b.distance;
      if (stuck > 60) break;
      const frac = b.distance / 2700;
      if (window.__u3want && window.__u3want.length && frac >= window.__u3want[0]) window.__u3shots.push(window.__u3want.shift());
    }
    window.__sinTimeScale = 1;
    st.testStick = null;
    return { sailing: b.sailing, docked: b.docked, state: st.boatState(), distance: +b.distance.toFixed(1), maxSpeed: +b.maxSpeed.toFixed(2),
      gameSeconds: +(window.__gt - t0).toFixed(1), end: [+b.x.toFixed(1), +b.z.toFixed(1)], phases,
      rings: w ? w.stats.rings - rings0 : 0, heave: float.length ? [Math.min(...float), Math.max(...float)] : null, track: track.filter((_, k) => k % 10 === 0) };
  }, { route: I.ROUTE.filter((_, k) => k % 5 === 0).map(p => [p.x, p.z]), eDeck: [E.tip[0], E.tip[1]] });
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const { page, log, readyMs, error } = await open(browser);
    report.readyMs = readyMs; report.error = error;
    if (error) throw new Error('dev entry: ' + error);
    await page.evaluate(r => window.PalaceInterior.irkalla().water?.setQuality(+r, true), RUNG);
    await waitGame(page, 2);
    report.atSpawn = await info(page);
    report.programs = await programs(page);
    console.log('ready', readyMs, JSON.stringify(report.atSpawn.water), 'programs', report.programs.total, 'failed', report.programs.failed.length);
    for (const f of report.programs.failed) console.log('FAILED', f.name, f.log, f.shaders.join('\n'));
    await page.screenshot({ path: path.join(OUT, 'spawn-game-camera.jpg'), type: 'jpeg', quality: 88 });
    save();
    if (run('views')) {
      report.views = [];
      for (const v of VIEWS) {
        if (ONLY && !ONLY.split(',').includes(v.name)) continue;
        await focus(page, v.focus);
        await shot(page, 'view-' + v.name + '.jpg', v);
        report.views.push({ name: v.name, at: v.at, look: v.look, info: await info(page) });
        console.log('view', v.name, JSON.stringify(report.views[report.views.length - 1].info.water.reflection));
        save();
      }
    }
    if (opt('eval', null)) {
      // developer probe: an async function body evaluated in the page after the views' focus
      if (opt('focus', null)) await focus(page, JSON.parse(opt('focus')));
      const body = fs.readFileSync(opt('eval'), 'utf8');

      report.eval = await page.evaluate(`(async () => { ${body} })()`).catch(e => 'ERR ' + e);
      console.log('eval', JSON.stringify(report.eval, null, 1).slice(0, 6000));
      for (const v of (Array.isArray(report.eval?.shots) ? report.eval.shots : [])) {
        if (v.before) await page.evaluate(v.before);          // a probe's state for this shot (a uniform, a toggle)
        await shot(page, v.file, v);
      }
    }
    if (MODE.split(',').includes('mirror')) {
      // what the shared mirror sees (the reflection camera, drawn to the screen, upside down) from each view
      for (const v of VIEWS) {
        if (ONLY && !ONLY.split(',').includes(v.name)) continue;
        await focus(page, v.focus);
        await shot(page, 'view-' + v.name + '.jpg', v);
        const data = await page.evaluate(() => {
          const g = window.SinDevHub.game(), w = window.PalaceInterior.irkalla().water, cam = w.reflectionCamera();
          g.renderer.render(g.scene, cam);
          return g.renderer.domElement.toDataURL('image/jpeg', 0.92);
        });
        fs.writeFileSync(path.join(OUT, 'mirror-' + v.name + '.jpg'), Buffer.from(data.split(',')[1], 'base64'));
      }
    }
    if (run('perf')) {
      report.perf = [];
      for (const rung of [0, 2, 4]) {
        await page.evaluate(r => window.PalaceInterior.irkalla().water?.setQuality(r, true), rung);
        await focus(page, [A.shore[0], 0.5, A.shore[1]]);
        const m = await page.evaluate(async () => {
          const ts = []; let prev = performance.now();
          for (let k = 0; k < 40; k++) { await new Promise(r => requestAnimationFrame(r)); const n = performance.now(); ts.push(n - prev); prev = n; }
          ts.sort((a, b) => a - b);
          return { medianMs: +ts[20].toFixed(1), p90Ms: +ts[36].toFixed(1) };
        });
        report.perf.push({ rung, ...m, info: await info(page) });
        console.log('perf rung', rung, JSON.stringify(report.perf[report.perf.length - 1]));
        save();
      }
      await page.evaluate(r => window.PalaceInterior.irkalla().water?.setQuality(+r, true), RUNG);
    }
    if (run('cross')) {
      await focus(page, [A.shore[0], 0.5, A.shore[1]]);
      await page.evaluate(() => { window.__u3want = [0.05, 0.3, 0.55, 0.8]; });
      const shots = [];
      const poll = setInterval(async () => {
        try {
          const s = await page.evaluate(() => window.__u3shots.splice(0));
          for (const k of s) { const f = 'boat-' + Math.round(k * 100) + '.jpg'; shots.push(f); await page.screenshot({ path: path.join(OUT, f), type: 'jpeg', quality: 88 }); }
        } catch (_) {}
      }, 400);
      report.crossing = await crossing(page);
      clearInterval(poll);
      report.crossing.shots = shots;
      console.log('crossing', JSON.stringify({ ...report.crossing, track: undefined }));
      await waitGame(page, 1.5);
      await page.screenshot({ path: path.join(OUT, 'boat-docked-E.jpg'), type: 'jpeg', quality: 88 });
      // step off at E (the game's own exit), then walk a few metres up the U4 road
      report.exitE = await page.evaluate(async () => {
        const st = window.PalaceInterior.irkalla(), action = document.getElementById('boat-action');
        for (let i = 0; i < 80 && (action.hidden || !/exit|نزول|خروج|leave/i.test(action.textContent + action.dataset.kind)); i++) await new Promise(r => setTimeout(r, 100));
        const label = action.textContent;
        if (!action.hidden) action.click();
        for (let i = 0; i < 150 && st.boat.sailing; i++) await new Promise(r => setTimeout(r, 100));
        return { label, sailing: st.boat.sailing, docked: st.boat.docked, state: st.boatState() };
      });
      console.log('exit E', JSON.stringify(report.exitE));
      await waitGame(page, 1);
      report.afterExit = await info(page);
      await page.screenshot({ path: path.join(OUT, 'after-exit-E.jpg'), type: 'jpeg', quality: 88 });
      save();
    }
    report.programsEnd = await programs(page);
    report.log = log;
    console.log('errors', log.errors.length, 'notFound', log.notFound.length, 'failed', log.failed.length);
    for (const e of [...log.errors, ...log.notFound].slice(0, 20)) console.log('  ', e);
  } catch (err) {
    report.fatal = String(err && err.stack || err);
    console.error(err);
  } finally {
    save();
    await browser.close();
  }
})();
