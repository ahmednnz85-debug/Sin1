#!/usr/bin/env node
/* U4 — Kurnugi, the Land of No Return, in the real game (Chromium / SwiftShader).

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/irkalla-u4-check.cjs --out u4-check [--mode views|walk|all] [--views a,b]
     [--swap DIR]  (irkalla-u4.js and irkalla-terrain.js from DIR: the same cameras over an earlier version)

   Opens ?dev=1&level=U4_Kurnugi (the direct entry), waits for the Kurnugi set to be resident, then
   views   the game camera at the spawn (Sîn's view), then fixed review cameras in the U4 frame: the reference
           framing (high, over the river, toward the front wall and its gate), the causeway at Sîn's height, the
           central axis, the side quarters, the temple stair, a free-fly panorama and a top view
   walk    on foot every 0.5 m with the game's own blocked() / floorAt(): E deck → U4 road → the gate → the axis →
           the stair; U5-a, U4-east, U4-west out of the walls
   Output: <out>/report.json and <out>/*.jpg (frame times under SwiftShader are relative only, not a phone) */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'u4-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html'), MODE = opt('mode', 'all');
const W = +opt('width', 1280), Hh = +opt('height', 720);
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(OUT, { recursive: true });
const report = { started: new Date().toISOString(), base: BASE, viewport: [W, Hh] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const I = require('../irkalla-world.js');
const U4 = require('../irkalla-u4.js');
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const run = MODE === 'all' ? () => true : m => MODE.split(',').includes(m);
const ONLY = opt('views', null);
const a = I.ANCHOR.U4;
// a point of the U4 frame (u across the axis, v along it into the city, y above the plaza) in Irkalla space
const P = (u, v, y = 0) => { const [x, z] = U4.point(a, u, v); return [x, a[1] + y, z]; };
// the same over the ground (the terrain as the game builds it): G(u, v, h) stands h metres above it
const grid = I.createGrid(); I.fillRows(grid, 0, grid.nz); U4.terrain(a, grid, I);
const G = (u, v, h = 1.8) => { const [x, z] = U4.point(a, u, v); return [x, I.sampleGrid(grid, x, z) + h, z]; };

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], failed: [], notFound: [] };
  page.on('pageerror', e => log.errors.push(String(e).slice(0, 400)));
  page.on('console', m => {
    if (m.type() === 'error') log.errors.push('console: ' + m.text().slice(0, 400));
    if (m.type() === 'warning' && /shader|program|irk|u4|texture|gltf|ktx/i.test(m.text())) log.warnings.push(m.text().slice(0, 300));
    // past the phone's texture units (below) a program does not link on an iPhone: the ground vanishes
    if (/texture units/i.test(m.text())) log.errors.push('iPhone limit: ' + m.text().slice(0, 300));
  });
  page.on('requestfailed', r => log.failed.push(r.url().slice(-140)));
  page.on('response', r => { if (r.status() >= 400) log.notFound.push(r.status() + ' ' + decodeURIComponent(r.url()).slice(-140)); });
  await page.addInitScript(() => {
    try { Object.defineProperty(Performance.prototype, 'memory', { get() { return undefined; }, configurable: true }); } catch (_) {}
    // an iPhone's GPU: 16 texture units per fragment shader (this browser has more); three.js warns past it
    for (const C of [self.WebGL2RenderingContext, self.WebGLRenderingContext].filter(Boolean)) {
      const get = C.prototype.getParameter;
      C.prototype.getParameter = function (p) { const v = get.call(this, p); return p === 0x8872 ? Math.min(16, v) : v; };
    }
    window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  // --swap DIR: serve these modules from DIR instead (the same cameras over an earlier Kurnugi, for comparisons)
  const SWAP = opt('swap', null);
  if (SWAP) for (const f of ['irkalla-u4.js', 'irkalla-terrain.js'])
    await page.route(new RegExp('/' + f.replace('.', '\\.') + '(\\?.*)?$'), r => r.fulfill({ path: path.join(SWAP, f), contentType: 'text/javascript' }));
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const t0 = Date.now();
  await page.goto(BASE + '?dev=1&level=U4_Kurnugi', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 900000 });
  const error = await page.evaluate(() => window.__sinDev.error || null);
  if (!error) await page.waitForFunction(() => { const st = window.PalaceInterior.irkalla?.(); return st && st.state() === 'ready'; }, null, { timeout: 600000 });
  return { ctx, page, log, readyMs: Date.now() - t0, error };
}
const gameTime = page => page.evaluate(() => window.__gt);
async function waitGame(page, s) { const t0 = await gameTime(page); while ((await gameTime(page)) - t0 < s) await sleep(50); }
const info = page => page.evaluate(() => {
  const g = window.SinDevHub.game(), r = g.renderer, i = r.info, st = window.PalaceInterior.irkalla?.();
  const est = window.SinProcessMemory?.estimate({ scene: g.scene, renderer: r, phase: 'u4-check', room: 'IRK' });
  const u4 = st?.districts?.().find(d => d.id === 'U4');
  return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length,
    cpuMB: est?.cpuMB ?? null, gpuMB: est?.gpuMB ?? null, u4: u4 ? JSON.parse(JSON.stringify(u4.state)) : null };
});
const programs = page => page.evaluate(() => {
  const g = window.SinDevHub.game(), gl = g.renderer.getContext(), out = { total: 0, failed: [] };
  for (const p of g.renderer.info.programs || []) {
    out.total++;
    if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) out.failed.push({ name: p.name, log: gl.getProgramInfoLog(p.program) });
  }
  return out;
});
// the live scene from a camera given in Irkalla space (the districts' LOD and culling follow that camera)
async function shot(page, file, { at, look, fov = 55, far = 4000 }) {
  const data = await page.evaluate(({ at, look, fov, far }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.3, far);
    cam.position.copy(toW(at)); cam.lookAt(toW(look)); cam.updateMatrixWorld();
    for (let k = 0; k < 2; k++) for (const d of st.districts()) d.frame(0.3, cam);
    st.root.traverse(n => { if (n.isLOD) n.update(cam); });
    if (st.water) { st.water.frame(0, cam, g.hero()); st.water.render(true); }
    g.renderer.render(g.scene, cam);
    return g.renderer.domElement.toDataURL('image/jpeg', 0.92);
  }, { at, look, fov, far });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}
