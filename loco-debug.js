/* Sîn — locomotion debug HUD (opt-in: index.html?debugLoco=1). Read-only: it never changes the game state.
   Shows, every frame: the locomotion clips and their weights, the stick, the input travel vector (camera-relative stick in
   world space), the measured displacement of the hero, the camera heading, the latched input basis and the body heading,
   and draws them as arrows at the hero's feet:
     yellow = input travel   green = actual displacement   cyan = camera heading   red = body heading
   Headings are world yaw in degrees: 0 = +Z, +90 = +X (the same convention as heroYaw / camera yaw in index.html).
   window.SinLocoDebug.trace keeps the last frames for automated checks. */
(function () {
  'use strict';
  const on = /(?:^|[?&])debugLoco=1(?:&|$)/.test(location.search);
  const deg = r => r * 180 / Math.PI;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const head = (x, z) => Math.hypot(x, z) > 1e-6 ? Math.atan2(x, z) : null;
  const f = (v, n = 2) => (v == null || !Number.isFinite(v) ? '  —  ' : (v >= 0 ? ' ' : '') + v.toFixed(n));
  const api = { enabled: on, trace: [], max: 3000, frame() {}, reset() { api.trace.length = 0; } };
  window.SinLocoDebug = api;
  if (!on) return;

  let box = null, arrows = null, t = 0, feet = null;
  function ensure(scene) {
    if (!box) {
      box = document.createElement('div');
      box.id = 'loco-debug';
      box.style.cssText = 'position:fixed;left:8px;top:calc(8px + env(safe-area-inset-top,0px));z-index:99999;pointer-events:none;' +
        'direction:ltr;text-align:left;white-space:pre;font:10px/1.3 ui-monospace,Menlo,monospace;color:#f4ead6;' +
        'background:rgba(0,0,0,.62);padding:6px 8px;border-radius:6px;max-width:44vw';
      document.body.appendChild(box);
    }
    const T = window.THREE;
    if (!arrows && T && T.ArrowHelper && scene) {
      const mk = c => { const a = new T.ArrowHelper(new T.Vector3(0, 0, 1), new T.Vector3(), 1, c, 0.18, 0.1); a.renderOrder = 999;
        a.traverse(o => { if (o.material) { o.material.depthTest = false; o.material.transparent = true; } }); a.userData.keepDuringPalace = true; scene.add(a); return a; };
      arrows = { input: mk(0xffd21f), move: mk(0x3dff6a), cam: mk(0x2fd8ff), body: mk(0xff3b3b) };
    }
  }
  function arrow(a, root, yaw, len, y) {
    if (!a) return;
    if (yaw == null || len < 1e-3) { a.visible = false; return; }
    a.visible = true;
    a.position.set(root.x, root.y + y, root.z);
    a.setDirection(new window.THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
    a.setLength(len, 0.18, 0.1);
  }
  api.frame = function (d) {
    const hero = d.hero, hr = d.hr; if (!hero || !hero.loco) return;
    ensure(d.scene);
    t += d.dt || 0;
    const L = hero.loco(), root = hero.root.position;
    if (!feet) feet = ['ball_l', 'ball_r'].map(n => hero.model.getObjectByName(n));
    const fp = []; for (const b of feet) { if (!b) continue; const e = b.matrixWorld.elements; fp.push(+e[12].toFixed(4), +e[13].toFixed(4), +e[14].toFixed(4)); }
    const mag = d.stick.mag, active = mag >= 0.1;
    const inYaw = active ? head(d.move.x, d.move.z) : null;
    const mvSpeed = Math.hypot(L.moved.x, L.moved.z), mvYaw = mvSpeed > 0.05 ? head(L.moved.x, L.moved.z) : null;
    const err = inYaw != null && mvYaw != null ? deg(wrap(mvYaw - inYaw)) : null;
    const rec = { t: +t.toFixed(4), dt: d.dt, fw: d.stick.fw, st: d.stick.st, mag, inX: active ? d.move.x : 0, inZ: active ? d.move.z : 0,
      inYaw: inYaw == null ? null : deg(inYaw), mvX: L.moved.x, mvZ: L.moved.z, mvSpeed, mvYaw: mvYaw == null ? null : deg(mvYaw), err,
      camYaw: deg(wrap(d.camYaw)), ctrlYaw: deg(wrap(d.ctrlYaw)), bodyYaw: deg(wrap(L.facing)), local: deg(L.local), target: L.target,
      strafe: !!L.strafe, running: !!hr.running, camManual: !!d.camManual, x: root.x, z: root.z,
      clips: L.clips.filter(c => /^(idle|cidle|walk|run|w[RBL])$/.test(c.key)).map(c => c.name + ':' + c.w.toFixed(2)).join(' '),
      dir: L.dirWeights, phase: L.phase, feet: fp };
    api.trace.push(rec); if (api.trace.length > api.max) api.trace.splice(0, api.trace.length - api.max);
    arrow(arrows?.input, root, inYaw, active ? 1.1 : 0, 0.06);
    arrow(arrows?.move, root, mvYaw, Math.min(1.6, mvSpeed * 0.9), 0.1);
    arrow(arrows?.cam, root, d.camYaw, 0.8, 0.14);
    arrow(arrows?.body, root, L.facing, 0.9, 0.18);
    box.textContent =
      'LOCO DEBUG  (yellow input / green moved / cyan camera / red body)\n' +
      'state   ' + L.target + (L.strafe ? '  strafe' : '') + (hr.running ? '  RUN' : '') + '\n' +
      'clips   ' + (L.clips.slice(0, 5).map(c => c.name + ' ' + c.w.toFixed(2)).join('\n        ') || '—') + '\n' +
      'stick   fw' + f(d.stick.fw) + ' st' + f(d.stick.st) + ' mag' + f(mag) + '\n' +
      'input   (' + f(rec.inX) + ',' + f(rec.inZ) + ')  hdg ' + f(rec.inYaw, 1) + '°\n' +
      'moved   (' + f(L.moved.x) + ',' + f(L.moved.z) + ') ' + f(mvSpeed) + ' m/s  hdg ' + f(rec.mvYaw, 1) + '°\n' +
      'error   ' + f(err, 1) + '°   local ' + f(rec.local, 1) + '°\n' +
      'camera  ' + f(rec.camYaw, 1) + '°  basis ' + f(rec.ctrlYaw, 1) + '°' + (d.camManual ? '  manual' : '') + '\n' +
      'body    ' + f(rec.bodyYaw, 1) + '°';
  };
})();
