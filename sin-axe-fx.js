/* Sîn — thrown-axe impact presentation (round 6, Leviathan-style throw / recall).
   Realistic, restrained, pooled: no sprite stars, no glow. Everything is allocated once on first use and recycled.
     dust     soft desaturated puffs (Points, value-noise billows), slow drift, slight settling gravity, alpha fade
     debris   small dark lit chunks (InstancedMesh, flat-shaded), gravity + floor bounce + spin, shrink out
     blood    dark-red droplets stretched along their velocity (lit), a faint short mist; no splat
     sparks   a few tiny short-lived streaks, only on stone / metal, cooling from orange to dull red
     decals   darkened gouge + hairline cracks with a fake relief (normal from the crack height), fade after ~10 s
     audio    procedural Web Audio hits per material (no assets), lazily created after a user gesture
     shake    trauma camera shake (squared falloff, small angles), applied only around the render and restored after
   API: SinAxeFX.create(THREE) -> { attach(scene), impact(kind, point, normal, dir, opts), impulse(a) (camera trauma), sound(kind, s), update(dt), stats() } */
(function () {
  'use strict';
  const N = { dust: 40, debris: 32, drops: 26, sparks: 18, decals: 8 };
  const SURF = {
    stone: { dust: [0.47, 0.44, 0.40], chunk: [0.33, 0.31, 0.29], sparks: 5, debris: 9, dustN: 7, decal: [0.06, 0.055, 0.05] },
    dirt: { dust: [0.43, 0.37, 0.30], chunk: [0.25, 0.20, 0.16], sparks: 0, debris: 8, dustN: 9, decal: [0.07, 0.05, 0.035] },
    flesh: { dust: [0.20, 0.02, 0.02], chunk: [0.2, 0.02, 0.02], sparks: 0, debris: 0, dustN: 0, decal: null },
    armor: { dust: [0.20, 0.02, 0.02], chunk: [0.2, 0.02, 0.02], sparks: 3, debris: 0, dustN: 0, decal: null },
    metal: { dust: [0.4, 0.4, 0.4], chunk: [0.3, 0.3, 0.3], sparks: 7, debris: 0, dustN: 1, decal: null }
  };
  function create(T) {
    let scene = null, built = false, seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), q1 = new T.Quaternion(), m1 = new T.Matrix4(), s1 = new T.Vector3(), Z = new T.Vector3(0, 0, 1), UP = new T.Vector3(0, 1, 0);
    const col = new T.Color();
    const metrics = { impacts: 0, dust: 0, debris: 0, drops: 0, sparks: 0, decals: 0, sounds: 0 };
    let dust, dustGeo, dustMat, deb, drops, sparks, decals = [], decalGeo;
    const P = { dust: [], debris: [], drops: [], sparks: [] };
    const cursor = { dust: 0, debris: 0, drops: 0, sparks: 0, decals: 0 };

    // ---------------------------------------------------------------- build (once)
    function build() {
      built = true;
      // dust: one Points draw, per-particle size / alpha / colour / seed
      dustGeo = new T.BufferGeometry();
      const pos = new Float32Array(N.dust * 3), size = new Float32Array(N.dust), alpha = new Float32Array(N.dust), c = new Float32Array(N.dust * 3), sd = new Float32Array(N.dust);
      for (let i = 0; i < N.dust; i++) { sd[i] = Math.random() * 100; pos[i * 3 + 1] = -1e4; }
      dustGeo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
      dustGeo.setAttribute('aSize', new T.BufferAttribute(size, 1).setUsage(T.DynamicDrawUsage));
      dustGeo.setAttribute('aAlpha', new T.BufferAttribute(alpha, 1).setUsage(T.DynamicDrawUsage));
      dustGeo.setAttribute('aColor', new T.BufferAttribute(c, 3).setUsage(T.DynamicDrawUsage));
      dustGeo.setAttribute('aSeed', new T.BufferAttribute(sd, 1));
      dustGeo.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);
      dustMat = new T.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { uPx: { value: 600 } },
        vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; attribute float aSeed; uniform float uPx;
          varying float vA; varying vec3 vC; varying float vS;
          void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
            gl_PointSize = clamp(aSize * uPx / max(0.2, -mv.z), 0.0, 260.0); vA = aAlpha; vC = aColor; vS = aSeed; }`,
        fragmentShader: `varying float vA; varying vec3 vC; varying float vS;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)) + vS) * 43758.5453); }
          float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
          void main(){ vec2 p = gl_PointCoord - 0.5; float r = length(p) * 2.0; if (r > 1.0) discard;
            float b = n(p * 3.2 + vS) * 0.6 + n(p * 7.0 - vS) * 0.4;
            float a = smoothstep(1.0, 0.15, r) * (0.55 + 0.45 * b) * vA; if (a < 0.004) discard;
            vec3 c = vC * (0.82 + 0.3 * (0.5 - gl_PointCoord.y)) * (0.85 + 0.25 * b);
            gl_FragColor = vec4(c, a); }`
      });
      dust = new T.Points(dustGeo, dustMat); dust.name = 'SinAxeFX_Dust'; dust.frustumCulled = false; dust.renderOrder = 3;
      for (let i = 0; i < N.dust; i++) P.dust.push({ on: false, p: new T.Vector3(), v: new T.Vector3(), age: 0, life: 1, s0: .1, s1: .5, a: .3, rise: 0 });
      // debris: lit, flat-shaded chips
      deb = new T.InstancedMesh(new T.IcosahedronGeometry(1, 0), new T.MeshStandardMaterial({ color: 0xffffff, roughness: .95, metalness: 0, flatShading: true }), N.debris);
      deb.name = 'SinAxeFX_Debris'; deb.frustumCulled = false; deb.castShadow = false;
      deb.instanceMatrix.setUsage(T.DynamicDrawUsage);
      for (let i = 0; i < N.debris; i++) { P.debris.push({ on: false, p: new T.Vector3(), v: new T.Vector3(), q: new T.Quaternion(), w: new T.Vector3(), age: 0, life: 1, size: .02, floor: -1e9, sx: 1, sy: 1 }); deb.setMatrixAt(i, m1.makeScale(0, 0, 0)); deb.setColorAt(i, col.setRGB(.3, .3, .3)); }
      // blood droplets: dark, glossy, stretched along the velocity
      drops = new T.InstancedMesh(new T.SphereGeometry(1, 6, 4), new T.MeshStandardMaterial({ color: 0x3d0505, roughness: .32, metalness: 0 }), N.drops);
      drops.name = 'SinAxeFX_Blood'; drops.frustumCulled = false; drops.instanceMatrix.setUsage(T.DynamicDrawUsage);
      for (let i = 0; i < N.drops; i++) { P.drops.push({ on: false, p: new T.Vector3(), v: new T.Vector3(), age: 0, life: 1, r: .01, floor: -1e9 }); drops.setMatrixAt(i, m1.makeScale(0, 0, 0)); }
      // sparks: tiny additive streaks that cool
      sparks = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: 0xffffff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }), N.sparks);
      sparks.name = 'SinAxeFX_Sparks'; sparks.frustumCulled = false; sparks.instanceMatrix.setUsage(T.DynamicDrawUsage);
      for (let i = 0; i < N.sparks; i++) { P.sparks.push({ on: false, p: new T.Vector3(), v: new T.Vector3(), age: 0, life: .15 }); sparks.setMatrixAt(i, m1.makeScale(0, 0, 0)); sparks.setColorAt(i, col.setRGB(0, 0, 0)); }
      // decals: gouge + hairline cracks, relief lit from above, darkening only
      decalGeo = new T.PlaneGeometry(1, 1);
      for (let i = 0; i < N.decals; i++) {
        const mat = new T.ShaderMaterial({
          transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
          uniforms: { uA: { value: 0 }, uSeed: { value: Math.random() * 50 }, uTint: { value: new T.Color(0.06, 0.055, 0.05) }, uLen: { value: 1 } },
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `varying vec2 vUv; uniform float uA; uniform float uSeed; uniform vec3 uTint; uniform float uLen;
            float h1(float x){ return fract(sin(x * 91.7 + uSeed) * 43758.5); }
            float hh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)) + uSeed) * 15731.7); }
            float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }
            float mark(vec2 p){
              // the gouge: a narrow slit along x (the blade line), deepest at the centre
              float slit = smoothstep(0.035, 0.0, abs(p.y) - 0.004 * (1.0 - abs(p.x) * 4.0)) * smoothstep(0.24 * uLen, 0.08, abs(p.x));
              // hairline cracks radiating from the slit, broken and tapering
              float r = length(p), a = atan(p.y, p.x), cr = 0.0;
              for (int k = 0; k < 7; k++) { float fk = float(k); float ang = (fk / 7.0) * 6.2832 + (h1(fk) - 0.5) * 0.9;
                float d = abs(sin(a - ang - (vn(p * 9.0 + fk) - 0.5) * 0.9 * r)) * r;
                float len = 0.18 + 0.27 * h1(fk + 13.0);
                cr += smoothstep(0.006, 0.0, d - 0.0015 * (1.0 - r / len)) * smoothstep(len, len * 0.35, r) * step(0.03, r); }
              float bruise = smoothstep(0.32, 0.0, r) * (0.35 + 0.65 * vn(p * 14.0)) * 0.35;
              return clamp(max(slit, min(cr, 1.0) * 0.8) + bruise, 0.0, 1.0); }
            void main(){ vec2 p = vUv - 0.5; float m = mark(p); if (m < 0.01) discard;
              float e = 0.006; float gx = mark(p + vec2(e, 0.0)) - mark(p - vec2(e, 0.0)); float gy = mark(p + vec2(0.0, e)) - mark(p - vec2(0.0, e));
              float relief = clamp(0.5 + (gy * 0.9 + gx * 0.35) * 2.2, 0.0, 1.0);   // lit edge (upper lip) slightly lighter, lower lip darker
              vec3 c = mix(uTint, uTint * 3.2 + 0.05, relief * 0.35);
              gl_FragColor = vec4(c, m * 0.72 * uA); }`
        });
        const mesh = new T.Mesh(decalGeo, mat); mesh.name = 'SinAxeFX_Decal'; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 2;
        decals.push({ mesh, age: 0, life: 12, on: false, fade: 0 });
      }
    }
    function attach(s) {
      if (!s) return;
      if (!built) build();
      if (scene !== s) {
        scene = s;
        for (const o of [dust, deb, drops, sparks, ...decals.map(d => d.mesh)]) { o.userData.keepDuringPalace = true; s.add(o); }
        hookShake(s);
      }
    }
    // axe-1.1: compile every FX program up front (they are all hidden until the first impact, so without this the first
    // hit compiles 5 shader programs mid-flight: a visible hitch on iPhone). Pools stay hidden afterwards.
    function warm(renderer, camera) {
      if (!scene || !renderer || !camera) return false;
      const objs = [dust, deb, drops, sparks, decals[0] && decals[0].mesh].filter(Boolean), vis = objs.map(o => o.visible);
      for (const o of objs) o.visible = true;
      try { renderer.compile(scene, camera); } catch (e) { console.warn('[axe fx] warm', e); }
      objs.forEach((o, i) => { o.visible = vis[i]; });
      return true;
    }
    function take(kind) { const pool = P[kind]; for (let k = 0; k < pool.length; k++) { const i = (cursor[kind] + k) % pool.length; if (!pool[i].on) { cursor[kind] = i + 1; return pool[i]; } } const i = cursor[kind]++ % pool.length; return pool[i]; }
    // random direction in the hemisphere around n, cone half-angle ~ spread (rad)
    function cone(out, n, spread) {
      v3.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize();
      out.copy(n).addScaledVector(v3, Math.sin(spread)).normalize();
      if (out.dot(n) < 0.05) out.addScaledVector(n, 0.4).normalize();
      return out;
    }

    // ---------------------------------------------------------------- impact
    // kind: stone | dirt | flesh | armor | metal; opts: { strength 0..1.5, floor (y of the floor under the hit), blade (world dir of the edge line), heavy }
    function impact(kind, point, normal, dir, opts = {}) {
      if (!scene) return;
      const S = SURF[kind] || SURF.stone, k = opts.strength ?? 1, floor = Number.isFinite(opts.floor) ? opts.floor : point.y - 2;
      metrics.impacts++;
      // dust billows off the surface, drifting with the blow, settling slowly
      const nd = Math.round(S.dustN * (0.7 + 0.4 * k));
      for (let i = 0; i < nd; i++) {
        const d = take('dust'); d.on = true; d.age = 0; d.life = 1.3 + rnd() * 1.1;
        cone(v1, normal, 1.0); d.p.copy(point).addScaledVector(normal, 0.05 + rnd() * 0.06);
        d.v.copy(v1).multiplyScalar(0.35 + rnd() * 0.9 * k).addScaledVector(dir, -0.25 * rnd());
        d.v.y += 0.12; d.s0 = 0.08 + rnd() * 0.06; d.s1 = (0.32 + rnd() * 0.34) * (0.8 + 0.3 * k); d.a = (0.20 + rnd() * 0.14) * Math.min(1.2, k); d.rise = -0.12;
        d.c = S.dust; metrics.dust++;
      }
      // debris: dark chips thrown out of the hole, bounce on the floor
      const nb = Math.round(S.debris * (0.6 + 0.5 * k));
      for (let i = 0; i < nb; i++) {
        const b = take('debris'); b.on = true; b.age = 0; b.life = 1.4 + rnd() * 1.2; b.size = 0.008 + rnd() * rnd() * 0.03;
        cone(v1, normal, 0.95); b.p.copy(point).addScaledVector(normal, 0.03);
        b.v.copy(v1).multiplyScalar(1.4 + rnd() * 3.2 * k); b.v.y += 0.8 + rnd() * 1.5;
        b.w.set(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).multiplyScalar(14); b.q.set(rnd(), rnd(), rnd(), rnd()).normalize();
        b.floor = floor; b.sx = 0.7 + rnd() * 0.6; b.sy = 0.5 + rnd() * 0.6;
        const t = 0.75 + rnd() * 0.4; deb.setColorAt(P.debris.indexOf(b), col.setRGB(S.chunk[0] * t, S.chunk[1] * t, S.chunk[2] * t)); metrics.debris++;
      }
      if (nb) deb.instanceColor.needsUpdate = true;
      // blood: few droplets along the exit of the blow + a faint mist
      if (kind === 'flesh' || kind === 'armor') {
        const nr = Math.round((kind === 'flesh' ? 12 : 6) * (0.6 + 0.4 * k));
        for (let i = 0; i < nr; i++) {
          const r = take('drops'); r.on = true; r.age = 0; r.life = 0.55 + rnd() * 0.4; r.r = 0.005 + rnd() * rnd() * 0.012;
          cone(v1, v2.copy(normal).addScaledVector(dir, 0.6).normalize(), 0.7);
          r.p.copy(point); r.v.copy(v1).multiplyScalar(1.2 + rnd() * 2.8 * k); r.v.y += 0.6 * rnd(); r.floor = floor; metrics.drops++;
        }
        for (let i = 0; i < 2; i++) {
          const d = take('dust'); d.on = true; d.age = 0; d.life = 0.35 + rnd() * 0.2;
          d.p.copy(point).addScaledVector(normal, 0.04); cone(d.v, normal, 0.8).multiplyScalar(0.5 + rnd() * 0.6);
          d.s0 = 0.06; d.s1 = 0.22 + rnd() * 0.12; d.a = 0.16; d.rise = -0.6; d.c = [0.22, 0.015, 0.015];
        }
      }
      // sparks: stone / metal only, small and brief
      const ns = Math.round(S.sparks * (0.6 + 0.4 * k));
      for (let i = 0; i < ns; i++) {
        const s = take('sparks'); s.on = true; s.age = 0; s.life = 0.07 + rnd() * 0.16;
        cone(v1, v2.copy(normal).addScaledVector(dir, -0.4).normalize(), 0.9);
        s.p.copy(point).addScaledVector(normal, 0.02); s.v.copy(v1).multiplyScalar(3.5 + rnd() * 5 * k); metrics.sparks++;
      }
      // decal
      if (S.decal && opts.decal !== false) {
        const d = decals[cursor.decals++ % decals.length]; d.on = true; d.age = 0; d.life = 11 + rnd() * 3;
        const m = d.mesh; m.visible = true; m.material.uniforms.uSeed.value = rnd() * 50; m.material.uniforms.uTint.value.setRGB(S.decal[0], S.decal[1], S.decal[2]);
        m.material.uniforms.uLen.value = opts.heavy ? 1.25 : 1;
        m.position.copy(point).addScaledVector(normal, 0.006);
        m.quaternion.setFromUnitVectors(Z, normal);
        if (opts.blade) {   // turn the slit (plane x) onto the blade line projected on the surface
          v1.copy(opts.blade).addScaledVector(normal, -opts.blade.dot(normal)); if (v1.lengthSq() > 1e-6) { v1.normalize(); v2.set(1, 0, 0).applyQuaternion(m.quaternion); const ang = Math.atan2(v3.crossVectors(v2, v1).dot(normal), v2.dot(v1)); q1.setFromAxisAngle(normal, ang); m.quaternion.premultiply(q1); }
        }
        m.scale.setScalar((opts.heavy ? 0.62 : 0.5) * (kind === 'dirt' ? 1.15 : 1)); m.material.uniforms.uA.value = 1; metrics.decals++;
      }
    }

    // ---------------------------------------------------------------- per frame
    // axe-1.1: a level teardown that disposes everything in the scene (deleteAttribute / array = null) can take the
    // pools with it; rebuild them instead of throwing in the rAF loop every frame.
    function lost() {
      const a = dustGeo && dustGeo.attributes;
      return !a || !a.position || !a.position.array || !a.aSize || !a.aAlpha || !a.aColor || !deb.instanceMatrix || !deb.instanceMatrix.array ||
        !drops.instanceMatrix || !drops.instanceMatrix.array || !sparks.instanceMatrix || !sparks.instanceMatrix.array ||
        (decalGeo && (!decalGeo.attributes.position || !decalGeo.attributes.position.array));
    }
    function rebuild() {
      const s = scene;
      for (const o of [dust, deb, drops, sparks, ...decals.map(d => d.mesh)]) if (o && o.parent) o.parent.remove(o);
      decals = []; built = false; scene = null; metrics.rebuilds = (metrics.rebuilds || 0) + 1;
      if (s) attach(s); else build();
    }
    function update(dt) {
      if (!built) return;
      if (lost()) { try { rebuild(); } catch (e) { built = false; return; } if (lost()) return; }
      const pos = dustGeo.attributes.position.array, sz = dustGeo.attributes.aSize.array, al = dustGeo.attributes.aAlpha.array, cc = dustGeo.attributes.aColor.array;
      let any = false;
      for (let i = 0; i < N.dust; i++) {
        const d = P.dust[i];
        if (!d.on) { if (al[i] !== 0) { al[i] = 0; pos[i * 3 + 1] = -1e4; } continue; }
        d.age += dt; if (d.age >= d.life) { d.on = false; al[i] = 0; pos[i * 3 + 1] = -1e4; continue; }
        any = true;
        const u = d.age / d.life, drag = Math.exp(-dt * 2.6);
        d.v.multiplyScalar(drag); d.v.y += d.rise * dt; d.p.addScaledVector(d.v, dt);
        pos[i * 3] = d.p.x; pos[i * 3 + 1] = d.p.y; pos[i * 3 + 2] = d.p.z;
        sz[i] = d.s0 + (d.s1 - d.s0) * (1 - (1 - u) * (1 - u));
        al[i] = d.a * Math.min(1, d.age / 0.06) * (1 - u) * (1 - u);
        cc[i * 3] = d.c[0]; cc[i * 3 + 1] = d.c[1]; cc[i * 3 + 2] = d.c[2];
      }
      // axe-1.1: upload only while something is (or just was) alive, not every frame
      if (any || dust.visible) dustGeo.attributes.position.needsUpdate = dustGeo.attributes.aSize.needsUpdate = dustGeo.attributes.aAlpha.needsUpdate = dustGeo.attributes.aColor.needsUpdate = true;
      dust.visible = any;
      any = false;
      for (let i = 0; i < N.debris; i++) {
        const b = P.debris[i]; if (!b.on) continue;
        b.age += dt; if (b.age >= b.life) { b.on = false; deb.setMatrixAt(i, m1.makeScale(0, 0, 0)); continue; }
        any = true;
        b.v.y -= 9.8 * dt; b.p.addScaledVector(b.v, dt);
        if (b.p.y < b.floor + b.size) { b.p.y = b.floor + b.size; if (b.v.y < 0) { b.v.y *= -0.32; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.5); if (Math.abs(b.v.y) < 0.25) b.v.y = 0; } }
        const wl = b.w.length(); if (wl > 1e-3) { q1.setFromAxisAngle(v1.copy(b.w).divideScalar(wl), wl * dt); b.q.premultiply(q1); }
        const f = b.size * Math.min(1, (b.life - b.age) * 3);
        deb.setMatrixAt(i, m1.compose(b.p, b.q, s1.set(f * b.sx, f * b.sy, f)));
      }
      if (any || deb.visible) deb.instanceMatrix.needsUpdate = true; deb.visible = any;
      any = false;
      for (let i = 0; i < N.drops; i++) {
        const r = P.drops[i]; if (!r.on) continue;
        r.age += dt; if (r.age >= r.life || r.p.y < r.floor) { r.on = false; drops.setMatrixAt(i, m1.makeScale(0, 0, 0)); continue; }
        any = true;
        r.v.y -= 9.8 * dt; r.v.multiplyScalar(Math.exp(-dt * 0.6)); r.p.addScaledVector(r.v, dt);
        const sp = r.v.length(); q1.setFromUnitVectors(Z, v1.copy(r.v).divideScalar(sp || 1));
        const f = r.r * Math.min(1, (r.life - r.age) * 6);
        drops.setMatrixAt(i, m1.compose(r.p, q1, s1.set(f, f, f * (1 + sp * 0.35))));
      }
      if (any || drops.visible) drops.instanceMatrix.needsUpdate = true; drops.visible = any;
      any = false;
      for (let i = 0; i < N.sparks; i++) {
        const s = P.sparks[i]; if (!s.on) continue;
        s.age += dt; if (s.age >= s.life) { s.on = false; sparks.setMatrixAt(i, m1.makeScale(0, 0, 0)); sparks.setColorAt(i, col.setRGB(0, 0, 0)); continue; }
        any = true;
        s.v.y -= 9.8 * dt; s.v.multiplyScalar(Math.exp(-dt * 3)); s.p.addScaledVector(s.v, dt);
        const sp = s.v.length(), u = s.age / s.life; q1.setFromUnitVectors(Z, v1.copy(s.v).divideScalar(sp || 1));
        sparks.setMatrixAt(i, m1.compose(s.p, q1, s1.set(0.0045, 0.0045, Math.min(0.09, 0.012 + sp * 0.009))));
        const heat = 1 - u; sparks.setColorAt(i, col.setRGB(1.0 * heat + 0.25 * (1 - heat), 0.55 * heat * heat + 0.04, 0.22 * heat * heat * heat).multiplyScalar(0.9 * heat + 0.1));
      }
      if (any || sparks.visible) { sparks.instanceMatrix.needsUpdate = true; if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true; } sparks.visible = any;
      for (const d of decals) {
        if (!d.on) continue;
        d.age += dt;
        const a = Math.min(1, d.age / 0.08) * (1 - Math.max(0, (d.age - (d.life - 2.5)) / 2.5));
        if (d.age >= d.life) { d.on = false; d.mesh.visible = false; continue; }
        d.mesh.material.uniforms.uA.value = a;
      }
      shakeStep(dt);
    }

    // ---------------------------------------------------------------- camera shake (trauma, applied only around the render)
    const shk = { trauma: 0, t: 0, applied: false, q: new T.Quaternion(), p: new T.Vector3(), e: new T.Euler() };
    function shake(a) { shk.trauma = Math.min(1, shk.trauma + a); }
    function shakeStep(dt) { shk.t += dt; shk.trauma = Math.max(0, shk.trauma - dt * 2.4); }
    const nz = (t, o) => Math.sin(t * 61.0 + o) * 0.55 + Math.sin(t * 37.3 + o * 2.1) * 0.3 + Math.sin(t * 89.7 + o * 3.7) * 0.15;
    function hookShake(s) {
      if (s.__sinAxeShake) return; s.__sinAxeShake = true;
      const before = s.onBeforeRender, after = s.onAfterRender;
      s.onBeforeRender = function (renderer, sc, camera) {
        if (typeof before === 'function') before.apply(this, arguments);
        if (built && camera && camera.isPerspectiveCamera && renderer && renderer.domElement) dustMat.uniforms.uPx.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
        if (shk.trauma > 0.002 && camera && camera.isPerspectiveCamera && !shk.applied) {
          const k = shk.trauma * shk.trauma, t = shk.t;
          shk.e.set(0.011 * k * nz(t, 1), 0.011 * k * nz(t, 4), 0.006 * k * nz(t, 9));
          shk.q.setFromEuler(shk.e); camera.quaternion.multiply(shk.q);
          shk.p.set(0, 0.012 * k * nz(t, 13), 0).applyQuaternion(camera.quaternion); camera.position.add(shk.p);
          camera.updateMatrixWorld(); shk.applied = camera;
        }
      };
      s.onAfterRender = function (renderer, sc, camera) {
        if (shk.applied && shk.applied === camera) { camera.position.sub(shk.p); camera.quaternion.multiply(shk.q.invert()); camera.updateMatrixWorld(); shk.applied = false; }
        if (typeof after === 'function') after.apply(this, arguments);
      };
    }

    // ---------------------------------------------------------------- procedural audio (no assets)
    let ac = null, noiseBuf = null, master = null;
    function audio() {
      if (ac) return ac.state === 'closed' ? null : ac;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
      try { ac = new AC(); master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
        const len = Math.floor(ac.sampleRate * 0.6); noiseBuf = ac.createBuffer(1, len, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; } catch (_) { ac = null; }
      return ac;
    }
    function noise(t, type, freq, q, gain, decay, attack = 0.002) {
      const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      src.buffer = noiseBuf; f.type = type; f.frequency.value = freq; f.Q.value = q;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      src.connect(f).connect(g).connect(master); src.start(t, Math.random() * 0.2); src.stop(t + decay + 0.05);
    }
    function tone(t, type, f0, f1, gain, decay) {
      const o = ac.createOscillator(), g = ac.createGain(); o.type = type;
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + decay);
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(master); o.start(t); o.stop(t + decay + 0.05);
    }
    function sound(kind, s = 1) {
      const A = audio(); if (!A) return; if (A.state === 'suspended') { try { A.resume(); } catch (_) {} }
      const t = A.currentTime + 0.005; metrics.sounds++;
      const v = Math.min(1.3, s);
      if (kind === 'stone') { noise(t, 'bandpass', 1700, 0.9, 0.55 * v, 0.14); noise(t, 'highpass', 3800, 0.7, 0.25 * v, 0.035); tone(t, 'sine', 95, 48, 0.55 * v, 0.2); }
      else if (kind === 'dirt') { noise(t, 'lowpass', 650, 0.8, 0.6 * v, 0.22); tone(t, 'sine', 78, 40, 0.5 * v, 0.2); }
      else if (kind === 'flesh' || kind === 'armor') { noise(t, 'lowpass', 520, 1.2, 0.65 * v, 0.13); tone(t, 'sine', 120, 55, 0.5 * v, 0.16); if (kind === 'armor') noise(t, 'bandpass', 2400, 6, 0.12 * v, 0.18); }
      else if (kind === 'metal') { noise(t, 'bandpass', 2600, 7, 0.3 * v, 0.3); tone(t, 'triangle', 1180, 1100, 0.07 * v, 0.35); }
      else if (kind === 'catch') { noise(t, 'lowpass', 1300, 0.9, 0.45 * v, 0.08); tone(t, 'sine', 150, 70, 0.5 * v, 0.14); noise(t + 0.01, 'bandpass', 2300, 5, 0.06 * v, 0.2); }
      else if (kind === 'whoosh') { const src = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain(); src.buffer = noiseBuf; f.type = 'bandpass'; f.Q.value = 1.6;
        f.frequency.setValueAtTime(380, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.18); f.frequency.exponentialRampToValueAtTime(300, t + 0.5);
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.22 * v, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
        src.connect(f).connect(g).connect(master); src.start(t); src.stop(t + 0.55); }
    }
    function stats() { return Object.assign({ trauma: +shk.trauma.toFixed(3), live: { dust: P.dust.filter(d => d.on).length, debris: P.debris.filter(d => d.on).length, drops: P.drops.filter(d => d.on).length, sparks: P.sparks.filter(d => d.on).length, decals: decals.filter(d => d.on).length } }, metrics); }
    return { attach, warm, impact, update, impulse: shake, sound, stats };
  }
  window.SinAxeFX = { create };
})();
