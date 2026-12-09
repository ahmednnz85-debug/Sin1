/* Abzu aquatic life: authored habitat locomotion and rendering, in stage-local
 * metres. No gameplay colliders, stage coordinates, water or boat mutations.
 * Source pack: fish point +Z; rock bases rest on Y=0. */
(function (root) {
  'use strict';
  const FILES = Object.freeze(['assets/abzu/aquatic/fish.glb', 'assets/abzu/aquatic/rocks.glb']);
  const FISH = Object.freeze([
    { length: .65, tail: .397, head: .253, speed: 1.14, radius: .20, halfY: .16, turn: 2.55, beat: 5.3 },
    { length: 1.15, tail: .736, head: .414, speed: .96, radius: .41, halfY: .39, turn: 1.83, beat: 4.1 },
    { length: 1.85, tail: 1.295, head: .555, speed: .78, radius: .57, halfY: .54, turn: 1.3, beat: 3.1 }
  ].map(Object.freeze));
  const EPS = 1e-5, TAU = Math.PI * 2, STEP = 1 / 24, MAX_FISH = 320;
  const clamp = (s, a, b) => Math.min(b, Math.max(a, s));
  const angleDelta = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const ease = (a, b, n) => {
    const t = clamp((n - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  function random(seed) {
    let n = seed | 0;
    return () => {
      n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
      n = Math.imul(n ^ (n >>> 12), 0x297a2d39);
      n ^= n >>> 15;
      if (n === 0) n = 131893;
      return (n >>> 0) / 4294967296;
    };
  }
  const distance2 = (x, z, a, b) => (x - a) ** 2 + (z - b) ** 2;
  function habitat(spec, i) {
    const x = spec.x, z = spec.z, rx = Math.max(1, spec.rx || 8), rz = Math.max(1, spec.rz || 8);
    const a = spec.angle || 0;
    return { x, z, rx, rz, c: Math.cos(a), s: Math.sin(a), species: clamp(spec.species | 0, 0, 2),
      count: clamp(spec.count ?? 1, 0, 24) | 0, scale: clamp(spec.scale ?? 1, .40, 2), depth: Math.max(.24, spec.depth ?? .85),
      seed: spec.seed ?? (i + 1) * 10141, fish: [] };
  }
  function point(h, x, z) {
    return [h.x + x * h.c + z * h.s, h.z - x * h.s + z * h.c];
  }
  function radius(h, x, z) {
    const u = x - h.x, v = z - h.z;
    return Math.hypot((u * h.c - v * h.s) / h.rx, (u * h.s + v * h.c) / h.rz);
  }
  function createSimulation(options) {
    const surface = options.surfaceY ?? 0, bottom = options.bottom ?? (() => -5), rockList = options.rocks ?? [];
    const blocked = options.blocked ?? (() => false);
    const habitats = (options.habitats || []).filter(h => Number.isFinite(h.x + h.z)).map(habitat), fish = [];
    const shallow = (f, x, z) => {
      const bed = bottom(x, z);
      if (!Number.isFinite(bed)) return Infinity;
      return bed + f.spec.halfY * f.scale + .1;
    };
    const limit = f => surface - f.spec.halfY * f.scale - .10;
    function open(f, x, y, z, precise = false) {
      const r = f.spec.radius * f.scale;
      if (y > limit(f) || y < shallow(f, x, z) || radius(f.home, x, z) > 1.045 || blocked(x, y, z, r)) return false;
      if (precise) {
        // Probe near the snout over a slope or shore, not merely the pivot.
        const ax = Math.sin(f.yaw) * f.scale, az = Math.cos(f.yaw) * f.scale;
        for (const d of [f.spec.head, -f.spec.tail]) {
          const xx = x + ax * d, zz = z + az * d;
          if (y < shallow(f, xx, zz) || blocked(xx, y, zz, r * .42)) return false;
        }
      }
      for (const ob of rockList) {
        if (y >= ob.top + f.spec.halfY * f.scale || y <= ob.y - f.spec.halfY * f.scale) continue;
        if (distance2(x, z, ob.x, ob.z) < (r + ob.radius) ** 2) return false;
      }
      return true;
    }
    for (const home of habitats) {
      const rnd = random(home.seed), spec = FISH[home.species];
      const schoolHeading = rnd() * TAU, schoolOffset = rnd() * TAU;
      for (let i = 0; i < home.count && fish.length < MAX_FISH; i++) {
        const f = { species: home.species, home, spec, scale: home.scale * (.88 + rnd() * .23),
          yaw: schoolHeading + (rnd() - .5) * (home.species ? TAU : .8), pitch: 0, roll: 0,
          phase: rnd() * TAU, swimPhase: rnd() * TAU, hz: .83 + rnd() * .34, bias: rnd() * TAU, seedTime: schoolOffset,
          speed: spec.speed * (.80 + rnd() * .4), v: spec.speed * .74, x: home.x, y: surface - .7,
          z: home.z, dir: rnd() < .5 ? -1 : 1, panic: 0, active: true, px: 0, py: 0, pz: 0, activeTier: 0 };
        let settled = false;
        for (let j = 0; j < 75; j++) {
          const a = rnd() * TAU, rn = Math.sqrt(rnd()) * (home.species ? .78 : .42);
          const [x, z] = point(home, home.rx * Math.cos(a) * rn, home.rz * Math.sin(a) * rn);
          const low = shallow(f, x, z), high = limit(f);
          if (high - low < .12) continue;
          const y = clamp(surface - home.depth + (rnd() - .5) * .50, low, high);
          if (!open(f, x, y, z, true) ||
              fish.some(o => Math.hypot(o.x - x, (o.y - y) * 1.9, o.z - z) < (spec.radius * f.scale + o.spec.radius * o.scale) * .78)) continue;
          f.x = f.px = x; f.y = f.py = y; f.z = f.pz = z; settled = true; break;
        }
        if (settled) { fish.push(f); home.fish.push(f); }
      }
    }
    let time = 0;
    function tick(dt, view, boat) {
      dt = clamp(dt, 0, .09); time += dt;
      let active = 0;
      const near = options.mobile ? 27 : 46, far = options.mobile ? 64 : 94;
      for (const f of fish) {
        const d = view ? Math.hypot(f.x - view.x, f.z - view.z) : 0;
        f.activeTier = d < near ? 0 : d < far ? 1 : 2;
        f.px = f.x; f.py = f.y; f.pz = f.z;
        f.prevYaw = f.yaw; f.prevPitch = f.pitch; f.prevRoll = f.roll;
      }
      for (const f of fish) {
        const { home: h, spec, species, px: x, py: y, pz: z } = f;
        f.active = f.activeTier < 2;
        if (!f.active) continue;
        active++;
        // Distant groups keep moving, but avoid the near group neighborhood pass.
        const wander = .62 * Math.sin(time * .43 + f.bias) + .39 * Math.sin(time * .16 + f.phase);
        const cruise = f.yaw + wander * .38;
        let dx = Math.sin(cruise), dz = Math.cos(cruise), lift = 0;
        const rr = radius(h, x, z), homeDist = Math.hypot(h.x - x, h.z - z);
        if (homeDist > EPS) {
          const pull = 3.8 * ease(.48, 1, rr);
          dx += (h.x - x) * pull / homeDist; dz += (h.z - z) * pull / homeDist;
        }
        if (f.activeTier === 0) {
          let rx = 0, rz = 0, ax = 0, az = 0, cx = 0, cz = 0, cy = 0, n = 0;
          for (const o of fish) {
            if (o === f || o.activeTier === 2) continue;
            const xx = o.px - x, zz = o.pz - z, yy = o.py - y, d = Math.hypot(xx, zz, yy * 1.7);
            if (d < EPS || d > 6.2) continue;
            const rSafe = f.scale * spec.radius + o.scale * o.spec.radius + .34;
            if (d < rSafe * 1.9) {
              const w = 2.9 * (1 - d / (rSafe * 1.9)) ** 2 / d;
              rx -= xx * w; rz -= zz * w; lift -= yy * w * .37;
            }
            if (!species && h === o.home) {
              ax += Math.sin(o.prevYaw); az += Math.cos(o.prevYaw);
              cx += xx; cz += zz; cy += yy; n++;
            }
          }
          dx += rx; dz += rz;
          if (n) {
            dx += (ax * .83 + cx * .24) / n; dz += (az * .83 + cz * .24) / n;
            lift += cy * .42 / n;
          }
        }
        if (boat && Number.isFinite(boat.x + boat.z)) {
          const motion = Math.min(5, Math.abs(boat.speed || 0) * .32);
          const ax = Math.sin(boat.yaw || 0), az = Math.cos(boat.yaw || 0);
          const b = clamp((x - boat.x) * ax + (z - boat.z) * az, -2.35, 2.35 + motion * .47);
          const ox = x - boat.x - ax * b, oz = z - boat.z - az * b;
          const d = Math.hypot(ox, oz), response = 1 - ease(1.5, 4.5 + motion, d);
          const ur = f.dir * 1.3;
          dx += response * 3.5 * (d > EPS ? ox / d : Math.sin(f.yaw + ur));
          dz += response * 3.5 * (d > EPS ? oz / d : Math.cos(f.yaw + ur));
          lift -= response * .47;
          f.panic += (response - f.panic) * (1 - Math.exp(-dt * (response > f.panic ? 5 : .65)));
        } else f.panic *= Math.exp(-dt * .65);

        const depthWave = .14 * Math.sin(time * (.39 + species * .07) + f.phase);
        const aimY = clamp(surface - h.depth + depthWave, shallow(f, x, z), limit(f));
        const vy = clamp((aimY - y) * .86 + lift, -.65, .62);
        let aim = Math.atan2(dx, dz);
        const turn = spec.turn * (1 + .42 * f.panic);
        f.v += (f.speed * (1 + .67 * f.panic) - f.v) * (1 - Math.exp(-2.0 * dt));
        const lead = f.v * .78 + spec.radius * 1.15;
        const ahead = a => {
          const xx = x + Math.sin(a) * lead, zz = z + Math.cos(a) * lead, yy = clamp(y + vy * .50, shallow(f, xx, zz), limit(f));
          return yy >= shallow(f, xx, zz) && open(f, xx, yy, zz);
        };
        if (!ahead(aim)) {
          const base = aim;
          for (const a of [.54, 1.02, 1.55, 2.22, 2.89]) {
            const l = base + a * f.dir, r = base - a * f.dir;
            if (ahead(l)) { aim = l; break; }
            if (ahead(r)) { aim = r; break; }
            aim = base + f.dir * 2.65;
          }
        }
        const turnStep = clamp(angleDelta(aim, f.yaw), -turn * dt, turn * dt);
        f.yaw = angleDelta(f.yaw + turnStep, 0);
        const ux = Math.sin(f.yaw), uz = Math.cos(f.yaw), ds = f.v * dt;
        const nx = x + ux * ds, nz = z + uz * ds;
        const nextY = clamp(y + vy * dt, shallow(f, nx, nz), limit(f));
        const entersFish = fish.some(o => {
          if (o === f || Math.abs(o.x - nx) > 1.8 || Math.abs(o.z - nz) > 1.8) return false;
          const min = (spec.radius * f.scale + o.spec.radius * o.scale) * .87;
          const after = distance2(nx,nz,o.x,o.z) + ((nextY-o.y)*1.8)**2;
          if (after >= min * min) return false;
          return after <= distance2(x,z,o.x,o.z) + ((y-o.y)*1.8)**2 + .00001;
        });
        if (!entersFish && nextY >= shallow(f, nx, nz) && open(f, nx, nextY, nz, true)) {
          f.x = nx; f.z = nz; f.y = nextY;
        } else {
          // Turn in place with reduced propulsion; never cross a solid or surface.
          f.v = Math.max(.08, f.v * Math.exp(-dt * 7));
          const safeY = clamp(y + vy * dt, shallow(f, x, z), limit(f));
          if (open(f, x, safeY, z)) f.y = safeY;
        }
        const ax = Math.sin(f.yaw) * f.scale, az = Math.cos(f.yaw) * f.scale;
        const bed = Math.max(bottom(f.x, f.z), bottom(f.x + ax * spec.head, f.z + az * spec.head),
          bottom(f.x - ax * spec.tail, f.z - az * spec.tail));
        // The tail/fin tips, not just the centre of the fish, must fit below
        // the surface and above the bed while banking in the shallow pools.
        const vertical = Math.max(0, Math.min(surface - f.y, f.y - bed) - spec.halfY * f.scale - .033);
        const pMax = Math.min(.39, vertical * .71 / (spec.tail * f.scale));
        const rollMax = Math.min(.28, vertical * .29 / (spec.radius * f.scale));
        const p = clamp(vy / Math.max(.7, f.speed), -pMax, pMax);
        f.pitch = clamp(f.pitch + (p - f.pitch) * (1 - Math.exp(-4.5 * dt)), -pMax, pMax);
        const rollGoal = clamp(-turnStep / Math.max(dt, EPS) * .16, -rollMax, rollMax);
        f.roll = clamp(f.roll + (rollGoal - f.roll) * (1 - Math.exp(-5 * dt)), -rollMax, rollMax);
      }
      return active;
    }
    return { fish, habitats, tick, open, surface };
  }

  // Distortion preserves the head, builds amplitude toward the tail, moves fins
  // a little against the stroke, and updates the corresponding normal/tangent.
  const ANIM = `
attribute vec3 aSwim;
uniform float uAquaClock;
uniform float uAquaLength;
vec2 abzuSwim(float zz) {
  float z = zz / max(uAquaLength, .01);
  float w = clamp((.25-z)/.79, 0., 1.);
  float phase = aSwim.x + z*7.4;
  float envelope = w*w*(3.-2.*w);
  float dEnvelope = (w>0.&&w<1.) ? -6.*w*(1.-w)/.79 : 0.;
  float a = aSwim.z;
  return vec2(a*sin(phase)*envelope*uAquaLength,
      a*(7.4*cos(phase)*envelope + sin(phase)*dEnvelope));
}
`;
  const CAUSTIC = `
varying vec3 vAquaWorld;
uniform float uAquaClock;
uniform float uAquaPlane;
float abzuCaustic(vec3 p) {
  vec2 g = p.xz * 1.3 + vec2(p.y * .33, -p.y * .22);
  vec2 r = mat2(.78,-.625,.625,.78)*g;
  float a = sin(r.x*3.9+sin(r.y*4.1+uAquaClock*.65)*1.75+uAquaClock*.89);
  float b = sin(r.y*4.8-sin(r.x*2.4-uAquaClock*.72)*1.8-uAquaClock*.70);
  float s = 1. - smoothstep(.035,.31,abs(a+b*.78));
  return s*s;
}
`;
  function shade(mat, clock, plane, fishLength) {
    const source = mat.onBeforeCompile;
    mat.onBeforeCompile = function (shader, renderer) {
      source?.call(this, shader, renderer);
      shader.uniforms.uAquaClock = clock;
      shader.uniforms.uAquaPlane = plane;
      if (fishLength) shader.uniforms.uAquaLength = { value: fishLength };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
varying vec3 vAquaWorld;
${fishLength ? ANIM : ''}`);
      if (fishLength) {
        shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec2 aquaBend = abzuSwim(position.z);
objectNormal.z -= aquaBend.y*objectNormal.x;
#ifdef USE_TANGENT
objectTangent.x += aquaBend.y*objectTangent.z;
#endif`).replace('#include <begin_vertex>', `#include <begin_vertex>
transformed.x += aquaBend.x;
float aquaFin = smoothstep(.035,.16,abs(position.x)/uAquaLength)*(1.-smoothstep(.22,.40,abs(position.z)/uAquaLength));
transformed.y += aquaFin * .010 * uAquaLength * sin(aSwim.x+.4);`);
      }
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vec4 aqW = vec4(transformed,1.);
#ifdef USE_INSTANCING
aqW = instanceMatrix * aqW;
#endif
vAquaWorld = (modelMatrix * aqW).xyz;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>${CAUSTIC}`)
        .replace('#include <opaque_fragment>', `
float aqDepth = max(0.,uAquaPlane-vAquaWorld.y);
float aqCaustic=abzuCaustic(vAquaWorld)*exp(-aqDepth*.19);
vec3 aqHue = ${fishLength ? 'vec3(.77,.96,1.)' : 'vec3(.62,.94,1.)'};
vec3 aqPigment = diffuseColor.rgb;
float aqChroma = max(max(aqPigment.r,aqPigment.g),aqPigment.b)-min(min(aqPigment.r,aqPigment.g),aqPigment.b);
float aqColourAccent = smoothstep(.045,.27,aqChroma) * exp(-aqDepth*.13);
outgoingLight += (aqPigment*aqHue + vec3(.016,.026,.024)) * (aqCaustic*${fishLength ? '.23' : '.32'} + ${fishLength ? '.22' : '.082'});
// Preserve warm/cool pigments above the water without a silhouette glow or extra lights.
outgoingLight += aqPigment * aqColourAccent * ${fishLength ? '.16' : '.125'};
outgoingLight *= mix(vec3(1.),vec3(.71,.91,.94),1.-exp(-aqDepth*.085));
#include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'abzu-aqua-material-v3' + (fishLength ? '-fish' : '-rock');
    return mat;
  }

  function getPrimitives(T, scene, name) {
    const base = scene.getObjectByName(name);
    if (!base) return [];
    const modelToCanonical = base.matrixWorld.clone().invert();
    const parts = [];
    base.traverse(mesh => {
      if (!mesh.isMesh || !mesh.geometry || !mesh.material || Array.isArray(mesh.material)) return;
      const relative = new T.Matrix4().multiplyMatrices(modelToCanonical, mesh.matrixWorld);
      parts.push({ mesh, relative });
    });
    return parts;
  }
  function textureSet(mat, set) {
    for (const v of Object.values(mat || {})) if (v?.isTexture) set.add(v);
  }

  async function mount(T, options) {
    const { parent, asset = p => p } = options;
    const group = new T.Group(); group.name = 'ABZU_AquaticLife';
    const clock = { value: 0 }, plane = { value: 0 };
    const geo = new Set(), mats = new Set(), tex = new Set(), bins = [], rockBatches = [];
    let disposed = false, accum = 0, active = 0;
    function dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const b of bins) b.mesh.dispose();
      for (const b of rockBatches) b.mesh.dispose();
      for (const g of geo) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of tex) t.dispose();
    }
    try {
      const loader = new T.GLTFLoader();
      if (options.decoder) loader.setMeshoptDecoder(await options.decoder());
      if (options.ktx2) loader.setKTX2Loader(await options.ktx2());
      const results = await Promise.allSettled(FILES.map(file => loader.loadAsync(asset(file))));
      for (const r of results) if (r.status === 'fulfilled') r.value.scene.traverse(mesh => {
        if (!mesh.isMesh) return;
        geo.add(mesh.geometry);
        const mm = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mm) { mats.add(m); textureSet(m, tex); }
      });
      const failure = results.find(r => r.status === 'rejected');
      if (failure) throw failure.reason;
      const [fishScene, rockScene] = results.map(r => r.value.scene);
      fishScene.updateMatrixWorld(true); rockScene.updateMatrixWorld(true);
      const materialBy = new Map();
      function material(source, length = 0) {
        if (!materialBy.has(source)) materialBy.set(source, new Map());
        const m = materialBy.get(source);
        if (!m.has(length)) {
          const next = source.clone();
          if (next.transparent) { next.transparent = false; next.alphaTest = Math.max(next.alphaTest || 0, .35); }
          next.depthWrite = true;
          mats.add(next); textureSet(next, tex);
          // Sun caustics remain controlled by material color instead of painting
          // white or spawning point lights; preserve all original texture maps.
          m.set(length, shade(next, clock, plane, length));
        }
        return m.get(length);
      }
      const matrix = new T.Matrix4(), gRock = new Map(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
      const rot = new T.Euler(0, 0, 0, 'YXZ'), worldPlane = new T.Vector3();
      function rockTemplate(kind, lod) {
        const name = 'ABZU_Rock' + kind + (lod ? '_LOD1' : ''), key = kind + ':' + lod;
        if (gRock.has(key)) return gRock.get(key);
        let parts = getPrimitives(T, rockScene, name);
        if (lod && !parts.length) parts = getPrimitives(T, rockScene, 'ABZU_Rock' + kind);
        const a = parts.map(({ mesh, relative }) => {
          const g = mesh.geometry.clone();
          geo.add(g); g.applyMatrix4(relative); g.computeBoundingBox();
          return { g, mat: material(mesh.material) };
        });
        const bounds = new T.Box3();
        for (const part of a) bounds.union(part.g.boundingBox);
        const out = { a, bounds };
        gRock.set(key, out); return out;
      }
      const rocks = [], clusters = new Map();
      for (const r of options.rocks || []) {
        const k = r.kind | 0, tm = rockTemplate(k, 0);
        if (!tm.a.length) continue;
        const { x, z } = r, yaw = r.yaw ?? 0, unscaledHeight = tm.bounds.max.y - tm.bounds.min.y;
        const bed = options.bottom(x, z), gap = (options.surfaceY ?? 0) - bed;
        const heightCap = Math.min(r.maxHeight ?? Infinity, gap - .14);
        if (!Number.isFinite(bed) || !(heightCap > .06 && unscaledHeight > .001)) continue;
        const scale = Math.min(r.scale ?? 1, heightCap / unscaledHeight), height = unscaledHeight * scale;
        const r0 = Math.max(tm.bounds.max.x - tm.bounds.min.x, tm.bounds.max.z - tm.bounds.min.z) * scale * .5;
        if (options.blocked?.(x, bed + height * .68, z, r0 * .65)) continue;
        const foot = r0 * .58;
        const support = [[foot,0],[-foot,0],[0,foot],[0,-foot]].map(([dx,dz])=>options.bottom(x+dx,z+dz));
        if(support.some(v=>!Number.isFinite(v) || Math.abs(v-bed)>Math.max(.37,height*.34))) continue;
        const y = bed - Math.max(.025, height * .045) - Math.min(height * .14, (Math.max(...support)-Math.min(...support))*.23) - tm.bounds.min.y * scale;
        const top = y + tm.bounds.max.y * scale;
        rocks.push({ x, z, y: bed, top, radius: r0 * .76, scale, kind:k });
        const key = [Math.floor(x / 42), Math.floor(z / 42), k].join(':');
        if (!clusters.has(key)) clusters.set(key, { x: 0, z: 0, kind: k, placements: [] });
        const c = clusters.get(key);
        c.x += x; c.z += z; c.placements.push({ x, z, y, scale, yaw });
      }
      for (const c of clusters.values()) {
        const count = c.placements.length;
        c.x /= count; c.z /= count;
        for (const lod of [0, 1]) for (const { g, mat } of rockTemplate(c.kind, lod).a) {
          const mesh = new T.InstancedMesh(g, mat, count);
          mesh.name = 'ABZU_AquaticCrystals'; mesh.userData.abzuAquatic = true;
          for (let j = 0; j < count; j++) {
            const a = c.placements[j];
            p.set(a.x, a.y, a.z); q.setFromEuler(rot.set(0, a.yaw, 0)); s.setScalar(a.scale);
            mesh.setMatrixAt(j, matrix.compose(p,q,s));
          }
          mesh.computeBoundingSphere();
          mesh.receiveShadow = !options.mobile && lod === 0;
          mesh.visible = false;
          group.add(mesh); rockBatches.push({ mesh, c, lod, count });
        }
      }

      const sim = createSimulation({ ...options, rocks });
      for (let kind = 0; kind < 3; kind++) {
        const count = sim.fish.filter(f => f.species === kind).length;
        if (!count) continue;
        for (const lod of [0, 1]) {
          const name = 'ABZU_Fish' + kind + (lod ? '_LOD1' : '');
          let parts = getPrimitives(T, fishScene, name);
          if (lod && !parts.length) parts = getPrimitives(T, fishScene, 'ABZU_Fish' + kind);
          if (!parts.length) throw Error('[Abzu aquatic] pack missing ' + name);
          for (const { mesh, relative } of parts) {
            const g = mesh.geometry.clone(); geo.add(g); g.applyMatrix4(relative);
            const swim = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
            g.setAttribute('aSwim', swim);
            const batch = new T.InstancedMesh(g, material(mesh.material, FISH[kind].length), count);
            batch.name = 'ABZU_AquaticFish' + kind; batch.userData.abzuAquatic = true;
            batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
            // CPU view-window culling replaces a world-spanning moving sphere.
            batch.count = 0; batch.frustumCulled = false; batch.receiveShadow = false;
            group.add(batch); bins.push({ mesh: batch, kind, lod, swim });
          }
        }
      }
      parent.add(group);
      group.updateWorldMatrix(true, false);
      plane.value = worldPlane.set(0, options.surfaceY ?? 0, 0).applyMatrix4(group.matrixWorld).y;
      let visible = 0, visibleRocks = 0;
      function update(dt, observer, boat) {
        if (disposed) return;
        dt = clamp(Number.isFinite(dt) ? dt : 0, 0, .1);
        clock.value += dt; accum += dt;
        while (accum >= STEP) { active = sim.tick(STEP, observer, boat); accum -= STEP; }
        const t = accum / STEP, entries = [[[], []], [[], []], [[], []]];
        const nearVis = options.mobile ? 23 : 39, farVis = options.mobile ? 55 : 88;
        visible = 0;
        for (const f of sim.fish) {
          f.swimPhase = (f.swimPhase + dt*f.spec.beat*f.hz*(1+.23*f.panic)) % TAU;
          const d = observer ? distance2(f.x, f.z, observer.x, observer.z) : 0;
          if (d >= farVis * farVis) continue;
          entries[f.species][Number(d > nearVis * nearVis)].push(f); visible++;
        }
        for (const b of bins) {
          const list = entries[b.kind][b.lod];
          b.mesh.count = list.length;
          let i = 0;
          for (const f of list) {
            p.set(f.px+(f.x-f.px)*t, f.py+(f.y-f.py)*t, f.pz+(f.z-f.pz)*t);
            // +Z is the head. A negative Euler pitch lifts the nose.
            const yaw = f.prevYaw == null ? f.yaw : f.prevYaw + angleDelta(f.yaw,f.prevYaw)*t;
            q.setFromEuler(rot.set(-(f.prevPitch ?? 0) + ((f.prevPitch ?? 0)-f.pitch)*t, yaw, (f.prevRoll ?? 0)+(f.roll-(f.prevRoll ?? 0))*t));
            s.setScalar(f.scale);
            b.mesh.setMatrixAt(i, matrix.compose(p,q,s));
            b.swim.setXYZ(i++, f.swimPhase, 0, .061 + f.panic*.031);
          }
          b.swim.needsUpdate = true; b.mesh.instanceMatrix.needsUpdate = true;
        }
        visibleRocks = 0;
        const seen = new Set();
        const nearRock = options.mobile ? 27 : 48, farRock = options.mobile ? 69 : 113;
        for (const b of rockBatches) {
          const d = observer ? distance2(b.c.x, b.c.z, observer.x, observer.z) : 0;
          b.mesh.visible = d < farRock * farRock && Number(d > nearRock * nearRock) === b.lod;
          if (b.mesh.visible && !seen.has(b.c)) { visibleRocks += b.count; seen.add(b.c); }
        }
      }
      update(0, options.observer, null);
      return { group, update, dispose,
        snapshot: () => ({ fish: sim.fish.length, species: [0,1,2].map(kind => sim.fish.filter(f => f.species === kind).length),
          rocks: rocks.length, fishVisible: visible, fishActive: active, rocksVisible: visibleRocks,
          fleeing: sim.fish.filter(f=>f.panic>.2).length, instances: bins.length+rockBatches.length,
          fishPositions: sim.fish.map(f=>({ x:f.x,y:f.y,z:f.z,yaw:f.yaw,species:f.species,panic:f.panic })),
          rockPositions: rocks.map(r=>({...r})) }) };
    } catch (e) {
      dispose();
      throw e;
    }
  }
  const api = { mount, createSimulation, FILES, FISH };
  root.SinAbzuAquatic = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
