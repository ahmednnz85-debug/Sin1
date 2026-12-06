#!/usr/bin/env node
/* The kingdom of Abzu (abzu-world.js), phase 01 blockout, in the real game (Chromium / SwiftShader).

   python3 -m http.server 8080 --bind 127.0.0.1 &
   THREE_DIR=/path/to/node_modules/three node tools/abzu-check.cjs --out abzu-check \
     [--mode views|walk|boat|transition|resume|all] [--mobile 0|1] [--only name,name]

   views       a free camera over the kingdom (no-clip): the whole map from above, each area from the air and at
               Sîn's height; renderer and memory figures at each
   walk        on foot along the authored routes (paths, stairs, entrances): every 0.5 m the game's own blocked()
               and floorAt() decide, as a player's step would
   boat        board at M1 by the real prompt; the game's stick (autopilot) rows to every mooring in turn, docks
               there by the real dock request and boards again (M1 → M2 → M3 → M4 → M5 → M6 → M1)
   transition  the normal start with a Ganzir save whose transit machine is awake: «continue», Sîn crosses the
               transit gate by the real controls; full black, the point of no return, Abzu at the arrival gate;
               memory before the black, after the release, after A1; then the save and a reload → «continue» in Abzu
   resume      the save alone: a reload with an Abzu save opens Abzu directly (continue at the saved mooring)
   Output: <out>/report.json and images. */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const A = require('../abzu-world.js');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'abzu-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html'), MODE = opt('mode', 'all');
