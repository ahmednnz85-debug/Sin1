// axe-2: the Kratos draw / sheathe and the natural idles in the real game (U1-03): clips loaded, close-ups of the draw
// (reach, grab, pull, regrip, ready), the sheathe, the armed and unarmed idles; right arm joints, axe-in-body penetration,
// axe pop at the back->hand / hand->back swap (max per-frame jump of the axe at a slowed time scale).
// usage: THREE_DIR=... PW=... OUT=<dir> node tests/axe-draw-2.cjs   (server on :8080)
const { chromium } = require(process.env.PW || 'playwright'); const path = require('path'); const fs = require('fs');
const THREE_DIR = process.env.THREE_DIR || path.join(__dirname, '..', 'node_modules', 'three');
const OUT = process.env.OUT || path.join(__dirname, '..', 'evidence', 'axe-12'); fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const results = []; const ok = (name, pass, info) => { results.push({ name, pass: !!pass, info }); console.log((pass ? 'PASS ' : 'FAIL ') + name, info ? JSON.stringify(info) : ''); };
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: +(process.env.VW || 852), height: +(process.env.VH || 393) }, deviceScaleFactor: +(process.env.DPR || 1), isMobile: true, hasTouch: true, userAgent: UA });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 300))); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });
  await p.addInitScript(() => { window.__gt = 0; let last = 0; const f = ts => { if (last) window.__gt += Math.min(0.05, (ts - last) / 1000) * (window.__sinTimeScale || 1); last = ts; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await p.goto((process.env.BASE || 'http://127.0.0.1:8080') + '/index.html?dev=1&level=U1-03');
  await p.waitForFunction('window.__sinDev && (window.__sinDev.ready || window.__sinDev.error)', null, { timeout: 900000, polling: 1000 });
  ok('boot', !(await p.evaluate(() => window.__sinDev.error)));
  await p.waitForFunction(() => !!window.PalaceInterior?.encounter?.(), null, { timeout: 400000, polling: 500 });
  await p.evaluate(() => { window.PalaceInterior.encounter().lab.fresh(); if (window.SinGfx) window.SinGfx.setMode('high'); });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitGame = async sec => { const a = await p.evaluate(() => window.__gt); while ((await p.evaluate(() => window.__gt)) - a < sec) await sleep(30); };
  const cdp = await ctx.newCDPSession(p); const touches = new Map();
  const send = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches.values()].map(t => ({ x: t.x, y: t.y, id: t.id, radiusX: 4, radiusY: 4, force: 1 })) });
  async function touch(id, x, y, ph) { if (ph === 'end') { touches.delete(id); if (touches.size) await send('touchMove'); else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return; } touches.set(id, { id, x, y }); await send(ph === 'start' ? 'touchStart' : 'touchMove'); }
  const btn = k => p.evaluate(k => { const r = document.getElementById('b-' + k).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, k);
  // in-page probes: chest twist vs pelvis (vs the armed idle), right arm joints, axe-in-body penetration (world cm)
  await p.evaluate(() => {
    const h = window.SinDevHub.game().hero(), B = n => h.getObjectByName(n), T = THREE;
    const pel = B('pelvis'), SP = ['spine_01', 'spine_02', 'spine_03', 'neck_01'].map(B), up = B('upperarm_r'), lo = B('lowerarm_r'), ha = B('hand_r'), upL = B('upperarm_l');
    const wq = o => o.getWorldQuaternion(new T.Quaternion()), wp = o => o.getWorldPosition(new T.Vector3());
    h.updateMatrixWorld(true);
    const ref = { rel: wq(pel).invert().multiply(wq(SP[2])), loc: SP.map(b => b.quaternion.clone()), axis: wp(SP[3]).sub(wp(SP[0])).applyQuaternion(wq(pel).invert()).normalize() };
    const twistOf = (q, ax) => { const pr = new T.Vector3(q.x, q.y, q.z).projectOnVector(ax); const t = new T.Quaternion(pr.x, pr.y, pr.z, q.w).normalize(); let a = 2 * Math.acos(Math.min(1, Math.abs(t.w))) * 180 / Math.PI; if (new T.Vector3(t.x, t.y, t.z).dot(ax) * Math.sign(t.w || 1) < 0) a = -a; return +a.toFixed(1); };
    const deg = r => r * 180 / Math.PI;
    const skin = []; h.traverse(o => { if (o.isSkinnedMesh) skin.push(o); });
    const axe = (() => { let a = null; window.SinDevHub.game().scene.traverse(o => { if (!a && o.name === 'Axe') a = o; }); return a; })();
    window.__probe = () => {
      h.updateMatrixWorld(true);
      const rel = wq(pel).invert().multiply(wq(SP[2])), d = rel.clone().multiply(ref.rel.clone().invert());
      const per = SP.map((b, i) => { const ch = b.children.find(c => c.isBone) || b; const ax = ch.position.clone().normalize().applyQuaternion(ref.loc[i]); return twistOf(b.quaternion.clone().multiply(ref.loc[i].clone().invert()), ax); });
      const A = wp(up), E = wp(lo), C = wp(ha), right = A.clone().sub(wp(upL)).normalize(), upv = wp(SP[3]).sub(wp(SP[0])); upv.addScaledVector(right, -upv.dot(right)).normalize(); const fwd = new T.Vector3().crossVectors(upv, right);
      const u = E.clone().sub(A).normalize(), f = C.clone().sub(E).normalize();
      const mid = wp(B('middle_01_r')); const hd = mid.sub(C).normalize();
      return { twist: twistOf(d, ref.axis), perBone: per, swing: +deg(d.angleTo(new T.Quaternion())).toFixed(1),
        shoulderFlexExt: +deg(Math.atan2(-u.dot(fwd), -u.dot(upv))).toFixed(1), shoulderAbd: +deg(Math.atan2(u.dot(right), -u.dot(upv))).toFixed(1),
        elbow: +(180 - deg(Math.acos(Math.max(-1, Math.min(1, A.clone().sub(E).normalize().dot(f)))))).toFixed(1), wrist: +deg(Math.acos(Math.max(-1, Math.min(1, hd.dot(f))))).toFixed(1) };
    };
    window.__pen = () => {
      if (!axe || !axe.visible) return null;
      const meshes = []; axe.traverse(o => { if (o.isMesh) meshes.push(o); }); const box = new T.Box3(); for (const m of meshes) box.expandByObject(m); box.expandByScalar(0.01);
      const rc = new T.Raycaster(), dirs = [new T.Vector3(1, .013, .007).normalize(), new T.Vector3(-.011, 1, .017).normalize(), new T.Vector3(.019, .007, -1).normalize()], v = new T.Vector3();
      const samp = []; for (const m of meshes) { const pa = m.geometry.attributes.position; for (let i = 0; i < pa.count; i += 5) samp.push(m.localToWorld(new T.Vector3().fromBufferAttribute(pa, i))); }
      let worst = 0, n = 0, where = null;
      for (const m of skin) { const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, J = m.skeleton.bones;
        for (let i = 0; i < g.attributes.position.count; i += 3) {
          let wh = 0; for (let k = 0; k < 4; k++) { let o = J[si.getComponent(i, k)]; while (o && o !== ha) o = o.parent; if (o === ha) wh += sw.getComponent(i, k); } if (wh > 0.5) continue;
          m.getVertexPosition(i, v); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); if (!box.containsPoint(v)) continue;
          let c = 0; for (const d of dirs) { rc.set(v, d); rc.far = 5; let k = 0; for (const mm of meshes) k += rc.intersectObject(mm, false).length; if (k % 2) c++; } if (c < 2) continue;
          let dm = 1e9; for (const s of samp) dm = Math.min(dm, s.distanceToSquared(v)); dm = Math.sqrt(dm); n++; if (dm > worst) { worst = dm; where = J[si.getComponent(i, 0)].name; } } }
      return { cm: +(worst * 100).toFixed(1), n, where };
    };
  });
  // a close look at Sîn: freeze the sim, render from a lens around him
  let shotN = 0;
  const close = async (tag, view, focus = 'spine_03', dist = 1.7) => { if (process.env.QUICK) return;
    await p.evaluate(({ view, focus, dist }) => { const g = window.SinDevHub.game(), h = g.hero(), cam = g.camera.clone();
      const a = h.getObjectByName(focus).getWorldPosition(new THREE.Vector3()); const yaw = h.getWorldQuaternion(new THREE.Quaternion());
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(yaw).setY(0).normalize(), right = new THREE.Vector3(-fwd.z, 0, fwd.x).negate();
      const dir = { f: fwd, r: right, rf: right.clone().add(fwd).normalize(), lf: right.clone().negate().add(fwd).normalize(), rb: right.clone().sub(fwd).normalize(), b: fwd.clone().negate() }[view];
      cam.position.copy(a).addScaledVector(dir, dist).add(new THREE.Vector3(0, 0.15, 0)); cam.lookAt(a); cam.fov = 40; cam.updateProjectionMatrix();
      window.__prevHold = window.__holdSim; window.__holdSim = true; g.holdPresentation(() => g.renderer.render(g.scene, cam)); }, { view, focus, dist });
    await sleep(600);
    await p.evaluate(() => { window.__hudHidden = []; document.querySelectorAll('body *').forEach(e => { if (e.tagName === 'CANVAS' || e.querySelector('canvas')) return; const cs = getComputedStyle(e); if (cs.position === 'fixed' || cs.position === 'absolute') { window.__hudHidden.push([e, e.style.visibility]); e.style.visibility = 'hidden'; } }); });
    const f = `${OUT}/${String(shotN++).padStart(2, '0')}_${tag}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 88, timeout: 120000 }).catch(() => null);
    await p.evaluate(() => { (window.__hudHidden || []).forEach(([e, v]) => { e.style.visibility = v; }); window.SinDevHub.game().holdPresentation(null); });
  };
  const release = () => p.evaluate(() => { window.__holdSim = false; });
  const sw = () => p.evaluate(() => window.__sinHero().weapon);
  ok('axe-2 clips loaded (draw / sheathe / idles)', await p.evaluate(() => window.__sinHero().weapon.draw2()));
  await waitGame(1.0);
  // ---- unarmed idle
  await close('idle_unarmed_f', 'f', 'spine_03', 2.4); await close('idle_unarmed_rf', 'rf', 'spine_03', 2.4); await release();
  // freeze when the weapon state reaches t >= at; track the axe world-position jump per frame and the swap jump
  await p.evaluate(() => { const g = window.SinDevHub.game(), h = window.__sinHero(); let axe = null; g.scene.traverse(o => { if (!axe && o.name === 'Axe') axe = o; });
    window.__trk = { max: 0, swap: 0, last: null, seat: null }; window.__holdState = null;
    const f = () => { const st = h.weapon.state(), t = h.weapon.t(); const P = axe.getWorldPosition(new THREE.Vector3()), T = window.__trk;
      if (st === 'Equipping' || st === 'Unequipping') { if (T.last) { const d = P.distanceTo(T.last) * 100; T.max = Math.max(T.max, d); if (T.seat && T.seat !== h.weapon.seat()) T.swap = Math.max(T.swap, d); } T.last = P; T.seat = h.weapon.seat(); } else { T.last = null; T.seat = null; }
      if (window.__holdState === st && t >= window.__holdAt && !window.__holdSim) { window.__holdSim = true; window.__heldAt = t; }
      requestAnimationFrame(f); }; f(); });
  const holdAt = async (state, at) => { await p.evaluate(({ state, at }) => { window.__holdState = state; window.__holdAt = at; }, { state, at }); for (let i = 0; i < 600 && !(await p.evaluate(() => window.__holdSim)); i++) await sleep(50); return p.evaluate(() => { window.__holdState = null; return +window.__heldAt.toFixed(3); }); };
  const J = []; let pmax = 0;
  await p.evaluate(() => { window.__sinTimeScale = 0.2; window.__sinHero().weapon.equip(); });
  for (const [tag, at] of [['reach', 0.12], ['grab', 0.205], ['pull', 0.33], ['regrip', 0.46], ['ready', 0.62]]) {
    const t = await holdAt('Equipping', at); const pr = await p.evaluate(() => window.__probe()); const pn = await p.evaluate(() => window.__pen());
    J.push({ draw: tag, dbg: await p.evaluate(() => window.__sinHero().weapon.dbg()), t, elbow: pr.elbow, wrist: pr.wrist, shFlex: pr.shoulderFlexExt, shAbd: pr.shoulderAbd, pen: pn && pn.cm }); pmax = Math.max(pmax, (pn && pn.cm) || 0);
    await close('draw_' + tag + '_rb', 'rb', 'spine_03', 1.8); await close('draw_' + tag + '_b', 'b', 'spine_02', 1.4); await close('draw_' + tag + '_hand', 'rf', 'hand_r', 0.7); await release();
  }
  for (let i = 0; i < 200 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Equipped'; i++) await sleep(100);
  const popDraw = await p.evaluate(() => ({ ...window.__trk, last: undefined }));
  await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(1.5);
  // ---- armed idle (Standing Idle + breathing), then the look round (5.5 s into the combo)
  for (const [tag, wait] of [['axe', 0], ['axe_look', 6.5]]) { await waitGame(wait); await p.evaluate(() => { window.__holdSim = true; });
    const pr = await p.evaluate(() => window.__probe()); const pn = await p.evaluate(() => window.__pen()); J.push({ idle: tag, aidle: await p.evaluate(() => window.__sinHero().weapon.aidle()), dbg: await p.evaluate(() => window.__sinHero().weapon.dbg()), elbow: pr.elbow, wrist: pr.wrist, shAbd: pr.shoulderAbd, pen: pn && pn.cm }); pmax = Math.max(pmax, (pn && pn.cm) || 0);
    await close('idle_' + tag + '_rf', 'rf', 'spine_03', 2.2); await close('idle_' + tag + '_r', 'r', 'pelvis', 1.4); await close('idle_' + tag + '_hand', 'rf', 'hand_r', 0.7); await release(); }
  // ---- sheathe
  await p.evaluate(() => { window.__sinTimeScale = 0.2; window.__sinHero().weapon.unequip(); });
  for (const [tag, at] of [['lift', 0.15], ['behind', 0.38], ['seat', 0.5]]) {
    const t = await holdAt('Unequipping', at); const pr = await p.evaluate(() => window.__probe()); const pn = await p.evaluate(() => window.__pen());
    J.push({ sheathe: tag, dbg: await p.evaluate(() => window.__sinHero().weapon.dbg()), t, elbow: pr.elbow, wrist: pr.wrist, shFlex: pr.shoulderFlexExt, shAbd: pr.shoulderAbd, pen: pn && pn.cm }); pmax = Math.max(pmax, (pn && pn.cm) || 0);
    await close('sheathe_' + tag + '_rb', 'rb', 'spine_03', 1.8); await close('sheathe_' + tag + '_b', 'b', 'spine_02', 1.4); await release();
  }
  for (let i = 0; i < 200 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Holstered'; i++) await sleep(100);
  const popSh = await p.evaluate(() => ({ ...window.__trk, last: undefined }));
  await p.evaluate(() => { window.__sinTimeScale = 1; });
  console.log(JSON.stringify(J));
  ok('draw / sheathe end in the right seat', (await p.evaluate(() => window.__sinHero().weapon.seat())) === 'back', { popDraw, popSh });
  ok('no axe pop at the swap (< 3 cm per slowed frame)', popDraw.swap < 3 && popSh.swap < 3, { draw: popDraw.swap, sheathe: popSh.swap });
  ok('right arm within anatomical limits (elbow <= 150, wrist <= 80)', J.every(j => j.elbow <= 150 && j.wrist <= 80), J);
  ok('no axe in the body (<= 1 cm)', pmax <= 1, { pmax });
  ok('no console errors', errs.length === 0, errs.slice(0, 4));
  fs.writeFileSync(OUT + '/results.json', JSON.stringify({ results, joints: J, popDraw, popSh }, null, 1));
  console.log(results.filter(r => r.pass).length + '/' + results.length + ' passed');
  await b.close(); process.exit(results.every(r => r.pass) ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(2); });
