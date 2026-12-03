#!/usr/bin/env node
/* U2 — Returnless Road (environment production) in the real game, Chromium / SwiftShader.

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tools/irkalla-u2-check.cjs --out u2-check [--mode views|walk|stream|perf|all]

   views   ?dev=1&level=U2_ReturnlessRoad: district load (time, phase, counts, colliders), Sîn's view, aerial
           views from several angles, top view of the district, close-ups of the relics (inscriptions after
           compression), the sun / sky
   walk    on foot from the threshold over the corridor, the ridge, the lookout plaza and the descent onto the
           mooring A deck (the game's own blocks() / floorAt() every 0.5 m), then a real keyboard walk on the
           plaza; relic colliders hold
   stream  repeated round trips out of and back into the district: load / release counts, renderer memory
           and textures after each cycle (no accumulation)
   perf    frame time, draw calls, triangles at fixed viewpoints (SwiftShader: relative numbers only)
   Output: <out>/report.json and <out>/*.jpg */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'u2-check'), BASE = opt('url', 'http://127.0.0.1:8080/index.html'), MODE = opt('mode', 'all');
const W = +opt('width', 852), Hh = +opt('height', 393);
const THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(OUT, { recursive: true });
const report = { started: new Date().toISOString(), base: BASE, viewport: [W, Hh] };
const save = () => fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 1));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const I = require('../irkalla-world.js');
require('../irkalla-u2.js'); const U2 = globalThis.SinIrkallaU2;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const run = (MODE === 'all') ? m => true : m => MODE.split(',').includes(m);

