#!/usr/bin/env node
/* Irkalla_World (phase 01 greybox) in the real game, Chromium / SwiftShader.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/irkalla-check.cjs --out irkalla-check [--mode cross|areas|traverse|all]

   cross     the point of no return from the real U1-03 (the Guardian already defeated in the dev save, so the
             gate stands open): Sîn walks through the open gate; the chapter switches to Irkalla; U1 and every
             earlier resource is released (renderer memory, scene roots, asset requests after the crossing);
             walking back is impossible
   areas     ?dev=1&level=<id> for every Irkalla area (from the registry): ready time, spawn, collision,
             Sîn's view, an aerial view of the area, short real walk with the keyboard
   traverse  the whole kingdom: on foot over the west routes to mooring A (the game's own collision and
             ground queries, step by step), the test boat A → E along the Hubur (sailing physics, hull
             clearance, moorings), on foot from E through Kurnugi, the Seven Gates, the dais into the
             Ganzir throne hall; streaming residency and memory along the way, then repeated round trips
             for accumulation; aerial plan views
   Output: <out>/report.json and <out>/*.jpg */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'irkalla-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html'), MODE = opt('mode', 'all');
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(OUT, { recursive: true });
const report = { started: new Date().toISOString(), base: BASE };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const I = require('../irkalla-world.js');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

