#!/usr/bin/env node
/* Directional locomotion check in the real game (Chromium, phone viewport, real touch input through CDP).

   node static-server.mjs &
   THREE_DIR=/path/to/node_modules/three node tests/hero-loco-directions.cjs --out <dir> [--level OUT-PLAZA]
        [--suite fixed,angles,hold,run] [--angles 45,90,180,270] [--shots 1] [--hold 2.4] [--angle-dirs B,R,...]

   Opens index.html?dev=1&level=<id>&debugLoco=1 (developer direct entry + the locomotion debug HUD), then drives the
   on-screen stick with a touch (all 8 directions, full deflection) and the camera with a touch drag on the right half:
     fixed   8 directions with the camera untouched
     angles  camera dragged to body+45/90/180/270 deg first, then the 8 directions
     hold    long holds (backward, sideways, diagonal), plus a camera drag while the stick stays held
     run     forward / sideways run with the thumb at the stick rim (the approved sprint and its body turn are unchanged)
   Per frame (window.SinLocoDebug.trace): stick, input travel vector, measured displacement, camera yaw, latched basis,
   body yaw, clips and weights, ball-of-foot positions. Pass criteria per run (after 0.8 s of game time):
     displacement heading within 5 deg of the camera-relative stick, input heading within 2 deg of basis + stick angle,
     body heading within 3 deg of the camera heading at the press and drifting < 1 deg, camera drifting < 1 deg,
     the expected directional clip(s) carrying the base weight. Screenshots (HUD visible) per run, a frame strip per direction.
   Output: <out>/loco-report.json, <out>/loco-report.md, <out>/shots/*.png */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'loco-check'), LEVEL = opt('level', 'OUT-PLAZA');
const BASE = opt('url', 'http://127.0.0.1:8080/index.html');
const SUITES = opt('suite', 'fixed,angles,hold,run').split(',');
const ANGLES = opt('angles', '45,90,180,270').split(',').map(Number);
const HOLD = +opt('hold', '2.4');
const HOLD_DIRS = opt('hold-dirs', 'B,R,L,BL').split(',').filter(x => x && x !== 'none');
const ANGLE_DIRS = opt('angle-dirs', '') ? opt('angle-dirs').split(',') : null;   // subset of directions for the angles suite
const SHOTS = opt('shots', '1') === '1';
const THREE_DIR = process.env.THREE_DIR;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true });

// stick directions: name, forward, strafe (+ = right), heading offset from the camera (deg, + = toward +X / screen left)
const S2 = Math.SQRT1_2;
const DIRS = [['F', 1, 0], ['FR', S2, S2], ['R', 0, 1], ['BR', -S2, S2], ['B', -1, 0], ['BL', -S2, -S2], ['L', 0, -1], ['FL', S2, -S2]]
  .map(([n, fw, st]) => ({ n, fw, st, off: Math.atan2(-st, fw) * 180 / Math.PI }));
// clips expected to carry the walk for each direction (forward walk_casual, strafes, backpedal; diagonals = two neighbours)
const CLIP = { F: 'walk_casual', R: 'Loco_Walk_R', B: 'Loco_Walk_B', L: 'Loco_Walk_L_mirror' };   // left strafe = Loco_Walk_R mirrored on the rig at load
// diagonals: the forward walk / backpedal on hips yawed toward the travel (HIP_TWIST), not a blend with the side-step
const EXPECT = { F: ['F'], FR: ['F'], R: ['R'], BR: ['B'], B: ['B'], BL: ['B'], L: ['L'], FL: ['F'] };
const wrap = a => { a = ((a + 180) % 360 + 360) % 360 - 180; return a; };
const median = a => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
const pct = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : NaN; };
const r1 = v => Number.isFinite(v) ? +v.toFixed(1) : null, r2 = v => Number.isFinite(v) ? +v.toFixed(2) : null;