async function open(browser) {
  const ctx = await browser.newContext({ viewport: { width: W, height: Hh }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
  const page = await ctx.newPage();
  const log = { errors: [], warnings: [], requests: [], failed: [] };
  page.on('pageerror', e => log.errors.push(String(e).slice(0, 300)));
  page.on('console', m => { if (m.type() === 'error') log.errors.push('console: ' + m.text().slice(0, 300)); if (m.type() === 'warning' && /ktx|basis|meshopt|gltf|texture|shader|irk|u2/i.test(m.text())) log.warnings.push(m.text().slice(0, 200)); });
  page.on('requestfailed', r => log.failed.push(r.url().slice(-120)));
  page.on('response', r => { const u = decodeURIComponent(r.url()); if (/assets\/irkalla|vendor\/(basis|meshopt)/.test(u)) log.requests.push({ url: u.replace(/^https?:\/\/[^/]+\//, '').split('?')[0], status: r.status() }); });
  await page.addInitScript(() => {
    try { Object.defineProperty(Performance.prototype, 'memory', { get() { return undefined; }, configurable: true }); Object.defineProperty(Navigator.prototype, 'platform', { get() { return 'iPhone'; }, configurable: true }); } catch (e) {}
    window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f);
  });
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  const t0 = Date.now();
  await page.goto(BASE + '?dev=1&level=U2_ReturnlessRoad', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready || window.__sinDev.error), null, { timeout: 900000 });
  const error = await page.evaluate(() => window.__sinDev.error || null);
  const readyMs = Date.now() - t0;
  if (!error) await page.waitForFunction(() => { const d = window.PalaceInterior.irkalla()?.districts?.()[0]; return d && /ready|failed/.test(d.state.phase); }, null, { timeout: 600000 });
  return { ctx, page, log, readyMs, error };
}
const gameTime = page => page.evaluate(() => window.__gt);
async function waitGame(page, s) { const t0 = await gameTime(page); while ((await gameTime(page)) - t0 < s) await sleep(50); }
const info = page => page.evaluate(() => {
  const g = window.SinDevHub.game(), r = g.renderer, i = r.info, st = window.PalaceInterior.irkalla?.(), d = st?.districts?.()[0];
  const est = window.SinProcessMemory?.estimate({ scene: g.scene, renderer: r, phase: 'u2-check', room: 'IRK' });
  return { calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length,
    cpuMB: est?.cpuMB ?? null, gpuMB: est?.gpuMB ?? null,
    district: d ? { phase: d.state.phase, loads: d.state.loads, unloads: d.state.unloads, ms: d.state.ms, counts: d.state.counts, error: d.state.error } : null,
    sky: st?.sky?.() || null,
    stream: st ? { resident: { ...st.stats.resident }, bytes: st.stats.geometryBytes, peak: st.stats.peakBytes, maxBuildMs: +st.stats.maxBuildMs.toFixed(2), built: st.stats.built } : null };
});
const heroLocal = page => page.evaluate(() => {
  const st = window.PalaceInterior.irkalla?.(), h = window.SinDevHub.game().hero(), f = window.PalaceInterior.r3Frame();
  return st.local(h.position.x - f.portalX, h.position.y - f.floorY, h.position.z - f.front).map(v => +v.toFixed(2));
});
// render the live scene from a camera given in Irkalla local space (fog kept: what the player sees)
async function shot(page, file, { at, look, fov = 50, far = 4000, fog = true }) {
  const data = await page.evaluate(({ at, look, fov, far, fog }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.3, far);
    cam.position.copy(toW(at)); cam.lookAt(toW(look)); cam.updateMatrixWorld();
    // the district picks its LOD buckets from the active camera: show this one's
    st.districts()[0]?.frame(0, cam);
    for (const o of [st.root]) o.traverse(n => { if (n.isLOD) n.update(cam); });
    const keep = g.scene.fog; if (!fog) g.scene.fog = null;
    g.renderer.render(g.scene, cam);
    const url = g.renderer.domElement.toDataURL('image/jpeg', 0.9);
    g.scene.fog = keep;
    return url;
  }, { at, look, fov, far, fog });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}
async function top(page, file, { c, half, w = 1400, h = 900 }) {
  const data = await page.evaluate(({ c, half, w, h }) => {
    const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
    const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
    const cam = new THREE.OrthographicCamera(-half, half, half * h / w, -half * h / w, 1, 4000);
    const centre = toW([c[0], 0, c[1]]), north = toW([0, 0, -1000]).sub(toW([0, 0, 0])).normalize();
    cam.position.copy(centre).add(new THREE.Vector3(0, 1500, 0)); cam.up.copy(north); cam.lookAt(centre); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    st.districts()[0]?.frame(0, cam);
    const r = g.renderer, size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio(), fog = g.scene.fog;
    g.scene.fog = null; r.setPixelRatio(1); r.setSize(w, h, false);
    r.render(g.scene, cam);
    const url = r.domElement.toDataURL('image/jpeg', 0.9);
    r.setSize(size.x, size.y, false); r.setPixelRatio(ratio); g.scene.fog = fog;
    return url;
  }, { c, half, w, h });
  fs.writeFileSync(path.join(OUT, file), Buffer.from(data.split(',')[1], 'base64'));
}
// put Sîn at a local point facing yaw (local), let the game camera settle
async function place(page, p, yaw) {
  await page.evaluate(({ p, yaw }) => { const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(); st.place(g.hero(), v => g.setFacing(v), p, yaw); }, { p, yaw });
  await waitGame(page, 1.2);
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const { ctx, page, log, readyMs, error } = await open(browser);
    report.readyMs = readyMs; report.error = error;
    if (error) throw new Error('dev entry: ' + error);
    await waitGame(page, 1.5);
    report.spawn = await heroLocal(page);
    report.atSpawn = await info(page);
    console.log('ready', readyMs, JSON.stringify(report.atSpawn.district), 'sky', JSON.stringify(report.atSpawn.sky?.applied));
    const relics = await page.evaluate(() => window.PalaceInterior.irkalla().districts()[0].comp.relics.map(r => ({ name: r.name, x: +r.x.toFixed(1), y: +r.y.toFixed(2), z: +r.z.toFixed(1) })));
    report.relics = relics;
    const R = n => relics.find(r => r.name === n);
    const C = U2.PLAZA.c, hC = I.PATHS.find(p => p.id === 'U2-ridge').pts.slice(-1)[0][2];

    if (run('assets')) {
      // the relic pack before / after optimisation, same studio light, same renderer: the original GLB as
      // uploaded (embedded JPGs, its own material) and the game's packed GLB + KTX2 material, element by element
      const shots = await page.evaluate(async () => {
        const g = window.SinDevHub.game(), r = g.renderer, T = THREE;
        const st = window.PalaceInterior.irkalla(), d = st.districts()[0];
        const lodMesh = name => { let m = null; d.group.traverse(o => { if (o.isMesh && !o.isInstancedMesh && o.name === 'U2_' + name + '_LOD0') m = o; }); return m; };
        const inst = name => { let m = null; d.group.traverse(o => { if (o.isInstancedMesh && o.name === 'U2_' + name + '_I0') m = o; }); return m; };
        const scene = new T.Scene(); scene.background = new T.Color(0x6b6862);
        scene.add(new T.HemisphereLight(0xdfe6ee, 0x5a4a3a, 1.1));
        const key = new T.DirectionalLight(0xfff1de, 2.4); key.position.set(4, 6, 3); scene.add(key);
        const cam = new T.PerspectiveCamera(32, 1, 0.01, 100);
        const size = r.getSize(new T.Vector2()), ratio = r.getPixelRatio();
        r.setPixelRatio(1); r.setSize(512, 512, false);
        const snap = (obj, box) => {
          scene.add(obj);
          const c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3()).length();
          cam.position.copy(c).add(new T.Vector3(s * 1.25, s * 0.35, s * 0.55)); cam.lookAt(c); cam.updateProjectionMatrix();
          key.position.copy(cam.position).add(new T.Vector3(0, s, 0)); key.target.position.copy(c); scene.add(key.target);
          r.render(scene, cam); const url = r.domElement.toDataURL('image/jpeg', 0.92); scene.remove(obj); return url;
        };
        const out = {};
        // after: one object per element (LOD0 geometry, the game's material and matrices)
        const names = ['AssyrianHead', 'InscribedJar', 'LamassuReliefA', 'CuneiformTablet', 'LamassuReliefB', 'JaggedOutcrop', 'Rubble', 'BronzeDisc'];
        for (const n of names) {
          const src = lodMesh(n) || inst(n);
          const m = new T.Mesh(src.geometry, src.material);
          m.matrixAutoUpdate = false; m.matrix.copy(src.isInstancedMesh ? src.userData.local : src.matrix); m.updateMatrixWorld(true);
          out['after-' + n] = snap(m, new T.Box3().setFromObject(m));
        }
        // before: the uploaded GLB as is
        const loader = new T.GLTFLoader();
        if (window.MeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
        const gl = await loader.loadAsync(encodeURI('assets/اثاث طريق اللاعودة.glb'));
        const root = gl.scene; root.updateMatrixWorld(true);
        out.before = snap(root, new T.Box3().setFromObject(root));
        // the packed geometry with the ORIGINAL material, then the packed material: isolates geometry vs texture
        let orig = null; root.traverse(o => { if (o.isMesh) orig = o.material; });
        for (const n of ['AssyrianHead', 'CuneiformTablet']) {
          const src = lodMesh(n);
          const m = new T.Mesh(src.geometry, orig); m.matrixAutoUpdate = false; m.matrix.copy(src.matrix); m.updateMatrixWorld(true);
          out['xgeo-' + n] = snap(m, new T.Box3().setFromObject(m));
          const mt = src.material.clone(); mt.map = orig.map; mt.normalMap = orig.normalMap;
          const m2 = new T.Mesh(src.geometry, mt); m2.matrixAutoUpdate = false; m2.matrix.copy(src.matrix); m2.updateMatrixWorld(true);
          out['xjpg-' + n] = snap(m2, new T.Box3().setFromObject(m2));
        }
        // the original, per element: frame each connected part (bounding boxes from the packer's order)
        r.setSize(size.x, size.y, false); r.setPixelRatio(ratio);
        root.traverse(o => { o.geometry?.dispose?.(); if (o.material) for (const k of ['map', 'normalMap', 'metalnessMap', 'roughnessMap']) o.material[k]?.dispose(); o.material?.dispose?.(); });
        return out;
      });
      for (const [k, v] of Object.entries(shots)) fs.writeFileSync(path.join(OUT, 'asset-' + k + '.jpg'), Buffer.from(v.split(',')[1], 'base64'));
      console.log('assets', Object.keys(shots).length);
    }
    if (run('slice')) {
      // the vertical slice (gate → corridor → the ridge opening, ≈ 115 m): fixed views, before / after
      const tag = opt('tag', 'slice');
      const sinViews = args.includes('--kitdbg') ? [] : [['s1-gate', [0, 40, -5], Math.PI], ['s2-corridor', [0, 40, -24], Math.atan2(-26, -23)],
        ['s3-exit', [-34, 40.6, -54], Math.atan2(-36, -30)], ['s4-back', [-66, 41.5, -81], Math.atan2(66, 77)]];
      for (const [n, p, yaw] of sinViews) {
        await place(page, p, yaw);
        await page.waitForFunction(() => window.PalaceInterior.irkalla().sectorsInfo().filter(s => s.want === 0).every(s => s.built[0]), null, { timeout: 300000 });
        await waitGame(page, 1.5);
        await page.screenshot({ path: path.join(OUT, tag + '-' + n + '.jpg'), type: 'jpeg', quality: 88 });
      }
      await place(page, [-20, 40, -40], 0);
      await page.waitForFunction(() => window.PalaceInterior.irkalla().sectorsInfo().filter(s => s.want === 0).every(s => s.built[0]), null, { timeout: 300000 });
      await waitGame(page, 1);
      await shot(page, tag + '-f1-aerial.jpg', { at: [45, 115, 35], look: [-35, 40, -55], fov: 55 });
      await shot(page, tag + '-f2-low.jpg', { at: [-8, 43, 4], look: [-45, 46, -70], fov: 62 });
      await shot(page, tag + '-f3-wall.jpg', { at: [-6, 41.5, -30], look: [14, 52, -20], fov: 60 });
      if (args.includes('--kitdbg')) {
        report.kitDebug = await page.evaluate(() => {
          const d = window.PalaceInterior.irkalla().districts()[0], out = [];
          d.group.traverse(o => { if (o.isInstancedMesh && /Kit/.test(o.name)) out.push([o.name, o.count, o.visible, o.material.name]); });
          return { sets: out, sample: d.comp.kit.slice(0, 4).map(b => [b.kind, b.tier, +b.x.toFixed(1), +b.y.toFixed(1), +b.z.toFixed(1), +b.w.toFixed(1), +b.h.toFixed(1)]) };
        });
        console.log('kit', JSON.stringify(report.kitDebug));
        await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.getObjectByName('IRK_Sectors').visible = false; });
        await shot(page, tag + '-k1-kitonly.jpg', { at: [45, 115, 35], look: [-35, 40, -55], fov: 55 });
        await shot(page, tag + '-k2-kitonly.jpg', { at: [-6, 41.5, -30], look: [14, 52, -20], fov: 60 });
        await shot(page, tag + '-k3-top.jpg', { at: [-30, 260, -45], look: [-30, 40, -46], fov: 45 });
        await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.getObjectByName('IRK_Sectors').visible = true; });
        await shot(page, tag + '-k4-top-terrain.jpg', { at: [-30, 260, -45], look: [-30, 40, -46], fov: 45 });
        await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.getObjectByName('IRK_Sectors').visible = true; });
      }
      console.log('slice shots', tag);
    }
    if (run('budget')) {
      // triangles in the main view by category (frustum-visible), at the reference eye and on the plaza
      report.budget = [];
      for (const [name, p, yaw] of [['reference-eye', [U2.REF.eye[0], 45, U2.REF.eye[1]], -2.07], ['plaza', [C[0] + 30, 45, C[1] + 5], -Math.PI / 2],
        ['slice-gate', [0, 40, -5], Math.PI], ['slice-exit', [-34, 40.6, -54], Math.atan2(-36, -30)]].filter(v => !opt('views') || opt('views').split(',').includes(v[0]))) {
        await place(page, p, yaw);
        await page.waitForFunction(() => window.PalaceInterior.irkalla().sectorsInfo().filter(s => s.want === 0).every(s => s.built[0]), null, { timeout: 300000 });
        await waitGame(page, 1);
        const b = await page.evaluate(() => {
          const g = window.SinDevHub.game(), cam = g.camera, fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
          const out = {}, sph = new THREE.Sphere();
          g.scene.traverseVisible(o => {
            if (!o.isMesh && !o.isPoints) return;
            const geo = o.geometry; if (!geo) return;
            if (o.frustumCulled !== false) { if (!geo.boundingSphere) geo.computeBoundingSphere(); sph.copy(geo.boundingSphere).applyMatrix4(o.matrixWorld); if (!fr.intersectsSphere(sph)) return; }
            let lodHidden = false; for (let q = o.parent; q; q = q.parent) if (q.visible === false) lodHidden = true; if (lodHidden) return;
            const tris = (geo.index ? geo.index.count : geo.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
            const n = o.name || o.parent?.name || o.type;
            const cat = /^IRK_S\d/.test(n) ? 'terrain sectors' : /U2_Photo/.test(n) ? 'photogrammetry' : /U2_Kit/.test(n) ? 'scree' : /U2_Cliff/.test(n + (o.parent?.parent?.name || '')) ? 'cliff curtains' : /U2_Stones/.test(n) ? 'stones' : /U2_(StoneFragment|MasonryRubble|Rubble)_I/.test(n) ? 'blocks (instanced)'
              : /FarRanges/.test(n) ? 'far ranges' : /Ring|horizon/i.test(n) ? 'horizon ring' : o.isSkinnedMesh ? 'hero' : 'relics, ruins, other';
            out[cat] = (out[cat] || 0) + Math.round(tris);
          });
          return out;
        });
        report.budget.push({ name, ...b, calls: await page.evaluate(() => window.SinDevHub.game().renderer.info.render.calls) });
        console.log('budget', name, JSON.stringify(b));
      }
      save();
    }
    if (run('ref')) {
      // the reference plate's view: same eye, same aim, 16:9, rendered at 1280 × 720 (fog and dust kept)
      const g0 = I.createGrid(); I.fillRows(g0, 0, g0.nz);
      const eyeY = I.sampleGrid(g0, U2.REF.eye[0], U2.REF.eye[1]) + U2.REF.eyeHeight;
      const cam = { at: [U2.REF.eye[0], eyeY, U2.REF.eye[1]], look: [U2.REF.look[0], U2.REF.lookY, U2.REF.look[1]], fov: U2.REF.fov };
      // stream the world around the eye (sectors follow Sîn): place him there, let the sectors build
      await place(page, [U2.REF.eye[0], eyeY - U2.REF.eyeHeight, U2.REF.eye[1]], 0);
      await page.waitForFunction(() => { const st = window.PalaceInterior.irkalla(); return st.sectorsInfo().filter(s => s.want === 0).every(s => s.built[0]); }, null, { timeout: 300000 });
      await waitGame(page, 1);
      const data = await page.evaluate(({ cam }) => {
        const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame();
        const toW = p => { const s = st.toStage(p[0], p[1], p[2]); return new THREE.Vector3(f.portalX + s[0], f.floorY + s[1], f.front + s[2]); };
        const c = new THREE.PerspectiveCamera(cam.fov, 16 / 9, 0.3, 4000);
        c.position.copy(toW(cam.at)); c.lookAt(toW(cam.look)); c.updateMatrixWorld();
        st.districts()[0]?.frame(0, c);
        st.root.traverse(n => { if (n.isLOD) n.update(c); });
        const r = g.renderer, size = r.getSize(new THREE.Vector2()), ratio = r.getPixelRatio(), hero = g.hero();
        hero.visible = false;
        r.setPixelRatio(1); r.setSize(1280, 720, false);
        r.render(g.scene, c);
        const url = r.domElement.toDataURL('image/jpeg', 0.92);
        r.setSize(size.x, size.y, false); r.setPixelRatio(ratio); hero.visible = true;
        return url;
      }, { cam });
      fs.writeFileSync(path.join(OUT, 'ref-game.jpg'), Buffer.from(data.split(',')[1], 'base64'));
      await page.evaluate(() => window.PalaceInterior.irkalla().districts()[0].group.traverse(o => { if (/^U2_Cliff_/.test(o.name)) o.visible = false; }));
      await shot(page, 'ref-nocurtain.jpg', { at: cam.at, look: cam.look, fov: cam.fov });
      await page.evaluate(() => window.PalaceInterior.irkalla().districts()[0].group.traverse(o => { if (/^U2_Cliff_/.test(o.name)) o.visible = true; }));
      // close-ups of the tableau and a high view of the district's mountains
      const parts = await page.evaluate(() => { const c = window.PalaceInterior.irkalla().districts()[0].comp; return [...c.relics, ...c.ruins].map(r => ({ name: r.name, x: r.x, y: r.y, z: r.z })); });
      for (const n of ['Arch', 'InscribedJar', 'AssyrianHead', 'ColumnTall']) {
        const r = parts.find(q => q.name === n);
        await shot(page, 'ref-close-' + n + '.jpg', { at: [r.x + 7, r.y + 3, r.z + 9], look: [r.x, r.y + 1.5, r.z], fov: 50 });
      }
      { // the plaza walls at eye level, with and without the rock curtains
        const d = [U2.REF.look[0] - U2.REF.eye[0], U2.REF.look[1] - U2.REF.eye[1]], l = Math.hypot(...d), dx = d[0] / l, dz = d[1] / l;
        const P = (s, t) => [U2.REF.eye[0] + dx * s - dz * t, U2.REF.eye[1] + dz * s + dx * t];
        const y0 = eyeY - U2.REF.eyeHeight;
        for (const [n, side] of [['L', -1], ['R', 1]]) {
          const a = P(45, 0), b = P(55, 40 * side);
          await shot(page, 'ref-wall-' + n + '.jpg', { at: [a[0], y0 + 2, a[1]], look: [b[0], y0 + 14, b[1]], fov: 60 });
          await page.evaluate(() => window.PalaceInterior.irkalla().districts()[0].group.traverse(o => { if (/^U2_Cliff_/.test(o.name)) o.visible = false; }));
          await shot(page, 'ref-wall-' + n + '-nocurtain.jpg', { at: [a[0], y0 + 2, a[1]], look: [b[0], y0 + 14, b[1]], fov: 60 });
          await page.evaluate(() => window.PalaceInterior.irkalla().districts()[0].group.traverse(o => { if (/^U2_Cliff_/.test(o.name)) o.visible = true; }));
          await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.getObjectByName('IRK_Sectors').visible = false; });
          await shot(page, 'ref-wall-' + n + '-curtainonly.jpg', { at: [a[0], y0 + 2, a[1]], look: [b[0], y0 + 14, b[1]], fov: 60 });
          await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.getObjectByName('IRK_Sectors').visible = true; });
        }
      }
      await shot(page, 'ref-aerial.jpg', { at: [-200, 190, -60], look: [-420, 40, -300], fov: 55 });
      await shot(page, 'ref-aerial-2.jpg', { at: [-420, 160, -420], look: [-330, 50, -200], fov: 55 });
      report.refView = cam;
      console.log('ref view', JSON.stringify(cam));
    }
    if (run('rocks')) {
      // the repository's large rock kits, each mesh alone under the studio light (asset survey)
      const shots = await page.evaluate(async (surveyArg) => {
        const g = window.SinDevHub.game(), r = g.renderer, T = THREE;
        const { KTX2Loader } = await T.loadKTX2Loader();
        const k2 = new KTX2Loader().setTranscoderPath('vendor/basis/').detectSupport(r);
        const loader = new T.GLTFLoader().setMeshoptDecoder(window.MeshoptDecoder).setKTX2Loader(k2);
        const scene = new T.Scene(); scene.background = new T.Color(0x6b6862);
        scene.add(new T.HemisphereLight(0xdfe6ee, 0x5a4a3a, 1.1));
        const key = new T.DirectionalLight(0xfff1de, 2.6); scene.add(key, key.target);
        const cam = new T.PerspectiveCamera(35, 1, 0.01, 5000);
        const size = r.getSize(new T.Vector2()), ratio = r.getPixelRatio();
        r.setPixelRatio(1); r.setSize(512, 512, false);
        const out = {};
        // --survey a,b,c: whole GLB files (asset survey); default: the stone sets checked earlier
        const survey = surveyArg ? surveyArg.split(',').map(f => [f, ['*']]) : [['assets/' + encodeURIComponent('اصول درج السنين.glb'), ['Masonry_Archway_Large', 'Masonry_Archway_Small', 'Fluted_Stone_Column_Tall', 'Fluted_Stone_Column_Short',
          'Collapsed_Masonry_Rubble_Cluster', 'Detached_Rough_Stone_Fragment', 'Inscribed_Broken_Column_Drum']],
          ['assets/' + encodeURIComponent('اصول قاعة الختم.glb'), ['Collapsed_Stone_And_Broken_Drum_Rubble']]];
        for (const [file, names] of survey) {
          const gl = await loader.loadAsync(file); gl.scene.updateMatrixWorld(true);
          for (let n of names) {
            const o = n === '*' ? (gl.scene.children.find(c => /_LOD0$/.test(c.name)) || gl.scene) : gl.scene.getObjectByName(n); if (!o) { out['missing-' + n] = ''; continue; }
            if (n === '*') n = file.replace(/^assets\/irkalla\/u2\//, '').replace(/\//g, '_').replace('.glb', '');
            const c = o.clone(); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.copy(o.getWorldScale(new T.Vector3())); c.updateMatrixWorld(true);
            const box = new T.Box3().setFromObject(c), ctr = box.getCenter(new T.Vector3()), sz = box.getSize(new T.Vector3());
            scene.add(c);
            for (const [k, dir] of [['a', [1.3, 0.4, 0.9]], ['b', [-0.9, 0.6, -1.2]]]) {
              const d = sz.length();
              cam.position.copy(ctr).add(new T.Vector3(...dir).normalize().multiplyScalar(d * 1.15)); cam.lookAt(ctr); cam.near = d / 100; cam.far = d * 10; cam.updateProjectionMatrix();
              key.position.copy(ctr).add(new T.Vector3(d, d, d * 0.5)); key.target.position.copy(ctr);
              r.render(scene, cam); out[n + '-' + k] = r.domElement.toDataURL('image/jpeg', 0.9);
            }
            out[n + '-size'] = sz.toArray().map(v => +v.toFixed(2)).join('x');
            scene.remove(c);
          }
        }
        r.setSize(size.x, size.y, false); r.setPixelRatio(ratio);
        return out;
      }, opt('survey') || null);
      for (const [k, v] of Object.entries(shots)) { if (/-size$|^missing/.test(k)) { console.log(k, v); continue; } fs.writeFileSync(path.join(OUT, 'rock-' + k + '.jpg'), Buffer.from(v.split(',')[1], 'base64')); }
    }
    if (run('diag')) {
      const h = R('AssyrianHead'), cam = { at: [h.x + 14, h.y + 16, h.z + 8], look: [-560, 22, -330], fov: 62 };
      await shot(page, 'd0-normal.jpg', cam);
      report.diag = await page.evaluate(() => {
        const st = window.PalaceInterior.irkalla(), u = st.root.children[0].children[0]?.material?.userData?.uniforms;
        let mat = null; st.root.traverse(o => { if (!mat && o.material?.userData?.uniforms?.irkAlb) mat = o.material; });
        const t = mat.userData.uniforms.irkAlb.value, r = window.SinDevHub.game().renderer;
        return { mips: t.mipmaps?.length, format: t.format, minFilter: t.minFilter, aniso: t.anisotropy, w: t.image?.width, depth: t.image?.depth,
          pixelRatio: r.getPixelRatio(), canvas: [r.domElement.width, r.domElement.height] };
      });
      console.log('diag', JSON.stringify(report.diag));
      await page.evaluate(() => window.SinDevHub.game().renderer.setPixelRatio(2));
      await shot(page, 'd3-hires.jpg', cam);
      await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.traverse(o => { if (o.material?.userData?.uniforms?.irkTileA) o.material.userData.uniforms.irkTileA.value.z = 40; }); });
      await shot(page, 'd4-sand40.jpg', cam);
      await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.traverse(o => { if (o.material?.userData?.uniforms?.irkTileA) o.material.userData.uniforms.irkTileA.value.set(3.4, 40, 4.2, 2.4); }); });
      await shot(page, 'd5-soil40.jpg', cam);
      await page.evaluate(() => window.SinDevHub.game().renderer.setPixelRatio(0.58));
      await page.evaluate(() => { const g = window.SinDevHub.game(); g.renderer.shadowMap.enabled = false; g.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); });
      await shot(page, 'd1-noshadow.jpg', cam);
      await page.evaluate(() => { const st = window.PalaceInterior.irkalla(); st.root.traverse(o => { if (o.material?.userData?.uniforms?.irkLayersOn) o.material.userData.uniforms.irkLayersOn.value = 0; }); });
      await shot(page, 'd2-nolayers.jpg', cam);
    }
    if (run('views')) {
      await page.screenshot({ path: path.join(OUT, 'v01-sin-spawn.jpg'), type: 'jpeg', quality: 85 });
      // Sîn arriving on the ridge, looking at the plaza (the reference's framing)
      await place(page, [-262, 45, -172], Math.atan2(C[0] + 262, C[1] + 172));
      await page.screenshot({ path: path.join(OUT, 'v02-sin-ridge-to-plaza.jpg'), type: 'jpeg', quality: 85 });
      await place(page, [C[0] + 10, 45, C[1] + 4], Math.atan2(R('AssyrianHead').x - C[0], R('AssyrianHead').z - C[1]));
      await page.screenshot({ path: path.join(OUT, 'v03-sin-plaza-head.jpg'), type: 'jpeg', quality: 85 });
      await place(page, [-476, 34, -268], Math.atan2(-744 + 476, -416 + 268));
      await page.screenshot({ path: path.join(OUT, 'v04-sin-descent.jpg'), type: 'jpeg', quality: 85 });
      // aerial views from several sides
      await shot(page, 'v05-aerial-plaza-se.jpg', { at: [C[0] + 120, hC + 70, C[1] + 110], look: [C[0], hC, C[1]], fov: 55 });
      await shot(page, 'v06-aerial-plaza-nw.jpg', { at: [C[0] - 130, hC + 80, C[1] - 120], look: [C[0], hC, C[1]], fov: 55 });
      await shot(page, 'v07-aerial-corridor.jpg', { at: [60, 90, 40], look: [-90, 40, -100], fov: 60 });
      await shot(page, 'v08-aerial-descent.jpg', { at: [-420, 140, -150], look: [-640, 15, -370], fov: 60 });
      await shot(page, 'v09-aerial-district.jpg', { at: [-60, 420, 160], look: [-420, 20, -300], fov: 60 });
      await top(page, 'v10-top-district.jpg', { c: [-420, -290], half: 520 });
      // the reference plate's framing: from above the head at the plaza edge, along the valley toward the Hubur
      { const h = R('AssyrianHead'); await shot(page, 'v12-reference-framing.jpg', { at: [h.x + 14, h.y + 16, h.z + 8], look: [-560, 22, -330], fov: 62 }); }
      // relic close-ups: compression check of faces and inscriptions
      for (const [n, d, h] of [['AssyrianHead', 11, 3], ['CuneiformTablet', 4.5, 1.4], ['InscribedJar', 4, 1], ['BronzeDisc', 4, 1], ['LamassuReliefA', 7, 2.5], ['LamassuReliefB', 7, 2.5]]) {
        const r = R(n), a = Math.atan2(C[1] - r.z, C[0] - r.x);
        await shot(page, 'c-' + n + '.jpg', { at: [r.x + Math.cos(a) * d, r.y + h + 1.2, r.z + Math.sin(a) * d], look: [r.x, r.y + h, r.z], fov: 45 });
      }
      // the sun as the light comes from it
      const sun = report.atSpawn.sky?.sun;
      if (sun) await page.evaluate(() => 0);
      await shot(page, 'v11-toward-sun.jpg', { at: [C[0], hC + 6, C[1]], look: [C[0] + 100, hC + 25, C[1]], fov: 75 });
      report.views = await info(page); save();
      console.log('views ok');
    }
    if (run('walk')) {
      const P = id => I.PATHS.find(p => p.id === id).pts.map(q => [q[0], q[2], q[1]]);
      const A = I.PLAN.landmarks.moorings.find(q => q.id === 'A');
      const onDeck = d => [A.shore[0] + Math.sin(A.yaw) * d, 0.5, A.shore[1] + Math.cos(A.yaw) * d];
      const route = [[0, 40, -4], ...P('U2-corridor').slice(1), ...P('U2-ridge').slice(1), [C[0], 45, C[1]], ...P('U2-descent'), [-748, 4, -414], onDeck(-2), onDeck(10)];
      const res = await page.evaluate(async ({ pts }) => {
        const g = window.SinDevHub.game(), st = window.PalaceInterior.irkalla(), f = window.PalaceInterior.r3Frame(), h = g.hero();
        const Wd = (x, y, z) => { const s = st.toStage(x, y, z); return [f.portalX + s[0], f.floorY + s[1], f.front + s[2]]; };
        const frame = () => new Promise(r => requestAnimationFrame(() => r()));
        const out = { steps: 0, blocked: [], length: 0, maxRise: 0 };
        let p = Wd(pts[0][0], pts[0][1], pts[0][2]);
        h.position.set(p[0], window.PalaceInterior.floorAt(p[0], p[2], p[1] + 0.3), p[2]);
        let lastFrame = 0;
        for (let k = 0; k < pts.length - 1; k++) {
          const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.5));
          for (let s = 1; s <= n; s++) {
            const lx = a[0] + (b[0] - a[0]) * s / n, lz = a[2] + (b[2] - a[2]) * s / n, w = Wd(lx, 0, lz);
            if (g.blocked(w[0], w[2])) { out.blocked.push([+lx.toFixed(1), +lz.toFixed(1), st.lastBlock && (st.lastBlock.tag || st.lastBlock)]); continue; }
            const y = window.PalaceInterior.floorAt(w[0], w[2], h.position.y);
            out.maxRise = Math.max(out.maxRise, y - h.position.y);
            out.length += Math.hypot(w[0] - h.position.x, w[2] - h.position.z);
            h.position.set(w[0], y, w[2]); out.steps++;
            if (out.length - lastFrame > 10) { lastFrame = out.length; await frame(); }
          }
        }
        out.end = st.local(h.position.x - f.portalX, h.position.y - f.floorY, h.position.z - f.front).map(v => +v.toFixed(1));
        out.blockedCount = out.blocked.length; out.blocked = out.blocked.slice(0, 10); out.length = +out.length.toFixed(1); out.maxRise = +out.maxRise.toFixed(2);
        return out;
      }, { pts: route });
      report.walk = res; save();
      console.log('walk', JSON.stringify(res));
      // a relic collider holds Sîn: walk straight into the head from the plaza with the keyboard
      const hd = R('AssyrianHead');
      await place(page, [hd.x + (C[0] - hd.x) * 0.3, 45, hd.z + (C[1] - hd.z) * 0.3], Math.atan2(hd.x - C[0], hd.z - C[1]));
      await page.keyboard.down('KeyW'); await waitGame(page, 9); await page.keyboard.up('KeyW');
      const at = await heroLocal(page);
      report.headCollision = { hero: at, distanceToHead: +Math.hypot(at[0] - hd.x, at[2] - hd.z).toFixed(2), block: await page.evaluate(() => { const b = window.PalaceInterior.irkalla().lastBlock; return b && (b.tag || b); }) };
      await page.screenshot({ path: path.join(OUT, 'w-head-collision.jpg'), type: 'jpeg', quality: 85 });
      // a real keyboard walk across the plaza
      await place(page, [C[0] + 40, 45, C[1] - 10], -Math.PI / 2 - 0.35);
      const p0 = await heroLocal(page);
      await page.keyboard.down('KeyW'); await waitGame(page, 4); await page.keyboard.up('KeyW');
      const p1 = await heroLocal(page);
      report.keyboardWalk = { from: p0, to: p1, metres: +Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(2) };
      save();
      console.log('collision', JSON.stringify(report.headCollision), 'keyboard', JSON.stringify(report.keyboardWalk));
    }
    if (run('stream')) {
      report.stream = [];
      const far = I.ANCHOR.U4, home = [-322, 45, -184];             // Kurnugi (U4): 964 m from the district centre (release past U2.UNLOAD)
      for (let k = 0; k < 4; k++) {
        await place(page, far, 0); await waitGame(page, 1.5);
        const out = await info(page);
        await place(page, home, 0);
        await page.waitForFunction(() => window.PalaceInterior.irkalla().districts()[0].state.phase === 'ready', null, { timeout: 300000 });
        await waitGame(page, 1.5);
        const back = await info(page);
        report.stream.push({ cycle: k, away: { phase: out.district.phase, geometries: out.geometries, textures: out.textures, gpuMB: out.gpuMB }, back: { phase: back.district.phase, loads: back.district.loads, unloads: back.district.unloads, ms: back.district.ms, geometries: back.geometries, textures: back.textures, gpuMB: back.gpuMB, cpuMB: back.cpuMB } });
        save();
        console.log('cycle', k, JSON.stringify(report.stream[k]));
      }
    }
    if (run('perf')) {
      report.perf = [];
      const views = [['plaza', [C[0] + 30, 45, C[1] + 5], -Math.PI / 2], ['ridge', [-205, 45, -158], -2.2], ['descent', [-604, 21, -338], -2.0], ['corridor', [0, 40, -10], Math.PI],
        ['reference-eye', [U2.REF.eye[0], 45, U2.REF.eye[1]], -2.07], ['slice-gate', [0, 40, -5], Math.PI], ['slice-exit', [-34, 40.6, -54], Math.atan2(-36, -30)]]
        .filter(v => !opt('views') || opt('views').split(',').includes(v[0]));
      for (const [name, p, yaw] of views) {
        await place(page, p, yaw);
        const m = await page.evaluate(async () => {
          const r = window.SinDevHub.game().renderer, ts = [];
          let last = performance.now();
          for (let k = 0; k < 90; k++) { await new Promise(res => requestAnimationFrame(res)); const n = performance.now(); ts.push(n - last); last = n; }
          ts.sort((a, b) => a - b);
          return { frameMsMedian: +ts[45].toFixed(1), frameMsP95: +ts[85].toFixed(1), calls: r.info.render.calls, triangles: r.info.render.triangles };
        });
        const i = await info(page);
        // the same frame with the terrain layers off (the greybox shading): the texturing's own cost
        const off = await page.evaluate(async () => {
          const st = window.PalaceInterior.irkalla(), u = st.root.getObjectByName('IRK_Sectors').children[0]?.material?.userData?.uniforms;
          const keep = u.irkLayersOn.value; u.irkLayersOn.value = 0;
          const ts = []; let last = performance.now();
          for (let k = 0; k < 60; k++) { await new Promise(res => requestAnimationFrame(res)); const n = performance.now(); ts.push(n - last); last = n; }
          u.irkLayersOn.value = keep; ts.sort((a, b) => a - b);
          return { frameMsMedian: +ts[30].toFixed(1) };
        });
        // main pass alone (the shadow map not re-rendered for one frame) vs. the full frame: the shadow passes' share
        const split = await page.evaluate(async () => {
          const r = window.SinDevHub.game().renderer, raf = () => new Promise(res => requestAnimationFrame(res));
          await raf(); const full = { tris: r.info.render.triangles, calls: r.info.render.calls };
          r.shadowMap.autoUpdate = false; await raf(); await raf();
          const main = { tris: r.info.render.triangles, calls: r.info.render.calls };
          r.shadowMap.autoUpdate = true; await raf();
          return { mainTriangles: main.tris, mainCalls: main.calls, shadowTriangles: full.tris - main.tris, shadowCalls: full.calls - main.calls };
        });
        report.perf.push({ name, ...m, ...split, layersOffMs: off.frameMsMedian, geometries: i.geometries, textures: i.textures, gpuMB: i.gpuMB, cpuMB: i.cpuMB, lod: { ...i.district.counts, sculpt: undefined } });
        console.log('perf', name, JSON.stringify(report.perf[report.perf.length - 1]));
      }
      save();
    }
    report.end = await info(page);
    report.errors = log.errors; report.warnings = log.warnings; report.failed = log.failed; report.requests = log.requests;
    save();
    console.log('errors', log.errors.length, log.errors.slice(0, 5), 'failed', log.failed);
    await ctx.close();
  } catch (e) { report.fatal = String(e && e.stack || e).slice(0, 1200); console.error(e); }
  save();
  await browser.close();
})();