async function open(browser, level, { init } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
  const page = await ctx.newPage();
  const log = { errors: [], requests: [] };
  page.on('pageerror', e => log.errors.push(String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error') log.errors.push('console: ' + m.text().slice(0, 300)); });
  page.on('request', r => log.requests.push({ t: Date.now(), url: decodeURIComponent(r.url()).replace(/^https?:\/\/[^/]+\//, '').split('?')[0] }));
  await page.addInitScript(() => {
    try { Object.defineProperty(Performance.prototype, 'memory', { get() { return undefined; }, configurable: true }); Object.defineProperty(Navigator.prototype, 'platform', { get() { return 'iPhone'; }, configurable: true }); } catch (e) {}
    window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  if (init) await page.addInitScript(init);
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const t0 = Date.now();
  await page.goto(BASE + '?dev=1&level=' + level, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 900000 });
  const error = await page.evaluate(() => window.__sinDev.error || null);
  return { ctx, page, log, readyMs: Date.now() - t0, error };
}
const gameTime = page => page.evaluate(() => window.__gt);
async function waitGame(page, s) { const t0 = await gameTime(page); while ((await gameTime(page)) - t0 < s) await sleep(50); }
const info = page => page.evaluate(() => {
  const r = window.SinDevHub.game().renderer, i = r.info, st = window.PalaceInterior.irkalla?.();
  const scene = window.SinDevHub.game().scene, est = window.SinProcessMemory?.estimate({ scene, renderer: r, phase: 'irkalla-check', room: 'IRK' });
  return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length,
    cpuMB: est?.cpuMB ?? null, gpuMB: est?.gpuMB ?? null, roots: scene.children.map(n => n.name || n.type),
    chapter: window.PalaceInterior.activeSealedChapter?.(), state: window.PalaceInterior.state(),
    stream: st ? { resident: { ...st.stats.resident }, bytes: st.stats.geometryBytes, peak: st.stats.peakBytes, built: st.stats.built, disposed: st.stats.disposed, maxBuildMs: +st.stats.maxBuildMs.toFixed(2), gridMs: st.stats.gridMs } : null };
});
const heroLocal = page => page.evaluate(() => {
  const st = window.PalaceInterior.irkalla?.(), h = window.SinDevHub.game().hero(), f = window.PalaceInterior.r3Frame();
  if (!st) return null;
  return st.local(h.position.x - f.portalX, h.position.y - f.floorY, h.position.z - f.front).map(v => +v.toFixed(2));
});
// an aerial render with its own camera, captured in the same task as the render
async function aerial(page, file, { at, look, fov = 50, far = 4000, hideHUD = true }) {
  const data = await page.evaluate(({ at, look, fov, far }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 1, far);
    cam.position.copy(toW(at)); cam.lookAt(toW(look));
    const fog = g.scene.fog; g.scene.fog = null;
    g.renderer.render(g.scene, cam);
    const url = g.renderer.domElement.toDataURL('image/jpeg', 0.86);
    g.scene.fog = fog;
    return url;
  }, { at, look, fov, far });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}

// the whole kingdom from straight above, orthographic, north (local -Z) at the top as in both references
async function ortho(page, file, { w = 1440, h = 1200 } = {}) {
  const data = await page.evaluate(({ w, h }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.OrthographicCamera(-1200, 1200, 1000, -1000, 1, 5000);
    const centre = toW([0, 0, -1000]), north = toW([0, 0, -2000]).sub(toW([0, 0, 0])).normalize();
    cam.position.copy(centre).add(new THREE.Vector3(0, 2500, 0)); cam.up.copy(north); cam.lookAt(centre);
    cam.updateProjectionMatrix();
    const r = g.renderer, size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio(), fog = g.scene.fog;
    g.scene.fog = null; r.setPixelRatio(1); r.setSize(w, h, false);
    r.render(g.scene, cam);
    const url = r.domElement.toDataURL('image/png');
    r.setSize(size.x, size.y, false); r.setPixelRatio(ratio); g.scene.fog = fog;
    return url;
  }, { w, h });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    // ------------------------------------------------------------------ cross
    if (MODE === 'cross' || MODE === 'all') {
      const r = report.cross = {};
      const init = () => { try { localStorage.setItem('sin-dev:sin:irkalla-covenant:v1', JSON.stringify({ defeated: true, seen: true, health: 100, pose: null })); } catch (e) {} };
      const { ctx, page, log, readyMs, error } = await open(browser, 'U1-03', { init });
      r.readyMs = readyMs; r.error = error;
      await waitGame(page, 1.5);
      r.before = await info(page);
      r.gate = await page.evaluate(() => window.PalaceInterior.encounter()?.debug?.().phase);
      await page.screenshot({ path: path.join(OUT, 'cross-1-u1-gate.jpg'), type: 'jpeg', quality: 80 });
      // walk to the gate and through it (the spawn faces the gate)
      const t0 = Date.now();
      await page.keyboard.down('KeyW');
      let crossedAt = null;
      for (let k = 0; k < 900; k++) {
        const s = await page.evaluate(() => [window.PalaceInterior.state(), window.PalaceInterior.activeSealedChapter?.()]);
        if (s[1] === 'irkalla' || /R3_FADING_OUT|R3_BLACK/.test(s[0])) { crossedAt = (Date.now() - t0) / 1000; break; }
        await sleep(200);
      }
      await page.keyboard.up('KeyW');
      r.crossedAfterSeconds = crossedAt;
      const reqMark = log.requests.length;
      await page.waitForFunction(() => window.PalaceInterior.state() === 'R3' && window.PalaceInterior.activeSealedChapter() === 'irkalla', null, { timeout: 600000 });
      await waitGame(page, 1.2);
      r.after = await info(page);
      r.memory = await page.evaluate(() => window.PalaceInterior.irkallaMemory());
      r.heroLocal = await heroLocal(page);
      r.requestsAfterCrossing = [...new Set(log.requests.slice(reqMark).map(q => q.url).filter(u => /^(assets|data)\//.test(u)))];
      r.saved = await page.evaluate(() => localStorage.getItem('sin:irkalla-world:v1'));
      await page.screenshot({ path: path.join(OUT, 'cross-2-irkalla-arrival.jpg'), type: 'jpeg', quality: 80 });
      // try to walk back through the threshold
      await page.keyboard.down('KeyS'); await waitGame(page, 4); await page.keyboard.up('KeyS');
      r.afterBackwards = await heroLocal(page);
      r.backBlocked = r.afterBackwards[2] < 0;
      r.errors = log.errors;
      save();
      await ctx.close();
      console.log('cross', JSON.stringify({ gate: r.gate, crossed: r.crossedAfterSeconds, before: r.before.geometries + 'g/' + r.before.textures + 't', after: r.after.geometries + 'g/' + r.after.textures + 't', roots: r.after.roots, requests: r.requestsAfterCrossing, back: r.afterBackwards, errors: r.errors.length }));
    }
    // ------------------------------------------------------------------ ortho
    if (MODE === 'ortho' || MODE === 'all') {
      const { ctx, page, log, error } = await open(browser, 'U3_HuburRiver');
      if (!error) { await waitGame(page, 1); await ortho(page, 'ortho-kingdom.png'); }
      report.ortho = { error, errors: log.errors }; save();
      await ctx.close();
      console.log('ortho', error || 'ok');
    }
    // ------------------------------------------------------------------ areas
    if (MODE === 'areas' || MODE === 'all') {
      report.areas = [];
      for (const [id] of I.AREAS) {
        const { ctx, page, log, readyMs, error } = await open(browser, id);
        const r = { id, readyMs, error };
        if (!error) {
          await waitGame(page, 1);
          r.spawn = await heroLocal(page);
          r.info = await info(page);
          await page.screenshot({ path: path.join(OUT, 'area-' + id + '-sin.jpg'), type: 'jpeg', quality: 80 });
          const [x, y, z] = r.spawn;
          await aerial(page, 'area-' + id + '-aerial.jpg', { at: [x + 160, y + 140, z + 160], look: [x, y, z] });
          await page.keyboard.down('KeyW'); await waitGame(page, 2.5); await page.keyboard.up('KeyW');
          const after = await heroLocal(page);
          r.walked = +Math.hypot(after[0] - x, after[2] - z).toFixed(2);
          r.blockAfterWalk = await page.evaluate(() => window.PalaceInterior.irkalla().lastBlock || null);
        }
        r.errors = log.errors;
        report.areas.push(r); save();
        console.log('area', id, JSON.stringify({ readyMs, error, spawn: r.spawn, walked: r.walked, calls: r.info?.calls, tris: r.info?.triangles, geo: r.info?.geometries, errors: log.errors.length }));
        await ctx.close();
      }
    }
    // ------------------------------------------------------------------ traverse
    if (MODE === 'traverse' || MODE === 'all') {
      const r = report.traverse = { legs: [] };
      const { ctx, page, log, readyMs, error } = await open(browser, 'U2_ReturnlessRoad');
      r.readyMs = readyMs; r.error = error;
      r.start = await info(page);
      // on foot along a route of local points: every 0.5 m the game's own blocks() and floorAt() decide
      async function walk(name, pts) {
        const res = await page.evaluate(async ({ pts }) => {
          const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame(), h = g.hero();
          const W = (x, y, z) => { const s = st.toStage(x, y, z); return [f.portalX + s[0], f.floorY + s[1], f.front + s[2]]; };
          const frame = () => new Promise(r => requestAnimationFrame(() => r()));
          const out = { steps: 0, blocked: [], minY: Infinity, maxY: -Infinity, fell: 0, length: 0 };
          let p = W(pts[0][0], pts[0][1], pts[0][2]);
          h.position.set(p[0], window.PalaceInterior.floorAt(p[0], p[2], p[1] + 0.3), p[2]);
          let lastFrame = 0;
          for (let k = 0; k < pts.length - 1; k++) {
            const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.5));
            for (let s = 1; s <= n; s++) {
              const lx = a[0] + (b[0] - a[0]) * s / n, lz = a[2] + (b[2] - a[2]) * s / n, w = W(lx, 0, lz);
              if (g.blocked(w[0], w[2])) { out.blocked.push([+lx.toFixed(1), +lz.toFixed(1), st.lastBlock]); continue; }
              const y = window.PalaceInterior.floorAt(w[0], w[2], h.position.y);
              out.length += Math.hypot(w[0] - h.position.x, w[2] - h.position.z);
              h.position.set(w[0], y, w[2]);
              out.steps++;
              const ly = y - f.floorY - st.toStage(0, 0, 0)[1];
              out.minY = Math.min(out.minY, ly); out.maxY = Math.max(out.maxY, ly);
              if (out.length - lastFrame > 12) { lastFrame = out.length; await frame(); }
            }
          }
          out.end = st.local(h.position.x - f.portalX, h.position.y - f.floorY, h.position.z - f.front).map(v => +v.toFixed(1));
          out.blockedCount = out.blocked.length; out.blocked = out.blocked.slice(0, 8);
          out.length = +out.length.toFixed(1);
          return out;
        }, { pts });
        res.name = name; res.info = await info(page);
        r.legs.push(res); save();
        console.log('leg', name, JSON.stringify({ length: res.length, steps: res.steps, blocked: res.blockedCount, first: res.blocked, end: res.end, resident: res.info.stream.resident, geo: res.info.geometries }));
        return res;
      }
      const P = id => I.PATHS.find(p => p.id === id).pts.map(q => [q[0], q[2], q[1]]);
      // points authored in the Kurnugi block's own frame (the east before the compaction) → kingdom (irkalla-world.js KURNUGI)
      const K = (x, y, z) => { const [a, b] = I.KURNUGI.toKingdom(x, z); return [a, y, b]; };
      const deck = id => { const m = I.PLAN.landmarks.moorings.find(q => q.id === id); return m; };
      const A = deck('A'), E = deck('E');
      const onDeck = (m, d) => [m.shore[0] + Math.sin(m.yaw) * d, 0.5, m.shore[1] + Math.cos(m.yaw) * d];
      // west: corridor, ridge, lookout, descent, landing, onto the A deck
      await walk('west: threshold → U2 → A deck', [...P('U2-corridor').slice(1), ...P('U2-ridge').slice(1), [-322, 45, -184], ...P('U2-descent'), [-748, 4, -414], onDeck(A, -2), onDeck(A, 10)]);
      await aerial(page, 'aerial-west.jpg', { at: [-200, 520, 260], look: [-480, 10, -420], fov: 55 });
      // the boat: board at A, autopilot along the measured route, dock at E
      const boatRun = await page.evaluate(async ({ route, eDeck }) => {
        const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), b = st.boat;
        const m = st.plan.landmarks.moorings.find(d => d.id === 'A');
        const u = m.b.hx - .6, v = m.b.hz - 4.5;
        st.place(g.hero(), g.setFacing, [m.b.cx + u * Math.cos(m.yaw) + v * Math.sin(m.yaw), .5,
          m.b.cz - u * Math.sin(m.yaw) + v * Math.cos(m.yaw)], m.yaw + Math.PI / 2);
        const action = document.getElementById('boat-action');
        for (let i = 0; i < 180 && action.hidden; i++) await new Promise(r => setTimeout(r, 100));
        if (action.hidden) throw new Error('Boarding prompt unavailable at A');
        action.click();
        for (let i = 0; i < 120 && !st.boatSteering(); i++) await new Promise(r => setTimeout(r, 100));
        if (!st.boatSteering()) throw new Error('Sîn did not complete boarding at A');
        window.__sinTimeScale = 4;
        // from the route point nearest the boat, steer toward the point 30 m ahead; at the end, toward the E deck.
        // Like a player: when the bow touches the shallows, back off for a moment and turn.
        let i = 0, best = Infinity, still = 0, back = 0, last = performance.now();
        // the boat lies alongside the deck (a few cm clear): first row straight out past the deck's end, as a
        // player does, then follow the route (turning at the berth swings the hull into the deck)
        const out = [Math.sin(m.yaw), Math.cos(m.yaw)];
        let unberth = true;
        const eM = st.plan.landmarks.moorings.find(d => d.id === 'E');
        let coast = 0, tries = 0;
        route.forEach((q, k) => { const d = Math.hypot(q[0] - b.x, q[1] - b.z); if (d < best) { best = d; i = k; } });
        st.testStick = boat => {
          const now = performance.now(), dt = (now - last) / 1000; last = now;
          if (Math.abs(boat.speed) < 0.12) still += dt; else still = 0;
          if (still > 1.5 && back <= 0) { back = 1.6; still = 0; }
          if (unberth && (boat.x - m.tip[0]) * out[0] + (boat.z - m.tip[1]) * out[1] > 8) unberth = false;
          if (unberth) return { fw: 1, st: 0 };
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
          if (back > 0) {
            back -= dt;
            return { fw: -1, st: 0 };
          }
          const dx = tgt[0] - boat.x, dz = tgt[1] - boat.z, d = Math.hypot(dx, dz) || 1;
          if (i >= route.length - 1 && d < 12 && st.boatCanDock()) {
            st.requestBoatDock();
            return { fw: 0, st: 0 };
          }
          const error = Math.atan2(dx, dz) - boat.yaw;
          const power = i >= route.length - 1 && d < 25 ? .42 : 1;
          return { fw: Math.max(0, Math.cos(error)) * power, st: -Math.sin(error) * power };
        };
        const t0 = window.__gt, w0 = performance.now(), track = [];
        let stuck = 0, lastD = b.distance;
        while (b.sailing && window.__gt - t0 < 900 && performance.now() - w0 < 1500000) {
          await new Promise(r => setTimeout(r, 250));
          track.push([+b.x.toFixed(0), +b.z.toFixed(0), +b.speed.toFixed(2)]);
          if (Math.abs(b.distance - lastD) < 0.05) stuck++; else stuck = 0;
          lastD = b.distance;
          if (stuck > 40) break;
        }
        window.__sinTimeScale = 1;
        st.testStick = null;
        return { sailing: b.sailing, docked: b.docked, distance: +b.distance.toFixed(1), maxSpeed: +b.maxSpeed.toFixed(2), gameSeconds: +(window.__gt - t0).toFixed(1),
          end: [+b.x.toFixed(1), +b.z.toFixed(1)], track: track.filter((_, k) => k % 8 === 0) };
      }, { route: I.ROUTE.filter((_, k) => k % 5 === 0).map(p => [p.x, p.z]), eDeck: [E.tip[0], E.tip[1]] });
      r.boat = boatRun; r.boatInfo = await info(page); save();
      console.log('boat', JSON.stringify({ ...boatRun, track: undefined }));
      await page.screenshot({ path: path.join(OUT, 'boat-arrival-E.jpg'), type: 'jpeg', quality: 80 });
      // east: from the E deck through Kurnugi, the Seven Gates, the dais and into the throne hall
      const east = [onDeck(E, 6), onDeck(E, -3), ...P('U4-road'), ...P('U5-a').slice(1), ...P('U5-b').slice(1), ...P('U5-c').slice(1),
        ...P('U5-d').slice(1), ...P('U5-e').slice(1), ...P('U5-f').slice(1), ...P('U5-g').slice(1), ...P('U6-ramp').slice(1),
        K(860, 52, -240), K(880, 52, -205), ...P('U7-road'), K(1030, 58, -160), K(1060, 58, -160), K(1086, 58, -160)];
      await walk('east: E deck → Kurnugi → seven gates → dais → Ganzir hall', east);
      await page.screenshot({ path: path.join(OUT, 'east-ganzir-hall.jpg'), type: 'jpeg', quality: 80 });
      // the dais by its ramp (from the court onto the top) and off the edge (must be blocked)
      const dais = I.PLAN.landmarks.dais, ramp = dais.ramps[0].b;
      await walk('dais ramp up', [[dais.x + Math.sin(dais.ramps[0].a) * 34, 52, dais.z + Math.cos(dais.ramps[0].a) * 34], [ramp.cx, 53, ramp.cz], [dais.x, 54, dais.z]]);
      r.offEdge = await page.evaluate(({ dais }) => {
        const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
        const W = (x, z) => { const s = st.toStage(x, 0, z); return [f.portalX + s[0], f.front + s[2]]; };
        const [x, z] = W(dais.x + 15.3, dais.z - 3);
        return { blocked: g.blocked(x, z), why: st.lastBlock };
      }, { dais: { x: dais.x, z: dais.z } });
      // aerial views of the east
      await aerial(page, 'aerial-gates.jpg', { at: K(520, 420, -160), look: K(720, 30, -620), fov: 55 });
      await aerial(page, 'aerial-ganzir.jpg', { at: K(880, 120, -40), look: K(1080, 70, -160), fov: 50 });
      await aerial(page, 'aerial-kurnugi.jpg', { at: K(620, 220, -760), look: K(848, 18, -1150), fov: 55 });
      // round trips: the far end and back, three times (streaming load / release, accumulation)
      r.cycles = [];
      for (let k = 0; k < 3; k++) {
        await walk('cycle ' + k + ' → U4', [K(1086, 58, -160), K(1004, 58, -164), ...P('U7-road').reverse(), K(860, 52, -240), ...P('U6-ramp').reverse(), ...P('U5-g').reverse().slice(1), ...P('U5-f').reverse().slice(1), ...P('U5-e').reverse().slice(1), ...P('U5-d').reverse().slice(1), ...P('U5-c').reverse().slice(1), ...P('U5-b').reverse().slice(1), ...P('U5-a').reverse().slice(1)]);
        await walk('cycle ' + k + ' → Ganzir', [I.ANCHOR.U4.slice(), ...P('U5-a').slice(1), ...P('U5-b').slice(1), ...P('U5-c').slice(1), ...P('U5-d').slice(1), ...P('U5-e').slice(1), ...P('U5-f').slice(1), ...P('U5-g').slice(1), ...P('U6-ramp').slice(1), K(860, 52, -240), K(880, 52, -205), ...P('U7-road'), K(1086, 58, -160)]);
        await waitGame(page, 1);
        r.cycles.push(await info(page)); save();
      }
      await aerial(page, 'aerial-kingdom.jpg', { at: [(I.WORLD.minX + I.WORLD.maxX) / 2, 2300, 600], look: [(I.WORLD.minX + I.WORLD.maxX) / 2, 0, -1000], fov: 60, far: 6000 });
      r.errors = log.errors;
      save();
      await ctx.close();
    }
  } catch (e) { report.fatal = String(e && e.stack || e).slice(0, 800); console.error(e); }
  save();
  await browser.close();
})();
