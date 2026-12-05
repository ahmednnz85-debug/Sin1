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

  ok('clips', await p.evaluate(() => window.__sinHero().weapon.draw2()));
  await p.evaluate(() => window.__sinHero().weapon.equip()); for (let i = 0; i < 80 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Equipped'; i++) await sleep(250); await waitGame(0.5); await p.evaluate(() => window.__sinHero().weapon.unequip()); for (let i = 0; i < 80 && (await p.evaluate(() => window.__sinHero().weapon.state())) !== 'Holstered'; i++) await sleep(250); await waitGame(0.3);

  const key = (code, down) => p.evaluate(({ code, down }) => { const ev = new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }); window.dispatchEvent(ev); }, { code, down });
  const H = () => p.evaluate(() => { const h = window.__sinHero(); return { w: h.weapon.state(), a: h.axe.state() }; });
  const MODE = process.env.MODE || 'all';
  // in-page per-frame recorder: facing (hero world yaw), spine twist vs pelvis, right arm bones in the chest frame, game time
  await p.evaluate(() => {
    const g = window.SinDevHub.game(), h = g.hero(), B = n => h.getObjectByName(n), T = THREE;
    const wq = o => o.getWorldQuaternion(new T.Quaternion());
    const names = ['upperarm_r', 'lowerarm_r', 'hand_r'], ch = B('spine_03'), pel = B('pelvis');
    window.__rec = null;
    const f = () => {
      if (window.__rec) {
        h.updateMatrixWorld(true);
        const hq = wq(h), fwd = new T.Vector3(0, 0, 1).applyQuaternion(hq), yaw = Math.atan2(fwd.x, fwd.z) * 57.2958;
        const cinv = wq(ch).invert(), arm = names.map(n => cinv.clone().multiply(wq(B(n))));
        const rel = wq(pel).invert().multiply(wq(ch)), tw = (() => { const e = new T.Euler().setFromQuaternion(rel, 'YXZ'); return [e.x * 57.3, e.y * 57.3, e.z * 57.3]; })();
        const axe = (() => { let a = null; g.scene.traverse(o => { if (!a && o.name === 'Axe') a = o; }); return a; })();
        window.__rec.push({ gt: window.__gt, yaw, tw, arm: arm.map(q => q.toArray()), ax: axe.getWorldPosition(new T.Vector3()).toArray(), hand: B('hand_r').getWorldPosition(new T.Vector3()).toArray(), pel: B('pelvis').getWorldPosition(new T.Vector3()).y - h.getWorldPosition(new T.Vector3()).y, hd: B('neck_01').getWorldPosition(new T.Vector3()).y - h.getWorldPosition(new T.Vector3()).y, hl: B('hand_r').getWorldPosition(new T.Vector3()).sub(h.getWorldPosition(new T.Vector3())).applyQuaternion(h.getWorldQuaternion(new T.Quaternion()).invert()).toArray(), wt: window.__sinHero().weapon.t(), ls: window.__sinHero().compat.state(), px: h.getWorldPosition(new T.Vector3()).toArray().map(v => +v.toFixed(2)), dbg: window.__sinHero().weapon.dbg() });
      }
      requestAnimationFrame(f);
    };
    f();
  });
  const startRec = () => p.evaluate(() => { window.__rec = []; });
  const stopRec = () => p.evaluate(() => { const r = window.__rec; window.__rec = null; return r; });
  const ang = (a, b) => { const d = (a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3]); return 2 * Math.acos(Math.min(1, Math.abs(d))) * 57.2958; };
  const armDeltas = rec => rec.slice(1).map((r, i) => Math.max(...r.arm.map((q, k) => ang(q, rec[i].arm[k]))));
  const handStep = rec => rec.slice(1).map((r, i) => Math.hypot(...r.hl.map((v, k) => v - rec[i].hl[k])) * 100);
  const handJerk = rec => { const st = handStep(rec); return st.slice(1).map((v, i) => Math.abs(v - st[i])); };
  const wrapD = d => ((d + 540) % 360) - 180;
  const eq = async () => { await p.evaluate(() => { window.__sinTimeScale = 3; window.__sinHero().weapon.equip(); }); for (let i = 0; i < 80 && (await H()).w !== 'Equipped'; i++) await sleep(80); await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(0.5); };
  const uneq = async () => { await p.evaluate(() => { window.__sinTimeScale = 3; window.__sinHero().weapon.unequip(); }); for (let i = 0; i < 80 && (await H()).w !== 'Holstered'; i++) await sleep(80); await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(0.5); };
  const R = {};
  await p.evaluate(() => { window.__sinTimeScale = 3; });

  // ---------- (1b) hand path continuity: standing draw vs running draw (hand position in the body frame, cm per frame at 0.25x)
  if (MODE === 'cmp') {
    const H2 = async () => p.evaluate(() => window.__sinHero().weapon.state());
    const series = async (tag, shots) => {
      await p.evaluate(() => { window.__sinTimeScale = 0.25; });
      await startRec(); await p.evaluate(() => window.__sinHero().weapon.equip());
      const targets = shots ? [0.1, 0.22, 0.34, 0.5] : []; let ti = 0;
      for (let i = 0; i < 300 && (await H2()) !== 'Equipped'; i++) {
        if (ti < targets.length && (await p.evaluate(() => window.__sinHero().weapon.t())) >= targets[ti]) { await close(`${tag}_draw_t${targets[ti]}`, 'r', 'spine_03', 2.4); await release(); ti++; }
        await sleep(40);
      }
      await p.evaluate(() => { window.__sinTimeScale = 1; });
      const rec = await stopRec(); const st = handStep(rec), jk = handJerk(rec);
      return { frames: rec.length, maxStepCm: +Math.max(...st).toFixed(1), medStepCm: +st.slice().sort((a, b) => a - b)[st.length >> 1].toFixed(1), maxJerkCm: +Math.max(...jk).toFixed(1), steps: st.map(v => +v.toFixed(1)).join(' ') };
    };
    await key('KeyW', false);
    R.stand = await series('stand', !process.env.QUICK); console.log('stand', JSON.stringify(R.stand));
    await uneq();
    await key(process.env.RK || 'KeyW', true); await key('ShiftLeft', true); await waitGame(1.0);
    R.run = await series('run', !process.env.QUICK); console.log('run', JSON.stringify(R.run));
    await p.evaluate(() => { window.__sinTimeScale = 3; }); await waitGame(0.5);
    await key(process.env.RK || 'KeyW', false); await key('ShiftLeft', false); await waitGame(0.5);
  }
  // ---------- (1) draw / sheathe while RUNNING (Shift + W): continuity of the right arm in the chest frame
  if (MODE === 'all' || MODE === 'run') {
    await key(process.env.RK || 'KeyW', true); await key('ShiftLeft', true); await waitGame(1.2);
    await p.evaluate(() => { window.__sinTimeScale = 0.25; });
    await startRec(); await p.evaluate(() => window.__sinHero().weapon.equip());
    for (let i = 0; i < 200 && (await H()).w !== 'Equipped'; i++) await sleep(60);
    await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(0.3);
    const rec = await stopRec(); const d = armDeltas(rec);
    const dt = rec.slice(1).map((r, i) => r.gt - rec[i].gt);
    R.drawRun = { frames: rec.length, durGT: +(rec[rec.length - 1].gt - rec[0].gt).toFixed(2), maxDelta: +Math.max(...d).toFixed(1), top: d.map((v, i) => [+v.toFixed(1), +rec[i + 1].gt.toFixed(3)]).sort((a, b) => b[0] - a[0]).slice(0, 6), medianDelta: +d.slice().sort((a, b) => a - b)[d.length >> 1].toFixed(2), dtMax: +Math.max(...dt).toFixed(3) };
    console.log('drawRun', JSON.stringify(R.drawRun)); if (process.env.DUMP) console.log('FRAMES', JSON.stringify(rec.map((r, i) => [+r.gt.toFixed(3), +r.wt.toFixed(3), i ? +d[i - 1].toFixed(1) : 0, r.ls + ' ' + r.px.join(',') + ' ' + r.dbg.map(x => x.join(':')).join('|')])));
    await p.evaluate(() => { window.__sinTimeScale = 3; }); await waitGame(0.6); await p.evaluate(() => { window.__sinTimeScale = 0.25; });
    await startRec(); await p.evaluate(() => window.__sinHero().weapon.unequip());
    for (let i = 0; i < 200 && (await H()).w !== 'Holstered'; i++) await sleep(60);
    await p.evaluate(() => { window.__sinTimeScale = 1; }); await waitGame(0.3);
    const rec2 = await stopRec(); const d2 = armDeltas(rec2);
    R.sheatheRun = { frames: rec2.length, durGT: +(rec2[rec2.length - 1].gt - rec2[0].gt).toFixed(2), maxDelta: +Math.max(...d2).toFixed(1), top: d2.map((v, i) => [+v.toFixed(1), +rec2[i + 1].gt.toFixed(3)]).sort((a, b) => b[0] - a[0]).slice(0, 6), medianDelta: +d2.slice().sort((a, b) => a - b)[d2.length >> 1].toFixed(2) };
    console.log('sheatheRun', JSON.stringify(R.sheatheRun));
    await key(process.env.RK || 'KeyW', false); await key('ShiftLeft', false); await waitGame(0.8);
    ok('run draw/sheathe: right arm continuous (max frame delta < 12 deg at 0.25x)', R.drawRun.maxDelta < 12 && R.sheatheRun.maxDelta < 12, R);
  }

  // ---------- (2) idle: just standing (armed and unarmed): spine / chest motion range over 8 s + close-ups
  if (MODE === 'all' || MODE === 'idle') {
    const idleRun = async tag => {
      await waitGame(3.0); await startRec(); await waitGame(8.0); const rec = await stopRec();
      const tws = rec.map(r => r.tw[1]), yaws = rec.map(r => r.yaw); const sw = a => +(Math.max(...a) - Math.min(...a)).toFixed(2);
      const hand = rec.map(r => r.hl); const hr = k => +(Math.max(...hand.map(h => h[k])) - Math.min(...hand.map(h => h[k]))).toFixed(3);
      R['idle_' + tag] = { frames: rec.length, spineTwistRange: sw(tws), yawRange: sw(yaws), handRangeCm: [hr(0), hr(1), hr(2)].map(v => +(v * 100).toFixed(1)) };
      console.log('idle_' + tag, JSON.stringify(R['idle_' + tag])); if (process.env.DUMP) console.log('HL', tag, 'pelRange', sw(rec.map(r => r.pel * 100)), 'neckYRange', sw(rec.map(r => r.hd * 100)), JSON.stringify(rec.filter((r, i) => i % 4 == 0).map(r => [+r.gt.toFixed(1), ...r.hl.map(v => +(v * 100).toFixed(1))])));
      if (tag === 'armed') { R.idlePen = await p.evaluate(() => window.__pen()); console.log('idlePen', JSON.stringify(R.idlePen)); }
      await close('idle_' + tag + '_f', 'f', 'spine_03', 2.6); await close('idle_' + tag + '_r', 'r', 'spine_03', 2.6); await release();
    };
    if ((await H()).w === 'Equipped') await uneq();
    await idleRun('unarmed'); await eq(); await idleRun('armed');
    ok('idle armed: axe-in-body penetration 0 cm', !R.idlePen || R.idlePen.cm <= 0.05, R.idlePen);
    ok('idle: standing still (chest swings < 3 deg, no yaw change)', R.idle_unarmed.spineTwistRange < 3 && R.idle_armed.spineTwistRange < 3 && R.idle_unarmed.yawRange < 1 && R.idle_armed.yawRange < 1, { u: R.idle_unarmed, a: R.idle_armed });
    await uneq();
  }
  // ---------- (3) charge + walk / run: facing and torso stay stable
  if (MODE === 'all' || MODE === 'charge') {
    await p.evaluate(() => { window.__sinTimeScale = 1; });
    if ((await H()).w !== 'Equipped') await eq();
    const charge = async (runIt, tag, wk = 'KeyW') => {
      await key('KeyT', true); await waitGame(0.8);
      const a0 = await p.evaluate(() => window.__sinHero().axe.state());
      await key(wk, true); if (runIt) await key('ShiftLeft', true);
      await startRec(); await waitGame(2.2);
      if (!process.env.QUICK) await close('charge_' + tag + '_b', 'b', 'spine_03', 2.2);
      if (!process.env.QUICK) await close('charge_' + tag + '_rf', 'rf', 'spine_03', 2.2);
      await p.evaluate(() => { window.__holdSim = false; });
      const rec = await stopRec();
      await key(wk, false); if (runIt) await key('ShiftLeft', false); await key('KeyT', false); await waitGame(2.0);
      const yaws = rec.map(r => r.yaw); let tot = 0, maxStep = 0; for (let i = 1; i < yaws.length; i++) { const s = wrapD(yaws[i] - yaws[i - 1]); tot += s; maxStep = Math.max(maxStep, Math.abs(s)); }
      const tws = rec.map(r => r.tw[1]); const twR = [Math.min(...tws), Math.max(...tws)];
      const arm = Math.max(...armDeltas(rec));
      R['charge_' + tag] = { state0: a0, frames: rec.length, yawTotalDeg: +tot.toFixed(1), yawMaxStep: +maxStep.toFixed(1), twistRange: twR.map(v => +v.toFixed(1)), armMaxDelta: +arm.toFixed(1), yawRange: [+Math.min(...yaws).toFixed(0), +Math.max(...yaws).toFixed(0)] };
      console.log('charge_' + tag, JSON.stringify(R['charge_' + tag]));
      await p.evaluate(() => window.__sinHero().axe.recall()); for (let i = 0; i < 60 && (await p.evaluate(() => window.__sinHero().axe.state())) !== 'none'; i++) await sleep(250); await waitGame(1.0);
    };
    await charge(false, 'walk'); await charge(true, 'run'); await charge(true, 'runback', 'KeyS'); await charge(false, 'strafe', 'KeyA');
    const cw = R.charge_walk, cr = R.charge_run;
    ok('charge + walk: no continuous rotation, torso stable', Math.abs(cw.yawTotalDeg) < 25 && cw.yawMaxStep < 8 && (cw.twistRange[1] - cw.twistRange[0]) < 40, cw);
    ok('charge + run: no continuous rotation, torso stable', Math.abs(cr.yawTotalDeg) < 25 && cr.yawMaxStep < 8 && (cr.twistRange[1] - cr.twistRange[0]) < 40, cr);
    for (const t of ['runback', 'strafe']) { const c = R['charge_' + t]; ok('charge + ' + t + ': stable', Math.abs(c.yawTotalDeg) < 25 && c.yawMaxStep < 8 && (c.twistRange[1] - c.twistRange[0]) < 40, c); }
  }
  ok('no console errors', errs.length === 0, errs.slice(0, 4));
  fs.writeFileSync(OUT + '/results.json', JSON.stringify({ results, R }, null, 1));
  console.log(results.filter(r => r.pass).length + '/' + results.length + ' passed');
  await b.close(); process.exit(results.every(r => r.pass) ? 0 : 1);
})().catch(e => { console.error('ERR', e); process.exit(2); });