(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 300)));
  if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await page.goto(`${BASE}?dev=1&level=${LEVEL}&debugLoco=1`);
  await page.waitForFunction('window.__sinDev && (window.__sinDev.ready || window.__sinDev.error)', null, { timeout: 900000, polling: 1000 });
  const devErr = await page.evaluate(() => window.__sinDev.error || null);
  if (devErr) throw new Error('dev entry failed: ' + devErr);
  const gait = await page.evaluate(() => window.__sinHero?.()?.debug().licensedGait || {});
  if (opt('require-licensed','0')==='1' && !['walk','wR','wB','wL','run'].every(k=>gait[k])) {
    throw new Error('licensed gait roles not loaded: ' + JSON.stringify(gait));
  }
  for (const [dir, k] of Object.entries({F:'walk',R:'wR',B:'wB',L:'wL'})) if(gait[k]) CLIP[dir]=gait[k];
  const sprintClip = gait.run || 'sprint_loop_quaternius';
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const touches = new Map();
  const sendTouch = type => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches.values()].map(t => ({ x: t.x, y: t.y, id: t.id, radiusX: 4, radiusY: 4, force: 1 })) });
  async function touch(id, x, y, phase) {
    // CDP diffs touchPoints against the previous event; touchEnd must be empty and releases every finger, so a finger
    // lifted while another stays down is sent as a touchMove carrying only the remaining points
    if (phase === 'end') { touches.delete(id); if (touches.size) await sendTouch('touchMove'); else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return; }
    touches.set(id, { id, x, y }); await sendTouch(phase === 'start' ? 'touchStart' : 'touchMove');
  }
  const stick = await page.evaluate(() => { const r = document.getElementById('stick').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, R: Math.max(24, r.width * 0.5 - 6) }; });
  // walk = the thumb inside the run rim (0.7 of the travel); run = the thumb at the rim (one stick for both)
  async function stickDown(d, run = false) {
    await touch(1, stick.x, stick.y, 'start');
    for (const k of run ? [0.35, 0.7, 1.0] : [0.35, 0.55, 0.7]) await touch(1, stick.x + d.st * stick.R * k, stick.y - d.fw * stick.R * k, 'move');
  }
  const stickUp = () => touch(1, 0, 0, 'end');
  const trace = () => page.evaluate(() => SinLocoDebug.trace.slice(-1)[0] || null);
  const traceLen = () => page.evaluate(() => SinLocoDebug.trace.length);
  const gameTime = () => page.evaluate(() => (SinLocoDebug.trace.slice(-1)[0] || { t: 0 }).t);
  async function waitGame(sec) { const t0 = await gameTime(); while ((await gameTime()) - t0 < sec) await page.waitForTimeout(60); }
  async function frames(n) { const l0 = await traceLen(); while ((await traceLen()) < l0 + n) await page.waitForTimeout(30); }
  // camera: touch drags on the right half (the game's own camera input), until the camera heading is within 1 deg
  async function camTo(targetYaw) {
    for (let it = 0; it < 6; it++) {
      await frames(1);
      const cur = (await trace()).camYaw, rem = wrap(targetYaw - cur);
      if (Math.abs(rem) < 1) return cur;
      const px = Math.max(-360, Math.min(360, -rem / (0.005 * 180 / Math.PI)));   // yaw -= dx * 0.005
      const x0 = px < 0 ? 470 : 830, y0 = 140, steps = Math.max(2, Math.ceil(Math.abs(px) / 24));
      await touch(2, x0, y0, 'start');
      for (let i = 1; i <= steps; i++) await touch(2, x0 + px * i / steps, y0, 'move');
      await touch(2, 0, 0, 'end');
    }
    await frames(1); return (await trace()).camYaw;
  }
  async function respawn() { await page.evaluate(() => { SinDevHub.respawn(); SinLocoDebug.reset(); }); await frames(3); await waitGame(0.6); }
  async function shot(name) {   // software GL in CI can be slow to hand over a frame: retry, never abort the run
    if (!SHOTS) return;
    for (let i = 0; i < 3; i++) { try { await page.screenshot({ path: path.join(OUT, 'shots', name + '.png'), timeout: 90000 }); return; } catch (e) { if (i === 2) errors.push('screenshot ' + name + ': ' + String(e).slice(0, 120)); } }
  }

  function analyse(fr, d, opts = {}) {
    const t0 = fr[0].t, st = fr.filter(f => f.t - t0 >= (opts.settle ?? 0.8) && f.mag >= 0.1);
    const basis = fr[0].ctrlYaw, camAtPress = fr[0].camYaw;
    const expIn = wrap(basis + d.off);
    const moving = st.filter(f => f.mvSpeed > 0.1 && f.err != null);
    const errs = moving.map(f => Math.abs(f.err));
    const inErr = st.map(f => Math.abs(wrap(f.inYaw - expIn)));
    const bodyCam = st.map(f => Math.abs(wrap(f.bodyYaw - (opts.bodyRef ?? camAtPress))));
    const span = a => a.length ? Math.max(...a) - Math.min(...a) : 0;
    const unwrapSpan = key => { if (!st.length) return 0; const ref = st[0][key]; return span(st.map(f => wrap(f[key] - ref))); };
    // clip weights: mean over the settled frames
    const W = {}; for (const f of st) for (const it of f.clips.split(' ')) { if (!it) continue; const i = it.lastIndexOf(':'); W[it.slice(0, i)] = (W[it.slice(0, i)] || 0) + +it.slice(i + 1) / st.length; }
    const exp = (opts.expect || EXPECT[d.n]).map(k => CLIP[k]);
    const expW = exp.reduce((s, n) => s + (W[n] || 0), 0);
    const clipOk = opts.run ? (W[sprintClip] || 0) > 0.9 : exp.length === 1 ? expW > 0.85 : expW > 0.9 && exp.every(n => (W[n] || 0) > 0.2);
    // planted foot slide: of the balls within 2.5 cm of their lowest height in this run (both frames), the slower one
    // carries the weight (a swing foot skimming low is not the support foot)
    const slide = [];
    const minY = [0, 3].map(k => Math.min(...st.filter(f => f.feet && f.feet.length >= 6).map(f => f.feet[k + 1])));
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i]; if (!a.feet || a.feet.length < 6 || b.dt <= 0) continue;
      let v = Infinity;
      for (const [j, k] of [[0, 0], [1, 3]]) if (b.feet[k + 1] < minY[j] + 0.025 && a.feet[k + 1] < minY[j] + 0.025)
        v = Math.min(v, Math.hypot(b.feet[k] - a.feet[k], b.feet[k + 2] - a.feet[k + 2]) / b.dt);
      if (Number.isFinite(v)) slide.push(v);
    }
    const speed = median(st.map(f => f.mvSpeed));
    const blocked = speed < 0.2;
    const res = {
      dir: d.n, frames: fr.length, settledFrames: st.length, gameSeconds: r2(fr.at(-1).t - t0),
      camAtPress: r1(camAtPress), basis: r1(basis), expectedHeading: r1(expIn),
      inputHeadingErrMax: r1(Math.max(0, ...inErr)), moveErrMean: r1(errs.reduce((s, x) => s + x, 0) / (errs.length || 1)), moveErrMax: r1(Math.max(0, ...errs)),
      bodyYawFinal: r1(st.at(-1)?.bodyYaw), bodyVsCamMax: r1(Math.max(0, ...bodyCam)), bodyDrift: r1(unwrapSpan('bodyYaw')), camDrift: r1(unwrapSpan('camYaw')),
      speed: r2(speed), clips: Object.fromEntries(Object.entries(W).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => [k, r2(v)])), expectedClips: opts.run ? [sprintClip] : exp,
      footSlideMedian: r2(median(slide)), footSlideP90: r2(pct(slide, 0.9)), blocked
    };
    const okHead = res.moveErrMax <= 5 && res.inputHeadingErrMax <= 2;
    const okBody = opts.run ? true : res.bodyVsCamMax <= 3 && res.bodyDrift <= 1;
    res.pass = !blocked && okHead && okBody && res.camDrift <= (opts.camDriftMax ?? 1) && clipOk && st.length >= 5;
    res.why = res.pass ? '' : [blocked && 'blocked', !okHead && 'heading', !okBody && 'body', res.camDrift > (opts.camDriftMax ?? 1) && 'camera', !clipOk && 'clip', st.length < 5 && 'frames'].filter(Boolean).join(',');
    return res;
  }
  async function runDir(tag, d, { hold = HOLD, cam = null, strip = false, run = false } = {}) {
    await respawn();
    if (cam != null) { const body = (await trace()).bodyYaw; await camTo(wrap(body + cam)); }
    const l0 = await traceLen();
    await stickDown(d, run);
    const shotsAt = strip ? [0.15, 0.45, 0.75, 1.05, 1.35, 1.65, 1.95, 2.25] : [Math.min(1.4, hold * 0.6)];
    let k = 0; const t0 = await gameTime();
    while ((await gameTime()) - t0 < hold) {
      const el = (await gameTime()) - t0;
      if (k < shotsAt.length && el >= shotsAt[k]) { await shot(`${tag}_${d.n}${strip ? '_' + k : ''}`); k++; }
      await page.waitForTimeout(40);
    }
    await stickUp();
    const fr = await page.evaluate(l0 => SinLocoDebug.trace.slice(l0), l0);
    const i0 = fr.findIndex(f => f.mag >= 0.1); const i1 = fr.findLastIndex(f => f.mag >= 0.1);
    await waitGame(0.5);
    return { fr: fr.slice(i0, i1 + 1) };
  }

  const report = { level: LEVEL, url: `index.html?dev=1&level=${LEVEL}&debugLoco=1`, started: new Date().toISOString(), suites: {}, errors };
  const save = () => fs.writeFileSync(path.join(OUT, 'loco-report.json'), JSON.stringify(report, null, 1));
  const traces = {};
  if (SUITES.includes('fixed')) {
    report.suites.fixed = [];
    for (const d of DIRS) { const { fr } = await runDir('fixed', d, { strip: true }); traces['fixed_' + d.n] = fr; report.suites.fixed.push(analyse(fr, d)); save(); console.log('fixed', JSON.stringify(report.suites.fixed.at(-1))); }
  }
  if (SUITES.includes('angles')) {
    report.suites.angles = {};
    for (const a of ANGLES) {
      report.suites.angles[a] = [];
      for (const d of DIRS.filter(x => !ANGLE_DIRS || ANGLE_DIRS.includes(x.n))) { const { fr } = await runDir('cam' + a, d, { cam: a }); traces[`cam${a}_${d.n}`] = fr; report.suites.angles[a].push({ camOffset: a, ...analyse(fr, d) }); save(); console.log('cam', a, JSON.stringify(report.suites.angles[a].at(-1))); }
    }
  }
  if (SUITES.includes('hold')) {
    report.suites.hold = [];
    for (const n of HOLD_DIRS) {
      const d = DIRS.find(x => x.n === n); const { fr } = await runDir('hold', d, { hold: 6 }); traces['hold_' + n] = fr;
      report.suites.hold.push({ kind: 'hold 6 s', ...analyse(fr, d) }); save(); console.log('hold', JSON.stringify(report.suites.hold.at(-1)));
    }
    // stick held to the right, the camera dragged 60 deg mid-walk: basis and body follow the manual camera, then hold still
    {
      const d = DIRS.find(x => x.n === 'R');
      await respawn(); const l0 = await traceLen();
      await stickDown(d); await waitGame(1.5);
      const before = await trace(); await camTo(wrap(before.camYaw + 60)); await shot('hold_R_camdrag');
      const lA = await traceLen(); await waitGame(2.5); await stickUp();
      const fr = await page.evaluate(l0 => SinLocoDebug.trace.slice(l0), lA);
      const all = await page.evaluate(l0 => SinLocoDebug.trace.slice(l0), l0); traces.hold_R_camdrag = all;
      if (!fr.filter(f => f.mag >= 0.1).length) console.log('hold-drag diag', JSON.stringify({ l0, lA, len: all.length, tail: all.slice(-5).map(f => ({ t: f.t, mag: f.mag, cam: f.camYaw })) }));
      const r = analyse(fr.filter(f => f.mag >= 0.1), d, { settle: 0.6 });
      report.suites.hold.push({ kind: 'stick held right, camera dragged +60 deg mid-walk (analysed after the drag)', camBefore: r1(before.camYaw), ...r });
      save(); console.log('hold-drag', JSON.stringify(report.suites.hold.at(-1)));
      await waitGame(0.5);
    }
  }
  if (SUITES.includes('run')) {
    report.suites.run = [];
    for (const n of ['F', 'R']) {
      const d = DIRS.find(x => x.n === n); const { fr } = await runDir('run', d, { run: true, hold: 2.4 }); traces['run_' + n] = fr;
      report.suites.run.push({ kind: 'run button held', ...analyse(fr, d, { run: true, camDriftMax: 360 }) }); save(); console.log('run', JSON.stringify(report.suites.run.at(-1)));
    }
  }
  if (SUITES.includes('run8')) {
    // round 3: the one-stick run held 4 s in all 8 directions. The travel never turns while the stick is held (move error
    // vs the basis at the press <= 5 deg); the camera only swings behind a run inside the forward cone, so for the
    // side / back / back-diagonal runs it must not turn (drift <= 1 deg) - the old auto-follow turned a held back-run around.
    report.suites.run8 = [];
    for (const d of DIRS) {
      const { fr } = await runDir('run8', d, { run: true, hold: 4 }); traces['run8_' + d.n] = fr;
      const cone = Math.abs(d.off) < 50;
      report.suites.run8.push({ kind: 'run held 4 s', ...analyse(fr, d, { run: true, camDriftMax: cone ? 360 : 1 }) }); save(); console.log('run8', JSON.stringify(report.suites.run8.at(-1)));
    }
  }
  if (SUITES.includes('sweep')) {
    // round 3: the stick stays down and steps round all 8 directions (walk, then run): every step is read against the
    // camera heading at that moment (exact camera-relative), the travel settles within 6 deg, the lens never jerks
    report.suites.sweep = [];
    for (const run of [false, true]) {
      await respawn(); await stickDown(DIRS[0], run); await waitGame(0.6);
      const k = run ? 1.0 : 0.7;
      for (const d of [...DIRS.slice(1), DIRS[0], DIRS[4], DIRS[0]]) {
        const l0 = await traceLen();
        await touch(1, stick.x + d.st * stick.R * k, stick.y - d.fw * stick.R * k, 'move');
        await waitGame(1.1);
        const fr = await page.evaluate(l0 => SinLocoDebug.trace.slice(l0), l0);
        const set = fr.filter(f => f.t - fr[0].t >= 0.55 && f.mvSpeed > 0.1 && f.err != null);
        const camAt = fr[0].camYaw, want = wrap(camAt + d.off);
        const moveErr = set.length ? Math.max(...set.map(f => Math.abs(wrap(f.mvYaw - want)))) : 999;
        let jerk = 0; for (let i = 2; i < fr.length; i++) jerk = Math.max(jerk, Math.abs(wrap(fr[i].camYaw - fr[i - 1].camYaw) - wrap(fr[i - 1].camYaw - fr[i - 2].camYaw)));
        const r = { kind: run ? 'sweep run' : 'sweep walk', dir: d.n, camAtStep: r1(camAt), expectedHeading: r1(want), moveErrMax: r1(moveErr), camJerkMax: r1(jerk), frames: fr.length };
        r.pass = moveErr <= (run ? 8 : 6) && jerk <= 2; r.why = r.pass ? '' : [moveErr > (run ? 8 : 6) && 'heading', jerk > 2 && 'jerk'].filter(Boolean).join(',');
        report.suites.sweep.push(r); save(); console.log('sweep', JSON.stringify(r));
      }
      if (run) await shot('sweep_run_end');
      await stickUp(); await waitGame(0.5);
    }
  }
  report.finished = new Date().toISOString();
  save();
  fs.writeFileSync(path.join(OUT, 'loco-traces.json'), JSON.stringify(traces));
  // markdown table
  const rows = [];
  const line = (suite, r) => rows.push(`| ${suite} | ${r.dir} | ${r.pass ? 'PASS' : 'FAIL ' + r.why} | ${r.expectedHeading} | ${r.moveErrMean} / ${r.moveErrMax} | ${r.inputHeadingErrMax} | ${r.camAtPress} | ${r.bodyYawFinal} (${r.bodyDrift}) | ${r.camDrift} | ${r.speed} | ${Object.entries(r.clips).map(([k, v]) => k + ' ' + v).join(', ')} | ${r.footSlideMedian} / ${r.footSlideP90} |`);
  for (const r of report.suites.fixed || []) line('camera fixed', r);
  for (const a of Object.keys(report.suites.angles || {})) for (const r of report.suites.angles[a]) line('camera +' + a + '°', r);
  for (const r of report.suites.hold || []) line(r.kind, r);
  for (const r of report.suites.run || []) line(r.kind, r);
  for (const r of report.suites.run8 || []) line(r.kind, r);
  for (const r of report.suites.sweep || []) rows.push(`| ${r.kind} | ${r.dir} | ${r.pass ? 'PASS' : 'FAIL ' + r.why} | ${r.expectedHeading} | - / ${r.moveErrMax} | - | ${r.camAtStep} | - | jerk ${r.camJerkMax} | | | |`);
  const all = [...(report.suites.fixed || []), ...Object.values(report.suites.angles || {}).flat(), ...(report.suites.hold || []), ...(report.suites.run || []), ...(report.suites.run8 || []), ...(report.suites.sweep || [])];
  fs.writeFileSync(path.join(OUT, 'loco-report.md'), `# Directional locomotion check — ${report.url}\n\n${all.filter(r => r.pass).length}/${all.length} runs pass. Page errors: ${errors.length}.\n\n` +
    '| suite | stick | result | expected heading° | move error mean / max° | input error° | camera° | body° (drift) | camera drift° | speed m/s | clips (mean base weight) | planted-foot slide m/s median / p90 |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n' + rows.join('\n') + '\n');
  console.log(`${all.filter(r => r.pass).length}/${all.length} pass; errors ${errors.length}`);
  await browser.close();
  process.exit(all.every(r => r.pass) && !errors.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(2); });