async function focus(page, p) {
  // a few frames (the world streams around Sîn in its frame loop), then wait for the sectors and the set itself
  await page.evaluate(({ p }) => { const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(); st.place(g.hero(), v => g.setFacing(v), p, 0); }, { p });
  await waitGame(page, 0.3);
  await page.evaluate(() => window.PalaceInterior.irkalla().settled());
  await page.evaluate(() => { const u4 = window.PalaceInterior.irkalla().districts().find(d => d.id === 'U4'); return u4?.ready?.(); });
  await waitGame(page, 0.15);
}

const E = I.PLAN.landmarks.moorings.find(q => q.id === 'E');
const VIEWS = [
  // the reference plate: high over the river in front of the walls, the causeway and the gate in the middle
  { name: 'reference', focus: P(0, -120), at: G(0, -300, 58), look: G(0, -70, 0), fov: 55 },
  { name: 'reference-wide', focus: P(0, -120), at: G(-50, -320, 92), look: G(0, -40, 0), fov: 62 },
  // Sîn's height: on the causeway before the gate, inside it down the axis, from the axis to the temple stair
  { name: 'landing', focus: P(2, -240), at: G(6, -280), look: G(2, -200, 6), fov: 62 },
  { name: 'approach', focus: P(0, -150), at: G(2, -192), look: G(0, -145, 9), fov: 60 },
  { name: 'causeway-high', focus: P(2, -200), at: G(70, -300, 45), look: G(0, -190, 0), fov: 60 },
  { name: 'gate-inside', focus: P(0, -120), at: G(1, -136), look: G(0, 20, 9), fov: 60 },
  { name: 'gate-axis', focus: P(0, -70), at: G(1.5, -78), look: G(0, 20, 6), fov: 60 },
  { name: 'axis-stair', focus: P(0, -20), at: G(3, -32), look: G(0, 24, 6), fov: 60 },
  { name: 'quarter-left', focus: P(-40, -60), at: G(-11, -84), look: G(-75, -20, 3), fov: 62 },
  { name: 'quarter-right', focus: P(40, -60), at: G(11, -84), look: G(80, -40, 3), fov: 62 },
  { name: 'court-left', focus: P(-60, -100), at: G(-42, -96), look: G(-95, -110, 3), fov: 62 },
  // from the temple terrace back toward the gate and the river
  { name: 'terrace-back', focus: P(0, 20), at: G(0, 21, 2), look: G(0, -140, 4), fov: 62 },
  // free flight
  { name: 'panorama', focus: P(0, -60), at: G(170, -200, 75), look: G(-10, -40, 0), fov: 60 },
  { name: 'top', focus: P(0, -60), at: G(0, -60, 340), look: G(0, -59, 0), fov: 60 }
];

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const { page, log, readyMs, error } = await open(browser);
    report.readyMs = readyMs; report.error = error;
    if (error) throw new Error('dev entry: ' + error);
    await page.evaluate(() => { const u4 = window.PalaceInterior.irkalla().districts().find(d => d.id === 'U4'); return u4?.ready?.(); });
    await waitGame(page, 2);
    report.atSpawn = await info(page);
    report.programs = await programs(page);
    console.log('ready', readyMs, JSON.stringify(report.atSpawn), 'programs', report.programs.total, 'failed', report.programs.failed.length);
    await page.screenshot({ path: path.join(OUT, 'spawn-game-camera.jpg'), type: 'jpeg', quality: 88 });
    save();
    if (run('views')) {
      report.views = [];
      for (const v of VIEWS) {
        if (ONLY && !ONLY.split(',').includes(v.name)) continue;
        await focus(page, v.focus);
        await shot(page, 'view-' + v.name + '.jpg', v);
        report.views.push({ name: v.name, at: v.at, look: v.look, info: await info(page) });
        console.log('view', v.name, JSON.stringify(report.views[report.views.length - 1].info));
        save();
      }
    }
    if (run('walk')) {
      report.walk = [];
      const path_ = id => I.PATHS.find(p => p.id === id).pts.map(q => [q[0], q[2], q[1]]);
      const onDeck = d => [E.shore[0] + Math.sin(E.yaw) * d, 0.5, E.shore[1] + Math.cos(E.yaw) * d];
      const walk = async (name, pts) => {
        const res = await page.evaluate(async ({ pts }) => {
          const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame(), h = g.hero();
          const Wd = (x, y, z) => { const s = st.toStage(x, y, z); return [f.portalX + s[0], f.floorY + s[1], f.front + s[2]]; };
          const frame = () => new Promise(r => requestAnimationFrame(() => r()));
          const out = { steps: 0, blocked: [], maxRise: 0, length: 0 };
          const p = Wd(pts[0][0], pts[0][1], pts[0][2]);
          h.position.set(p[0], window.PalaceInterior.floorAt(p[0], p[2], p[1] + 0.3), p[2]);
          let lastFrame = 0;
          for (let k = 0; k < pts.length - 1; k++) {
            const A = pts[k], B = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[2] - A[2]) / 0.5));
            for (let s = 1; s <= n; s++) {
              const lx = A[0] + (B[0] - A[0]) * s / n, lz = A[2] + (B[2] - A[2]) * s / n, w = Wd(lx, 0, lz);
              if (g.blocked(w[0], w[2])) { out.blocked.push([+lx.toFixed(1), +lz.toFixed(1), st.lastBlock]); continue; }
              const y = window.PalaceInterior.floorAt(w[0], w[2], h.position.y);
              out.maxRise = Math.max(out.maxRise, y - h.position.y);
              out.length += Math.hypot(w[0] - h.position.x, w[2] - h.position.z);
              h.position.set(w[0], y, w[2]);
              out.steps++;
              if (out.length - lastFrame > 15) { lastFrame = out.length; await frame(); }
            }
          }
          out.blockedCount = out.blocked.length; out.blocked = out.blocked.slice(0, 10);
          out.length = +out.length.toFixed(1); out.maxRise = +out.maxRise.toFixed(2);
          return out;
        }, { pts });
        res.name = name;
        report.walk.push(res); save();
        console.log('walk', name, JSON.stringify(res));
      };
      const axis = [];
      for (let v = -150; v <= 4; v += 6) axis.push(P(0, v, 0));
      await walk('E deck → U4 road → Kurnugi', [onDeck(6), onDeck(-3), ...path_('U4-road')]);
      await walk('U5-a out of the walls', path_('U5-a'));
      await walk('U4-east', path_('U4-east'));
      await walk('U4-west', path_('U4-west'));
      await walk('central axis', axis.map(p => [p[0], p[1], p[2]]));
      await walk('temple stair', [P(0, 4), P(0, 12), P(0, 21), P(0, 27)]);
      for (const side of [-1, 1]) await walk('cross street ' + side, [P(0, -58), P(side * 30, -58), P(side * 60, -58)]);
    }
    if (run('gallery')) {
      // every piece of a model alone (high over the plaza, the game's sky and light), front / back / three-quarter
      const files = (opt('models', 'اسوار ارض اللاعوده.glb')).split(',');
      for (const file of files) {
        const shots = await page.evaluate(async ({ file, a }) => {
          const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
          const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
          const loader = await window.SinIrkallaAssets.gltfLoader(THREE, g.renderer);
          const gl = await loader.loadAsync('assets/' + file);
          const out = [], origin = toW([a[0], a[1] + 400, a[2]]);
          const hide = []; g.scene.traverse(o => { if (o.isMesh && o.visible) { hide.push(o); } });
          for (const o of hide) o.visible = false;
          const fog = g.scene.fog; g.scene.fog = null;
          for (const node of [...gl.scene.children]) {
            const piece = node.clone(true); piece.position.set(0, 0, 0); piece.rotation.set(0, 0, 0);
            const holder = new THREE.Group(); holder.add(piece); holder.position.copy(origin); g.scene.add(holder); holder.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(piece), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
            const r = Math.max(size.x, size.y, size.z) * 0.9 + 0.5, views = [];
            for (const [dx, dy, dz] of [[0, 0.15, 1], [0, 0.15, -1], [0.8, 0.6, 0.8], [0, 1, 0.001]]) {
              const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
              cam.position.set(c.x + dx * r * 1.6, c.y + dy * r * 1.6, c.z + dz * r * 1.6); cam.lookAt(c); cam.updateMatrixWorld();
              g.renderer.setSize(512, 512, false);
              g.renderer.render(g.scene, cam);
              views.push(g.renderer.domElement.toDataURL('image/jpeg', 0.85));
            }
            out.push({ name: node.name, size: size.toArray().map(v => +v.toFixed(2)), min: box.min.clone().sub(origin).toArray().map(v => +v.toFixed(2)), views });
            g.scene.remove(holder);
          }
          for (const o of hide) o.visible = true;
          g.scene.fog = fog;
          g.renderer.setSize(innerWidth, innerHeight, false);
          return out;
        }, { file, a });
        report.gallery = (report.gallery || []).concat(shots.map(s => ({ file, name: s.name, size: s.size, min: s.min })));
        for (const s of shots) s.views.forEach((d, k) => fs.writeFileSync(path.join(OUT, 'piece-' + s.name + '-' + k + '.jpg'), Buffer.from(d.split(',')[1], 'base64')));
        console.log('gallery', file, shots.map(s => s.name + ' ' + s.size.join('×')).join('; '));
        save();
      }
    }
    report.programsEnd = await programs(page);
    report.end = await info(page);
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
