/* Sîn VFX — weapon geometry profiles (shared by the VFX Laboratory and the game).
   Reads the authored meshes of Sîn's axe and the Guardian's staff (read-only), measures their
   real cutting edges / crown rim, and registers them on a SinVFX engine instance:
     SinVFXWeapons.axe(vfx, axeObject, rigName)      parts edge · back · head · handle, curve axe_edge
     SinVFXWeapons.staff(vfx, staffNode, rigName)    parts crown · blade · shaft · rim, curves crown_curve, blade_curve
   Classic script; reads window.THREE. */
(function (root) {
  'use strict';
  function ss(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
  // per-bin extreme of val(p) along key(p), linearly interpolated
  function profile(points, key, val, binW) {
    const m = new Map();
    for (const p of points) { const b = Math.round(key(p) / binW); const x = val(p); if (!m.has(b) || x > m.get(b)) m.set(b, x); }
    const keys = [...m.keys()].sort((a, b) => a - b);
    return k => {
      const b = k / binW, i0 = Math.floor(b), f = b - i0, a = m.get(i0), c = m.get(i0 + 1);
      if (a == null && c == null) { let best = 0, d = 1e9; for (const kk of keys) if (Math.abs(kk - b) < d) { d = Math.abs(kk - b); best = m.get(kk); } return best; }
      if (a == null) return c; if (c == null) return a; return a + (c - a) * f;
    };
  }
  function localPoints(T, obj) {
    obj.updateMatrixWorld(true);
    const inv = obj.matrixWorld.clone().invert(), out = [], v = new T.Vector3();
    obj.traverse(o => {
      if (!o.isMesh || o.userData.sinVfx || (o.material && o.material.isShaderMaterial)) return;
      const rel = inv.clone().multiply(o.matrixWorld), P = o.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) out.push(v.fromBufferAttribute(P, i).applyMatrix4(rel).clone());
    });
    return out;
  }
  const meshOf = o => o && (o.isMesh ? o : o.getObjectByProperty('isMesh', true));

  // Sîn's axe: handle along local +y, main crescent cutting edge on +z, small rear blade on -z
  function axe(vfx, axeObject, rig) {
    const T = root.THREE, axeMesh = meshOf(axeObject);
    if (!axeMesh) return null;
    const ap = localPoints(T, axeMesh);
    const HEAD = 0.185;
    const head = ap.filter(p => p.y > HEAD);
    const zMax = profile(head, p => p.y, p => p.z, 0.01), zMin = profile(head, p => p.y, p => -p.z, 0.01);
    const front = head.filter(p => p.z > 0.05), back = head.filter(p => p.z < -0.04);
    const yTop = Math.max(...front.map(p => p.y)), yBot = Math.min(...front.map(p => p.y));
    const bTop = Math.max(...back.map(p => p.y)), bBot = Math.min(...back.map(p => p.y));
    const curve = (y0, y1, n, f, sign) => Array.from({ length: n }, (_, i) => { const y = y0 + (y1 - y0) * i / (n - 1); return new T.Vector3(0, y, sign * f(y)); });
    return vfx.registerWeapon('axe', {
      root: axeMesh, rig, parts: ['edge', 'back', 'head', 'handle'], energy: 'moon_wave', ramp: 'frost', push: 0.0035, scale: 9,
      classify(p) {
        const h = ss(HEAD - 0.01, HEAD + 0.02, p.y);
        const ef = p.z > 0 ? (1 - ss(0.0, 0.02, zMax(p.y) - p.z)) * ss(0.04, 0.08, p.z) * h : 0;
        const eb = p.z < 0 ? (1 - ss(0.0, 0.022, zMin(p.y) + p.z)) * ss(0.025, 0.05, -p.z) * h : 0;
        return { mask: [ef, eb, h, 1 - h], edge: Math.max(ef, eb) };
      },
      curves: { axe_edge: { choose: [curve(yBot + 0.004, yTop - 0.004, 7, zMax, 1), curve(bBot + 0.003, bTop - 0.003, 5, zMin, -1)], center: new T.Vector3(0, (yTop + yBot) / 2, 0) } }
    });
  }

  // Guardian's staff (Guardian_Staff node space, y up): flat lower blade wide in x, shaft, round crown disc in the XY plane
  function staff(vfx, staffNode, rig) {
    const T = root.THREE;
    const sp = localPoints(T, staffNode);
    const BLADE = -1.15, CROWN = 0.05;
    const blade = sp.filter(p => p.y < BLADE), crown = sp.filter(p => p.y > CROWN);
    if (!blade.length || !crown.length) return null;
    const xr = profile(blade, p => p.y, p => Math.abs(p.x), 0.04);
    const cy = crown.reduce((a, p) => a + p.y, 0) / crown.length, cx = crown.reduce((a, p) => a + p.x, 0) / crown.length;
    const ang = p => Math.atan2(p.y - cy, p.x - cx), rad = p => Math.hypot(p.x - cx, p.y - cy);
    const rimR = profile(crown, ang, rad, 0.12);
    const bMin = Math.min(...blade.map(p => p.y));
    const bladeCurve = sign => Array.from({ length: 7 }, (_, i) => { const y = bMin + 0.04 + (BLADE - 0.1 - bMin - 0.04) * i / 6; return new T.Vector3(sign * xr(y), y, 0); });
    const rim = (a0, a1) => Array.from({ length: 7 }, (_, i) => { const a = a0 + (a1 - a0) * i / 6, r = rimR(a); return new T.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0); });
    const info = vfx.registerWeapon('staff', {
      root: staffNode, rig, parts: ['crown', 'blade', 'shaft', 'rim'], energy: 'gold_wave', ramp: 'gold', push: 0.006, scale: 2.2,
      sigilMaterial: 'Covenant_Staff_Sigil_Emission',
      classify(p) {
        const c = ss(CROWN - 0.05, CROWN + 0.08, p.y), b = 1 - ss(BLADE - 0.06, BLADE + 0.06, p.y), sh = Math.max(0, 1 - c - b);
        const rimE = c * (1 - ss(0, 0.07, rimR(ang(p)) - rad(p)));
        const bladeE = b * (1 - ss(0, 0.04, xr(p.y) - Math.abs(p.x)));
        return { mask: [c, b, sh, rimE], edge: Math.max(rimE, bladeE) };
      },
      curves: {
        blade_curve: { choose: [bladeCurve(1), bladeCurve(-1)], center: new T.Vector3(0, (bMin + BLADE) / 2, 0) },
        crown_curve: { choose: [0, 1, 2, 3, 4, 5].map(k => rim(k * Math.PI / 3 - Math.PI / 3, k * Math.PI / 3 + Math.PI / 3)), center: new T.Vector3(cx, cy, 0) }
      }
    });
    if (info) info.crownCenter = [cx, cy];
    return info;
  }

  root.SinVFXWeapons = { axe, staff, profile, localPoints };
})(typeof window !== 'undefined' ? window : globalThis);
