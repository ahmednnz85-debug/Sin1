(async () => { window.__ONLY = 1;
  const L = window.__lab, h = L.hero;
  L.place(0, 1.3, 0); L.set(0, 0, 0, true); L.press('axe'); L.advance(90);
  const bones = {}; h.root.traverse(o => { if (o.isBone) bones[o.name] = o; });
  const names = ['pelvis', 'spine_03', 'head', 'hand_r', 'hand_l', 'calf_l', 'calf_r', 'foot_l', 'foot_r'].filter(n => bones[n]);
  const rest = {}; const Q = h.root.quaternion.constructor, V = h.root.position.constructor;
  const res = {};
  const run = (name, presses, frames) => {
    L.place(0, 1.3, 0); L.setYaw && L.setYaw(0); L.set(0, 0, 0, true); L.advance(40);
    const prev = {}, prevP = {}; let f = 0, lastClip = null, lastChange = -99; const g0 = h.root.position.y;
    const r = { pop: 0, popAt: '', blendPop: 0, blendAt: '', pen: 9, penAt: '', slide: 0, slideAt: '', slideSum: 0, slideN: 0, clips: [] };
    const pk = presses.slice(); const multi = {};
    const step = () => {
      while (pk.length && pk[0][1] <= f) { const k = pk.shift()[0]; if (typeof k === 'function') k(); else L.press(k); }
      L.advance(1); f++;
      h.root.updateMatrixWorld(true);
      const clip = h.combat.timeline().clip || ''; if (clip !== lastClip) { lastClip = clip; lastChange = f; if (!r.clips.includes(clip)) r.clips.push(clip); }
      const gy = h.root.position.y;
      for (const n of names) {
        const q = bones[n].getWorldQuaternion(new Q()); const qr = h.root.quaternion.clone().invert().multiply(q);
        if (prev[n]) { const a = 2 * Math.acos(Math.min(1, Math.abs(prev[n].dot(qr)))) * 57.3;
          if (f - lastChange <= 8 && f > 2) { if (a > r.blendPop) { r.blendPop = +a.toFixed(1); r.blendAt = n + '@' + clip + ':' + f; } }
          else if (a > r.pop) { r.pop = +a.toFixed(1); r.popAt = n + '@' + clip + ':' + f; } }
        prev[n] = qr;
      }
      for (const s of ['l', 'r']) {
        const b = bones['ball_' + s] || bones['foot_' + s]; const p = b.getWorldPosition(new V()); const hy = p.y - gy;
        if (hy < r.pen) { r.pen = +hy.toFixed(3); r.penAt = s + '@' + clip + ':' + f; }
        const pp = prevP[s]; if (pp && hy < 0.07 && Math.abs(p.y - pp.y) * 60 < .25) { const v = Math.hypot(p.x - pp.x, p.z - pp.z) * 60; r.slideSum += v; r.slideN++; if (v > r.slide) { r.slide = +v.toFixed(2); r.slideAt = s + '@' + clip + ':' + f; } }
        prevP[s] = p;
      }
    };
    while (f < frames) step();
    r.slideMean = +(r.slideSum / Math.max(1, r.slideN)).toFixed(3); delete r.slideSum;
    L.set(0, 0, 0, true); L.advance(80); res[name] = r;
  };
  const C = window.SinHero.CONFIG;
  const chainRun = (name, kinds, frames) => { let i = 0, lastKey = null, n = 0; const pr = [];
    const fn = () => { const k = h.combat.timeline().key; if (k && k !== lastKey) { lastKey = k; n++; } const A = k && (C.AXE_ATTACKS[k] || C.ATTACKS[k]);
      if (i < kinds.length && (i === 0 || (A && n === i && h.combat.timeline().time >= A.open + .04))) { L.press(kinds[i]); i++; } };
    for (let f = 0; f < frames; f++) pr.push([fn, f]); run(name, pr, frames); res[name].keys = n; };
  const sprint = () => L.set(1, 0, 1, true, true), stop = () => L.set(0, 0, 0, true);
  const D = new V(0, 0, -1), DL = new V(1, 0, 0);
  chainRun('H4', ['heavy', 'heavy', 'heavy', 'heavy'], 520);
  chainRun('HHLLH', ['heavy', 'heavy', 'light', 'light', 'heavy', 'heavy'], 760);
  if (window.__ONLY) { run('roll', [[sprint, 0], ['dodge', 60], [stop, 64]], 150); chainRun('HHLLH', ['heavy', 'heavy', 'light', 'light', 'heavy', 'heavy'], 760); return JSON.stringify(res); }
  chainRun('kick', ['heavy', 'heavy', 'heavy', 'light', 'light', 'heavy'], 700);
  chainRun('HHLH', ['heavy', 'heavy', 'light', 'heavy', 'light', 'heavy'], 700);
  run('sprintL', [[sprint, 0], ['light', 70], [stop, 75]], 170);
  run('sprintH', [[sprint, 0], ['heavy', 70], [stop, 75]], 260);
  run('dodgeF', [[() => L.set(1, 0, 1, true), 0], ['dodge', 2], [stop, 5]], 80);
  run('dodgeB', [[() => L.set(-1, 0, 1, true), 0], ['dodge', 2], [stop, 5]], 90);
  run('roll', [[sprint, 0], ['dodge', 60], [stop, 64]], 150);
  run('hitF', [[() => h.combat.hit({ medium: true, dir: D, damage: 5 }), 0]], 90);
  run('hitL', [[() => h.combat.hit({ medium: true, dir: DL, damage: 5 }), 0]], 90);
  run('hitR', [[() => h.combat.hit({ medium: true, dir: new V(-1, 0, 0), damage: 5 }), 0]], 90);
  run('rage', [[() => h.combat.fillRage(1), 0], ['rage', 2]], 170);
  run('lightRef', [['light', 0], ['light', 22], ['light', 46]], 150);
  return JSON.stringify(res);
})()
