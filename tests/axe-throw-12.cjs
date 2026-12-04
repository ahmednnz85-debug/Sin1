// axe-1.2 (GoW reference) check in the real game (U1-03), iPhone-like 1196x720 @2x = 2392x1440, SinGfx 'high'.
// Light throw timing (press -> release -> end), the held charge: chest twist vs pelvis (total / per spine bone),
// right shoulder / elbow / wrist, axe-in-body penetration, close-ups of the wind-up, the cocked charge and the release.
// usage: THREE_DIR=… PW=… OUT=<dir> node tests/axe-throw-11.cjs   (server on :8080)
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
  await p.evaluate(() => window.__sinHero().weapon.equip());
  for (let i = 0; i < 40 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Equipped'; i++) await sleep(250);
  await sleep(1500);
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
  const close = async (tag, view, focus = 'spine_03', dist = 1.7) => {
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
  const ax = () => p.evaluate(() => window.__sinHero().axe.debug());

  // lower-body probe: pelvis height above the lower sole, the left foot ahead of the right (along facing), soles vs ground
  await p.evaluate(() => { const h = window.SinDevHub.game().hero(), B = n => h.getObjectByName(n), V = () => new THREE.Vector3();
    window.__lb = () => { h.updateMatrixWorld(true); const pe = B('pelvis').getWorldPosition(V()), fl = B('foot_l').getWorldPosition(V()), fr = B('foot_r').getWorldPosition(V());
      const q = h.getWorldQuaternion(new THREE.Quaternion()), f = new THREE.Vector3(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      return { hip: +((pe.y - Math.min(fl.y, fr.y)) * 100).toFixed(1), lAhead: +(fl.clone().sub(fr).dot(f) * 100).toFixed(1), fl: +(fl.y * 100).toFixed(1), fr: +(fr.y * 100).toFixed(1) }; }; });
  const lb0 = await p.evaluate(() => window.__lb());
  const back = async () => { await p.evaluate(() => window.__sinHero().axe.recall()); for (let i = 0; i < 60 && (await p.evaluate(() => window.__sinHero().axe.state())) !== 'none'; i++) await sleep(250); await waitGame(1.0); };
  // ---- 1. light throw timing (real tap): release and the end of the throw animation, game time from the press
  const c = await btn('throw');
  await p.evaluate(() => { window.__tl = []; const h = window.__sinHero(); const s0 = window.__gt; const f = () => { const d = h.axe.debug(); const s = h.axe.state() + (d.anim ? '+anim' : ''); const L = window.__tl; if (!L.length || L[L.length - 1][1] !== s) L.push([+(window.__gt - s0).toFixed(3), s]); if (window.__gt - s0 < 3) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await touch(5, c.x, c.y, 'start'); await waitGame(0.06); await touch(5, 0, 0, 'end');
  await waitGame(3.0);
  const tl = await p.evaluate(() => window.__tl);
  const a0 = (tl.find(x => /\+anim$/.test(x[1])) || [0])[0], rel0 = (tl.find(x => /^(flying|embedded)/.test(x[1])) || [null])[0], rel = rel0 == null ? null : +(rel0 - a0).toFixed(3);   // from the start of the animation (input latency excluded)
  const end0 = (tl.find(x => /^(flying|embedded|recalling|returning|none)$/.test(x[1]) && rel0 != null && x[0] >= rel0) || [null])[0], end = end0 == null ? null : +(end0 - a0).toFixed(3);
  ok('throw timing like the reference (release 0.38-0.55 s, animation over by ~1.1 s)', rel != null && rel >= 0.38 && rel <= 0.55 && end != null && end <= 1.15, { rel, end, timeline: tl });
  await back();
  // ---- 2. slow-motion throw: aim / cock / step / release / follow-through / recover, over the right shoulder (the reference view) + front
  await p.evaluate(() => { window.__sinTimeScale = 0.12; window.__sinHero().axe.throw(); });
  const probes = [];
  for (const [tag, tt] of [['aim', 0.08], ['cock', 0.30], ['step', 0.42], ['release', 0.545], ['follow', 0.72], ['recover', 0.90]]) {
    for (let i = 0; i < 500; i++) { const d = await ax(); if (!d.anim || d.anim.t >= tt) break; await sleep(15); }
    await p.evaluate(() => { window.__holdSim = true; });
    const d = await ax(); const pr = await p.evaluate(() => ({ ...window.__probe(), pen: window.__pen(), lb: window.__lb() }));
    probes.push({ tag, t: d.anim && +d.anim.t.toFixed(3), state: d.state, ...pr });
    await close('throw_' + tag + '_rb', 'rb', 'spine_03', 1.9); await close('throw_' + tag + '_lf', 'lf', 'spine_03', 2.0);
    await release();
  }
  await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(1.5);
  console.log('throw probes', JSON.stringify(probes));
  ok('throw: no axe in the body while in hand', probes.filter(x => x.pen && x.state !== 'flying' && x.state !== 'embedded').every(x => x.pen.cm <= 0.5), probes.map(x => [x.tag, x.state, x.pen]));
  const st = probes.find(x => x.tag === 'release');
  const ck = probes.find(x => x.tag === 'cock');
  ok('throw: hip dip (vs the cocked pose) + left-foot step, soles not under the floor', st && ck && st.lb.hip < ck.lb.hip - 2 && st.lb.lAhead > lb0.lAhead + 4 && probes.every(x => x.lb.fl >= lb0.fl - 2 && x.lb.fr >= lb0.fr - 2), { idle: lb0, at: probes.map(x => [x.tag, x.lb]) });
  // ---- 3. recall: the reach (palm up, fingers spread) held until the catch, then the catch recoil, in slow motion
  await back();
  await p.evaluate(() => { window.__sinTimeScale = 1; window.__sinHero().axe.throw(); }); await waitGame(1.6);
  await p.evaluate(() => { window.__sinTimeScale = 0.15; window.__sinHero().axe.recall(); });
  await waitGame(0.4);   // the reach held, before the axe arrives
  await p.evaluate(() => { window.__holdSim = true; });
  const rp = await p.evaluate(() => ({ st: window.__sinHero().axe.state(), ...window.__probe(), lb: window.__lb() }));
  await close('recall_reach_rb', 'rb', 'spine_03', 1.9); await close('recall_hand_rf', 'rf', 'hand_r', 0.6); await close('recall_reach_lf', 'lf', 'spine_03', 2.0);
  await release();
  // freeze the sim from inside the page on the exact recoil times (catch frame, peak, settle)
  const catches = [];
  for (const [tag, at] of [['catch', 0.0], ['recoil', 0.05], ['settle', 0.16]]) {
    await p.evaluate(at => { window.__holdAt = at; const h = window.__sinHero(); const f = () => { const d = h.axe.debug(); if (d.state === 'none' && d.recoil < 0.42 && d.recoil >= window.__holdAt) { window.__holdSim = true; return; } requestAnimationFrame(f); }; requestAnimationFrame(f); }, at);
    for (let i = 0; i < 400 && !(await p.evaluate(() => window.__holdSim)); i++) await sleep(50);
    catches.push({ tag, ...(await p.evaluate(() => ({ ...window.__probe(), pen: window.__pen(), lb: window.__lb(), d: (({ recoil, freeze }) => ({ recoil, freeze }))(window.__sinHero().axe.debug()), trauma: window.__sinHero().axe.debug().fx?.trauma }))) });
    await close('catch_' + tag + '_rb', 'rb', 'spine_03', 1.9); await close('catch_' + tag + '_lf', 'lf', 'spine_03', 2.0);
    await release();
  }
  await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(1.0);
  console.log('recall', JSON.stringify(rp), JSON.stringify(catches));
  ok('catch: knee dip and no axe in the body', catches.some(x => x.lb.hip < rp.lb.hip - 1) && catches.every(x => !x.pen || x.pen.cm <= 0.5), catches.map(x => [x.tag, x.lb.hip, x.pen, x.elbow]));
  const d3 = await ax();
  ok('no axe sounds', d3.fx && d3.fx.sounds === 0, d3.fx && d3.fx.sounds);
  ok('no console errors', errs.length === 0, errs.slice(0, 4));
  fs.writeFileSync(OUT + '/results.json', JSON.stringify({ results, idle: lb0, probes, recall: rp, catches, timeline: tl }, null, 1));
  console.log(results.filter(r => r.pass).length + '/' + results.length + ' passed');
  await b.close(); process.exit(results.every(r => r.pass) ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(2); });