const MOBILE = opt('mobile', '0') === '1', ONLY = opt('only', null), THREE_DIR = process.env.THREE_DIR;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
fs.mkdirSync(OUT, { recursive: true });
const report = { base: BASE, mode: MODE, mobile: MOBILE };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const run = m => MODE === 'all' || MODE.split(',').includes(m);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function context(browser, init) {
  const ctx = await browser.newContext(MOBILE
    ? { viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA }
    : { viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  const log = { errors: [], console: [] };
  page.on('pageerror', e => log.errors.push(String(e).slice(0, 400)));
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' || /Abzu|R3\]|transit/i.test(t)) log.console.push(m.type() + ': ' + t.slice(0, 300)); });
  if (MOBILE) await page.addInitScript(() => { try { Object.defineProperty(Performance.prototype, 'memory', { get() { return undefined; }, configurable: true }); } catch (e) {} });
  // game time: frames × the game's time scale (as the game's own clock advances)
  await page.addInitScript(() => {
    window.__gt = 0; let last = 0;
    const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
  if (init) await page.addInitScript(init);
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  return { ctx, page, log };
}
async function openArea(browser, level) {
  const { ctx, page, log } = await context(browser);
  const t0 = Date.now();
  await page.goto(BASE + '?dev=1&level=' + level, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 900000 });
  const error = await page.evaluate(() => window.__sinDev.error || null);
  if (!error) await page.waitForFunction(() => window.PalaceInterior.abzu?.()?.state() === 'ready', null, { timeout: 600000 });
  return { ctx, page, log, readyMs: Date.now() - t0, error };
}
const gameTime = page => page.evaluate(() => window.__gt);
async function waitGame(page, s) { const t0 = await gameTime(page); while ((await gameTime(page)) - t0 < s) await sleep(50); }
const info = (page, phase = 'abzu-check') => page.evaluate(phase => {
  const g = window.SinDevHub.game(), r = g.renderer, i = r.info, st = window.PalaceInterior.abzu?.();
  const est = window.SinProcessMemory?.estimate({ scene: g.scene, renderer: r, phase, room: 'ABZU' });
  return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length,
    cpuMB: est?.cpuMB ?? null, gpuMB: est?.gpuMB ?? null, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
    stats: st ? { gridMs: st.stats.gridMs, archMs: st.stats.archMs, resident: st.stats.resident, geometryMB: +(st.stats.geometryBytes / 1048576).toFixed(1),
      palms: st.stats.palms, trees: st.stats.trees, rocks: st.stats.rocks, gate: st.stats.gate } : null };
}, phase);

// a free camera in Abzu metres (no-clip): the terrain streams around Sîn, so he is placed under the view first
async function shot(page, file, { at, look, fov = 55, far = 3000, focus, fog = true }) {
  if (focus) {
    await page.evaluate(p => { const g = window.SinDevHub.game(), st = window.PalaceInterior.abzu(); st.place(g.hero(), v => g.setFacing(v), p, 0); }, focus);
    await waitGame(page, 0.3);
  }
  const data = await page.evaluate(({ at, look, fov, far, fog }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.abzu(), f = window.PalaceInterior.r3Frame();
    const W = p => new THREE.Vector3(f.portalX + p[0], f.floorY + p[1], f.front + p[2]);
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.3, far);
    cam.position.copy(W(at)); cam.lookAt(W(look)); cam.updateMatrixWorld();
    const keep = g.scene.fog; if (!fog) g.scene.fog = null;
    if (st.water) { st.water.frame(0, cam, g.hero()); st.water.render(true); }
    g.renderer.render(g.scene, cam);
    const url = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
    g.scene.fog = keep;
    return url;
  }, { at, look, fov, far, fog });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}

const P = A.PLAN, S = P.spawns;
const VIEWS = [
  { name: 'top', focus: [0, 1, 0], at: [0, 1050, 1], look: [0, 0, 0], fov: 50, fog: false },
  { name: 'overview-north', focus: [0, 4, 200], at: [0, 260, 470], look: [0, 0, -40], fov: 60 },
  { name: 'overview-south', focus: [0, 6, -205], at: [60, 230, -470], look: [0, 0, 60], fov: 60 },
  { name: 'A1-air', focus: [0, 4.4, 238], at: [55, 55, 300], look: [0, 4, 228], fov: 55 },
  { name: 'A1-gate', focus: [0, 4.4, 238], at: [0, 6.2, 222], look: [0, 6, 250], fov: 60 },
  { name: 'A1-lake', focus: [0, 4.4, 238], at: [0, 6.2, 246], look: [0, 0, 150], fov: 60 },
  { name: 'A2-lake', focus: [0, .5, 120], at: [-40, 30, 160], look: [10, 0, 20], fov: 60 },
  { name: 'A3-air', focus: [-170, 3, 100], at: [-100, 70, 170], look: [-190, 3, 95], fov: 58 },
  { name: 'A3-beach', focus: [-150, 1, 100], at: [-146, 2.6, 110], look: [-190, 3, 95], fov: 62 },
  { name: 'A4-air', focus: [0, 4, -5], at: [70, 60, 40], look: [0, 3, -12], fov: 55 },
  { name: 'A5-air', focus: [195, 2, -80], at: [120, 95, 0], look: [205, 0, -105], fov: 58 },
  { name: 'A5-canal', focus: [181, 2, -100], at: [181, 3.6, -96], look: [181, 1, -140], fov: 62 },
  { name: 'A6-air', focus: [-170, 2, -120], at: [-90, 90, -60], look: [-190, 12, -140], fov: 58 },
  { name: 'A6-falls', focus: [-170, 2, -110], at: [-160, 6, -112], look: [-195, 16, -150], fov: 64 },
  { name: 'A7-air', focus: [0, 15, -300], at: [80, 90, -190], look: [0, 15, -310], fov: 55 },
  { name: 'A7-approach', focus: [0, 6, -205], at: [0, 8.2, -203], look: [0, 18, -290], fov: 62 },
  { name: 'A7-hall', focus: [0, 15, -312], at: [0, 16.8, -300], look: [0, 18, -330], fov: 70 }
];

// ---- routes on foot (Abzu metres [x, y, z]; y is a hint, the floor decides)
const ROUTES = [
  ['A1 gate → stair → arrival deck', [[0, 4.4, 244], [0, 4, 226], [0, 1, 212], [0, 1, 190], [0, .5, 166]]],
  ['A3 landing → main plaza → secondary', [[-140, 1, 100], ...P.paths[0].pts.map(q => [q[0], q[2], q[1]]), [-190, 3, 100], [-182, 3, 124], ...P.paths[1].pts.map(q => [q[0], q[2], q[1]])]],
  ['A3 plaza → ruins', [[-188, 3, 80], ...P.paths[2].pts.map(q => [q[0], q[2], q[1]]), [-205, 7, 40]]],
  ['A4 landing → stair → shrine', [[29, 1, -10], [22, 1, -10], [14, 4, -10], [0, 4, -10], [0, 4.5, -18], [0, 4.5, -30], [4, 4.5, -36]]],
  ['A5 landing → central plaza → B1', [[136, 1, 75], ...P.paths[3].pts.map(q => [q[0], q[2], q[1]]), [195, 2, -60], [175, 2, -65], [160, 2, -65]]],
  ['A5 bridges and B4, B8, B2 roof', [[195, 2, -60], [215, 2, -70], [232, 2, -70], [250, 2, -70], [218, 2, -70], [210, 2, -96], [181, 2, -96], [181, 2, -116], [195, 2, -125],
    [235, 2, -125], [235, 2, -112], [235, 2, -125], [237, 2, -158], [237, 2, -170], [237, 2, -158], [210, 2, -127], [204.6, 2, -127], [204.6, 10, -144], [196, 10, -142]]],
  ['A5 grove hill', [[182, 2.6, 22], ...P.paths[4].pts.slice(1).map(q => [q[0], q[2], q[1]]), [245, 7.2, 45]]],
  ['A6 landing → cave', [[-139, 1, -115], [-150, 2, -106], [-170, 2, -95], [-189, 2, -95], [-200, 2, -95], [-212, 2, -95]]],
  ['A6 switchback → upper plaza → lookout', [[-150, 2, -110], ...P.paths[7].pts.map(q => [q[0], q[2], q[1]]), [-170, 20, -180], [-170, 25, -198]]],
  ['A6 temple road → A7 forecourt', [[-165, 20, -195], ...P.paths[8].pts.map(q => [q[0], q[2], q[1]]), [-20, 6, -222], [0, 6, -222]]],
  ['A7 quay → stair → terrace → main hall → puzzle room', [[0, 1, -184], [0, 6, -200], [0, 6, -230], [0, 15, -262], [0, 15, -280], [0, 15, -292], [0, 15, -312], [0, 15, -331], [0, 15, -345]]],
  ['A7 corridors', [[0, 15, -292], [-12, 15, -292], [-20.5, 15, -292], [-20.5, 15, -331], [20.5, 15, -331], [20.5, 15, -292], [12, 15, -292]]]
];

// ---- the boat: a route between moorings planned on the plan's own height field (4 m cells, boatClear at two yaws)
let gridCache = null;
async function grid() { if (!gridCache) gridCache = await A.buildGrid(() => Promise.resolve()); return gridCache; }
function approach(m, d) { return [m.tip[0] + Math.sin(m.yaw) * d, m.tip[1] + Math.cos(m.yaw) * d]; }
// the plain link as a player opens it: the developer hub's entry screen (while the hub is on) → «بدء اللعبة» →
// the game's own main menu with its «continue» button
async function toMenu(page) {
  const sel = '#ganzir-resume:not([hidden]), #sin-dev-gate [data-act="play"], [data-act="play"]';
  await page.waitForSelector(sel, { timeout: 300000 });
  const play = await page.$('[data-act="play"]');
  if (play && await play.isVisible()) await play.click();
  await page.waitForSelector('#ganzir-resume:not([hidden])', { timeout: 300000 });
}
async function plan(fromM, toM) {
  const g = await grid(), C = 4, x0 = -300, z0 = -400, nx = 151, nz = 201;
  const ok = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * C, z = z0 + j * C;
    // a route keeps a hull's length from every shore and deck: the pursuit below cuts its corners
    ok[j * nx + i] = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6], [4, 4], [4, -4], [-4, 4], [-4, -4]].every(([dx, dz]) => A.boatClear(g, x + dx, z + dz, 0) && A.boatClear(g, x + dx, z + dz, Math.PI / 2)) ? 1 : 0;
  }
  const cell = ([x, z]) => [Math.round((x - x0) / C), Math.round((z - z0) / C)];
  const [si, sj] = cell(approach(fromM, 10)), [ti, tj] = cell(approach(toM, 22));
  const key = (i, j) => j * nx + i, dist = new Float32Array(nx * nz).fill(Infinity), prev = new Int32Array(nx * nz).fill(-1);
  const open = [[0, si, sj]]; dist[key(si, sj)] = 0;
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [, i, j] = open.shift(), k = key(i, j);
    if (i === ti && j === tj) break;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz || !ok[key(a, b)]) continue;
      const nd = dist[k] + Math.hypot(di, dj);
      if (nd < dist[key(a, b)]) { dist[key(a, b)] = nd; prev[key(a, b)] = k; open.push([nd + Math.hypot(ti - a, tj - b), a, b]); }
    }
  }
  if (!isFinite(dist[key(ti, tj)])) return null;
  const pts = []; for (let k = key(ti, tj); k >= 0; k = prev[k]) pts.unshift([x0 + (k % nx) * C, z0 + Math.floor(k / nx) * C]);
  return pts.filter((_, k) => k % 3 === 0 || k === pts.length - 1);
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    // ------------------------------------------------------------------ views
    if (run('views')) {
      const r = report.views = { shots: [] };
      const { ctx, page, log, readyMs, error } = await openArea(browser, 'A1_ArrivalGate');
      r.readyMs = readyMs; r.error = error;
      if (error) throw new Error('dev entry: ' + error);
      await waitGame(page, 1.5);
      r.atSpawn = await info(page, 'abzu-a1');
      await page.screenshot({ path: path.join(OUT, 'spawn-A1.jpg'), type: 'jpeg', quality: 88 });
      console.log('views ready', readyMs, JSON.stringify(r.atSpawn));
      for (const v of VIEWS) {
        if (ONLY && !ONLY.split(',').includes(v.name)) continue;
        await shot(page, 'view-' + v.name + '.jpg', v);
        const i = await info(page, 'abzu-' + v.name);
        r.shots.push({ name: v.name, info: i }); save();
        console.log('view', v.name, JSON.stringify({ calls: i.calls, tris: i.triangles, geo: i.geometries, cpuMB: i.cpuMB, gpuMB: i.gpuMB }));
      }
      // every area by the developer hub (in-place teleport) at the game's own camera
      r.areas = [];
      for (const id of ['A1_ArrivalGate', 'A2_SacredLake', 'A3_PalmBeach', 'A4_SacredIsland', 'A5_SunkenCity', 'A6_WaterfallValley', 'A7_TempleOfEnki']) {
        await page.evaluate(id => window.SinDevHub.go(id), id);
        await waitGame(page, 1.2);
        const at = await page.evaluate(() => { const g = window.SinDevHub.game(), f = window.PalaceInterior.r3Frame(), h = g.hero().position, st = window.PalaceInterior.abzu();
          const x = h.x - f.portalX, y = h.y - f.floorY, z = h.z - f.front; return { at: [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], blocked: st.blockedAt(x, z, y) }; });
        await page.screenshot({ path: path.join(OUT, 'area-' + id + '.jpg'), type: 'jpeg', quality: 86 });
        r.areas.push({ id, ...at }); save();
        console.log('area', id, JSON.stringify(at));
      }
      r.errors = log.errors; r.console = log.console.slice(0, 30); save();
      await ctx.close();
    }
    // ------------------------------------------------------------------ walk
    if (run('walk')) {
      const r = report.walk = { legs: [] };
      const { ctx, page, log, error } = await openArea(browser, 'A1_ArrivalGate');
      if (error) throw new Error('dev entry: ' + error);
      for (const [name, pts] of ROUTES) {
        if (ONLY && !ONLY.split(',').some(o => name.startsWith(o))) continue;
        const res = await page.evaluate(async ({ pts }) => {
          const g = window.SinDevHub.game(), st = window.PalaceInterior.abzu(), f = window.PalaceInterior.r3Frame(), h = g.hero();
          const frame = () => new Promise(r => requestAnimationFrame(() => r()));
          st.place(h, v => g.setFacing(v), pts[0], 0);
          await frame();
          const out = { steps: 0, blocked: [], fell: [], length: 0, minY: Infinity, maxY: -Infinity };
          let lastFrame = 0;
          for (let k = 0; k < pts.length - 1; k++) {
            const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / .5));
            for (let s = 1; s <= n; s++) {
              const lx = a[0] + (b[0] - a[0]) * s / n, lz = a[2] + (b[2] - a[2]) * s / n, wx = f.portalX + lx, wz = f.front + lz;
              const px = h.position.x - f.portalX, pz = h.position.z - f.front, py = h.position.y - f.floorY;
              const why = st.blockedAt(lx, lz, py, px, pz);
              if (why || g.blocked(wx, wz)) { out.blocked.push([+lx.toFixed(1), +lz.toFixed(1), why || st.lastBlock, +py.toFixed(2)]); continue; }
              const y = window.PalaceInterior.floorAt(wx, wz, h.position.y);
              if (h.position.y - y > 2.6) out.fell.push([+lx.toFixed(1), +lz.toFixed(1)]);
              out.length += Math.hypot(wx - h.position.x, wz - h.position.z);
              h.position.set(wx, y, wz); out.steps++;
              out.minY = Math.min(out.minY, y - f.floorY); out.maxY = Math.max(out.maxY, y - f.floorY);
              if (out.length - lastFrame > 15) { lastFrame = out.length; await frame(); }
            }
          }
          const e = h.position; out.end = [+(e.x - f.portalX).toFixed(1), +(e.y - f.floorY).toFixed(2), +(e.z - f.front).toFixed(1)];
          out.blockedCount = out.blocked.length; out.blocked = out.blocked.slice(0, 6); out.length = +out.length.toFixed(1);
          out.minY = +out.minY.toFixed(2); out.maxY = +out.maxY.toFixed(2);
          return out;
        }, { pts });
        res.name = name; r.legs.push(res); save();
        console.log('walk', name, JSON.stringify({ length: res.length, blocked: res.blockedCount, first: res.blocked[0] || null, fell: res.fell.length, end: res.end, y: [res.minY, res.maxY] }));
      }
      r.info = await info(page, 'abzu-walk'); r.errors = log.errors; save();
      await ctx.close();
    }
    // ------------------------------------------------------------------ boat
    if (run('boat')) {
      const r = report.boat = { legs: [] };
      const { ctx, page, log, error } = await openArea(browser, 'A2_SacredLake');
      if (error) throw new Error('dev entry: ' + error);
      r.atStart = await info(page, 'abzu-boat');
      const order = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M1'];
      for (let k = 0; k + 1 < order.length; k++) {
        if (ONLY && !ONLY.split(',').includes(order[k + 1])) continue;
        const from = P.moorings.find(m => m.id === order[k]), to = P.moorings.find(m => m.id === order[k + 1]);
        const route = await plan(from, to);
        if (!route) { r.legs.push({ from: from.id, to: to.id, error: 'no planned route' }); save(); continue; }
        const res = await page.evaluate(async ({ from, to, route }) => {
          const g = window.SinDevHub.game(), st = window.PalaceInterior.abzu(), b = st.boat;
          const M = id => st.plan.moorings.find(m => m.id === id), m = M(from), t = M(to);
          const wait = ms => new Promise(r => setTimeout(r, ms));
          // a test may start anywhere: the boat waits at the leg's first mooring (as after a dock there)
          if (b.docked !== from) {
            st.place(g.hero(), v => g.setFacing(v), [m.root[0] + Math.sin(m.yaw) * 2, 1, m.root[1] + Math.cos(m.yaw) * 2], m.yaw);
            const side = 1, along = 0, bp = { x: m.b.cx + side * (m.b.hx + 1.25) * Math.cos(m.yaw), z: m.b.cz - side * (m.b.hx + 1.25) * Math.sin(m.yaw) };
            st.setBoat(bp.x, bp.z, m.yaw); b.docked = from;
          }
          // Sîn on the deck by the boat, then the real boarding prompt
          const c = Math.cos(m.yaw), s = Math.sin(m.yaw), side = (b.x - m.b.cx) * c - (b.z - m.b.cz) * s >= 0 ? 1 : -1;
          const along = (b.x - m.b.cx) * s + (b.z - m.b.cz) * c, u = side * (m.b.hx - .6);
          st.place(g.hero(), v => g.setFacing(v), [m.b.cx + u * c + along * s, .5, m.b.cz - u * s + along * c], m.yaw + side * Math.PI / 2);
          const action = document.getElementById('boat-action');
          for (let i = 0; i < 300 && action.hidden; i++) await wait(100);
          if (action.hidden) return { error: 'no boarding prompt at ' + from, boat: [b.x, b.z, b.docked] };
          action.click();
          for (let i = 0; i < 200 && !st.boatSteering(); i++) await wait(100);
          if (!st.boatSteering()) return { error: 'boarding did not complete at ' + from };
          window.__sinTimeScale = 3;
          let i = 0, last = performance.now(), back = 0, still = 0, coast = 0, tries = 0, unberth = true, docked = false, final = false;
          const out = [Math.sin(m.yaw), Math.cos(m.yaw)], tc = Math.cos(t.yaw), ts = Math.sin(t.yaw);
          st.testStick = boat => {
            const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now;
            // leave the berth: bow out → row out past the deck's end; bow to the shore (it came in that way) → back out
            if (unberth && (boat.x - m.tip[0]) * out[0] + (boat.z - m.tip[1]) * out[1] > 6) unberth = false;
            if (unberth) return Math.sin(boat.yaw) * out[0] + Math.cos(boat.yaw) * out[1] >= 0 ? { fw: 1, st: 0 } : { fw: -1, st: 0 };
            if (Math.abs(boat.speed) < .12) still += dt; else still = 0;
            // aground: back off as a player does (the stroke takes a few seconds to turn into a reverse stroke)
            if (still > 2 && back <= 0) { back = 14; still = 0; }
            if (back > 0 && coast <= 0) { back -= dt; return { fw: -1, st: 0 }; }
            while (i < route.length - 1 && Math.hypot(route[i][0] - boat.x, route[i][1] - boat.z) < 14) i++;
            if (!final && i >= route.length - 1 && Math.hypot(route[i][0] - boat.x, route[i][1] - boat.z) < 16) final = true;
            if (final) {
              // alongside the outer half of the deck, on the boat's side; let go, dock when offered
              const sd = (boat.x - t.b.cx) * tc - (boat.z - t.b.cz) * ts >= 0 ? 1 : -1, off = t.b.hx + 1.3 + Math.max(0, 2 - tries * .5), al = t.b.hz - 5;
              const tx = t.b.cx + sd * off * tc + al * ts, tz = t.b.cz - sd * off * ts + al * tc, d = Math.hypot(tx - boat.x, tz - boat.z);
              if (coast > 0 || d < 4.5) {
                if (coast <= 0) coast = 5;
                coast -= dt; still = 0;
                if (st.boatCanDock()) { st.requestBoatDock(); docked = true; }
                else if (coast <= 0) tries++;
                return { fw: 0, st: 0 };
              }
              // a slow arrival: let the boat run out above 2 m/s, row gently below
              const err = Math.atan2(tx - boat.x, tz - boat.z) - boat.yaw, pw = boat.speed > 2 + d / 10 ? 0 : .45;
              return { fw: Math.max(0, Math.cos(err)) * pw, st: -Math.sin(err) * .6 };
            }
            const tgt = route[i], err = Math.atan2(tgt[0] - boat.x, tgt[1] - boat.z) - boat.yaw, near = i >= route.length - 3 && boat.speed > 6 ? .2 : 1;
            return { fw: Math.max(.15, Math.cos(err)) * near, st: -Math.sin(err) };
          };
          const t0 = window.__gt, w0 = performance.now(), d0 = b.distance;
          let stuck = 0, lastD = b.distance, track = [];
          while (b.sailing && window.__gt - t0 < 600 && performance.now() - w0 < 900000) {
            await wait(250);
            track.push([+b.x.toFixed(0), +b.z.toFixed(0)]);
            if (Math.abs(b.distance - lastD) < .05) stuck++; else stuck = 0;
            lastD = b.distance;
            if (stuck > 120) break;
          }
          window.__sinTimeScale = 1; st.testStick = null;
          for (let k = 0; k < 40 && st.boatState() !== 'docked' && b.sailing === false && st.boatSteering(); k++) await wait(100);
          await wait(800);
          const h = g.hero().position, f = window.PalaceInterior.r3Frame();
          return { sailing: b.sailing, docked: b.docked, state: st.boatState(), requested: docked, tries, distance: +(b.distance - d0).toFixed(1), gameSeconds: +(window.__gt - t0).toFixed(1),
            end: [+b.x.toFixed(1), +b.z.toFixed(1)], hero: [+(h.x - f.portalX).toFixed(1), +(h.y - f.floorY).toFixed(2), +(h.z - f.front).toFixed(1)],
            heroBlocked: st.blockedAt(h.x - f.portalX, h.z - f.front, h.y - f.floorY), track: track.filter((_, k) => k % 8 === 0) };
        }, { from: from.id, to: to.id, route });
        res.from = from.id; res.to = to.id; res.routePoints = route.length; r.legs.push(res); save();
        console.log('boat', from.id, '→', to.id, JSON.stringify({ docked: res.docked, sailing: res.sailing, state: res.state, dist: res.distance, s: res.gameSeconds, hero: res.hero, heroBlocked: res.heroBlocked, error: res.error }));
      }
      r.info = await info(page, 'abzu-boat-end'); r.errors = log.errors; r.console = log.console.slice(0, 30); save();
      await ctx.close();
    }
    // ------------------------------------------------------------------ transition (normal play, real save)
    if (run('transition')) {
      const r = report.transition = {};
      const { ctx, page, log } = await context(browser, () => {
        if (sessionStorage.getItem('abzu-check-seeded')) return;
        sessionStorage.setItem('abzu-check-seeded', '1');
        localStorage.setItem('sin:ganzir-sealed:v1', JSON.stringify({ sealed: true, throneOpen: true, transitActive: true }));
        localStorage.removeItem('sin:abzu-world:v1');
      });
      await page.goto(BASE, { waitUntil: 'load' });
      await toMenu(page);
      r.menuLabel = await page.textContent('#ganzir-resume');
      await page.click('#ganzir-resume');
      await page.waitForFunction(() => window.PalaceInterior?.irkalla?.()?.state?.() === 'ready' && window.PalaceInterior.state() === 'R3', null, { timeout: 900000 });
      await waitGame(page, 1);
      // to the transit chamber (its registered spawn), wait for the machine, face the gate
      const spawn = await page.evaluate(async () => { await window.SinDevHub.catalog(); return window.SinDevHub.area('U7_TransitChamber').spawn; });
      await page.evaluate(s => { const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(); st.place(g.hero(), v => g.setFacing(v), s.irk, s.yaw || 0); }, spawn);
      await page.waitForFunction(() => { const a = window.PalaceInterior.irkalla()?.ganzirTransit?.(); return a && a.gateState() === 'open'; }, null, { timeout: 600000 });
      await waitGame(page, 1);
      const before = await page.evaluate(() => {
        const g = window.SinDevHub.game(), a = window.PalaceInterior.irkalla().ganzirTransit(), room = g.scene.getObjectByName('U7_TransitDressing');
        const e = a.inspect(); room.updateWorldMatrix(true, false);
        const safe = room.localToWorld(new THREE.Vector3(0, 0, e.plane - 2.4)), into = room.localToWorld(new THREE.Vector3(0, 0, e.plane + 2));
        const h = g.hero(); h.position.set(safe.x, window.PalaceInterior.floorAt(safe.x, safe.z, h.position.y + 2), safe.z);
        g.setFacing(Math.atan2(into.x - safe.x, into.z - safe.z));
        return { phase: e.phase, gate: e.gate, plane: e.plane };
      });
      r.before = before;
      await waitGame(page, .8);
      await page.screenshot({ path: path.join(OUT, 'transition-0-before.jpg'), type: 'jpeg', quality: 86 });
      r.memoryBeforeBlack = await info(page, 'abzu-transition-before');
      // the real controls: hold forward into the ring
      await page.keyboard.down('KeyW');
      const crossed = await page.waitForFunction(() => { const a = window.PalaceInterior.irkalla?.()?.ganzirTransit?.(); const e = a?.inspect(); return e && (e.phase === 'cross' || e.phase === 'black' || e.phase === 'beyond'); }, null, { timeout: 60000 }).then(() => true).catch(() => false);
      await page.keyboard.up('KeyW');
      r.crossedByControls = crossed;
      if (!crossed) {
        // fallback: step through the plane along the lane (the crossing check reads frame to frame positions)
        await page.evaluate(async () => {
          const g = window.SinDevHub.game(), a = window.PalaceInterior.irkalla().ganzirTransit(), room = g.scene.getObjectByName('U7_TransitDressing'), e = a.inspect();
          for (let z = e.plane - 1.2; z < e.plane + .8 && a.inspect().phase === 'open'; z += .06) {
            const p = room.localToWorld(new THREE.Vector3(0, 0, z)), h = g.hero();
            h.position.set(p.x, window.PalaceInterior.floorAt(p.x, p.z, h.position.y + .5), p.z);
            await new Promise(r => requestAnimationFrame(r));
          }
        });
      }
      const t0 = Date.now(), samples = [];
      // sample the screen through the black: the overlay, the loader state, the stage
      for (let k = 0; k < 2400; k++) {
        const s = await page.evaluate(() => {
          const u8 = document.getElementById('u8-transit-black'), cur = document.getElementById('r3-transition');
          const a = window.PalaceInterior.irkalla?.()?.ganzirTransit?.()?.inspect?.();
          return { t: performance.now(), state: window.PalaceInterior.state(), chapter: window.PalaceInterior.activeSealedChapter(), phase: a?.phase || null,
            u8: u8 ? +u8.style.opacity : null, curtain: cur ? +cur.style.opacity : null, abzu: window.PalaceInterior.abzu?.()?.state?.() || null };
        });
        samples.push(s);
        if (s.chapter === 'abzu' && s.state === 'R3' && !s.curtain) break;
        await sleep(100);
      }
      r.seconds = (Date.now() - t0) / 1000;
      // the screen is never uncovered between the crossing and Abzu: an opaque layer at every sample until Abzu fades in
      const firstAbzu = samples.findIndex(s => s.chapter === 'abzu');
      const gap = samples.slice(0, firstAbzu < 0 ? samples.length : firstAbzu).filter(s => s.phase !== 'cross' && !(s.u8 >= .999 || s.curtain >= .999));
      r.uncoveredBeforeAbzu = gap.length; r.samples = samples.filter((_, k) => k % 5 === 0).map(s => [s.state, s.chapter, s.phase, s.u8, s.curtain, s.abzu]);
      r.memory = await page.evaluate(() => window.PalaceInterior.abzuMemory());
      await waitGame(page, .4);
      await page.screenshot({ path: path.join(OUT, 'transition-1-arrival.jpg'), type: 'jpeg', quality: 86 });
      r.arrival = await page.evaluate(() => {
        const g = window.SinDevHub.game(), f = window.PalaceInterior.r3Frame(), h = g.hero().position, st = window.PalaceInterior.abzu();
        const x = h.x - f.portalX, y = h.y - f.floorY, z = h.z - f.front;
        return { at: [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], facing: +g.hero().rotation.y.toFixed(3), blocked: st.blockedAt(x, z, y), gate: st.stats.gate,
          irkalla: !!window.PalaceInterior.irkalla(), scene: g.scene.children.map(c => c.name || c.type), camera: (() => { const d = new THREE.Vector3(); g.camera.getWorldDirection(d); return { pitchDeg: +(Math.asin(-d.y) * 180 / Math.PI).toFixed(1), heading: +Math.atan2(d.x, d.z).toFixed(3) }; })(),
          save: JSON.parse(localStorage.getItem(window.SinAbzu.SAVE) || 'null') };
      });
      r.afterA1 = await info(page, 'abzu-after-a1');
      await waitGame(page, 3);
      await page.screenshot({ path: path.join(OUT, 'transition-2-settled.jpg'), type: 'jpeg', quality: 86 });
      // the save: a reload offers «continue» into Abzu, and nothing of the earlier chapters loads
      const requests = [];
      page.on('request', q => requests.push(decodeURIComponent(q.url()).replace(/^https?:\/\/[^/]+\//, '')));
      await page.reload({ waitUntil: 'load' });
      await toMenu(page);
      r.reloadLabel = (await page.textContent('#ganzir-resume')).trim();
      await page.click('#ganzir-resume');
      await page.waitForFunction(() => window.PalaceInterior?.abzu?.()?.state?.() === 'ready' && window.PalaceInterior.state() === 'R3', null, { timeout: 900000 });
      await waitGame(page, 1.5);
      r.resume = await page.evaluate(() => {
        const g = window.SinDevHub.game(), f = window.PalaceInterior.r3Frame(), h = g.hero().position;
        return { chapter: window.PalaceInterior.activeSealedChapter(), at: [+(h.x - f.portalX).toFixed(1), +(h.y - f.floorY).toFixed(2), +(h.z - f.front).toFixed(1)] };
      });
      r.resumeEarlierChapterRequests = requests.filter(u => /assets\/(irkalla\/(?!u7\/transit-machine|boat)|r3|u1|palace|outdoor)/i.test(u)).slice(0, 20);
      await page.screenshot({ path: path.join(OUT, 'transition-3-continue.jpg'), type: 'jpeg', quality: 86 });
      r.errors = log.errors; r.console = log.console.slice(0, 40); save();
      console.log('transition', JSON.stringify({ crossedByControls: r.crossedByControls, seconds: r.seconds, uncovered: r.uncoveredBeforeAbzu, arrival: r.arrival?.at, blocked: r.arrival?.blocked, camera: r.arrival?.camera,
        save: r.arrival?.save, reload: r.reloadLabel, resume: r.resume, memory: r.memory, errors: log.errors.length }));
      await ctx.close();
    }
  } finally {
    save();
    await browser.close();
  }
})().catch(e => { console.error(e); report.fatal = String(e.stack || e); save(); process.exit(1); });
