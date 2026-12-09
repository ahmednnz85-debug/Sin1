/* Irkalla — the Hubur's water: one custom river surface for every water body of the kingdom (U3 first).
   ---------------------------------------------------------------------------------------------
   Surface
     • one camera-centred polar grid (≈0.25 m rings at the eye, growing ~6 % per ring to the horizon), moved
       in 1 m steps: dense where the eye can see a wave, a few triangles far away; one draw call;
     • Gerstner swell (three long, low waves, ≈5 cm in all) displaced in the vertex shader within ~140 m
       of the eye; heightAt() evaluates the same waves on the CPU with the same clock, so the boat floats
       exactly on the drawn surface (the buoyancy height IS the visual height);
     • two packed, seamless data maps (assets/irkalla/u3, tools/irkalla-u3/build-water-textures.py):
         water-swell.png  RG broad slow swell normal   B foam mask
         water-ripple.png RG fine ripple slopes        B variation noise
       read as linear data (NoColorSpace), flow-mapped (two phases) along the river, a second rotated scale
       of each against tiling, the noise opening glassy lanes and rippled patches ("cat's paws");
     • a field texture over the kingdom grid (4 m, RGBA16F): river-bed height of the shown ground and the
       flow (m/s) of the nearest channel: depth (absorption, colour ramp, shoreline fade, contact foam) and
       the flow direction of the normal maps come from it.
   Light
     • Fresnel (Schlick, capped: never a full mirror), sky reflection from the kingdom's prefiltered
       environment, ONE shared planar reflection (reduced resolution, rate and size adapted to the device
       and the measured frame time, its own render layer: only ground, rock, ruins, docks, the boat and Sîn;
       no dust, veils or particles), golden sun glints, depth absorption along the view path.
   Interaction (local, analytic, no simulation): the boat's Kelvin wake and turbulent stern trail from a
     short history of its positions, the bow wave and hull contact foam, paddle rings at each blade entry and
     exit, splash froth. The opaque hull provides its own water occlusion.
   Classic script; reads window.THREE only inside create(). */
(function (root) {
  'use strict';
  const BASE = 'assets/irkalla/u3/';
  // the approved palette (sRGB); every value is a uniform and can be tuned live (stage.water.colours)
  const COLOURS = Object.freeze({ shallow: '#77847E', mid: '#465D63', deep: '#293C43', gold: '#BD8C50', shore: '#665344' });
  // Gerstner swell: heading (radians in the Irkalla local frame, 0 = +X), wavelength m, amplitude m
  const WAVES = [[0.42, 21, 0.024], [-0.55, 13.5, 0.015], [1.24, 8.3, 0.0085]].map(([a, L, A]) => {
    const k = 2 * Math.PI / L;
    return { dx: Math.cos(a), dz: Math.sin(a), k, A, w: Math.sqrt(9.81 * k) * 0.82 };
  });
  const STEEP = 0.5;                      // horizontal share of each wave (crests a little sharper than troughs)
  const FADE = [60, 140];                  // the displacement fades out between these grid radii (m)
  const WAKE_N = 16, RING_N = 8, LAYER = 29;
  // reflection ladder: render scale of the drawing buffer, frames between updates (0: environment only)
  const LADDER = [{ scale: 0.5, every: 1 }, { scale: 0.42, every: 2 }, { scale: 0.34, every: 2 }, { scale: 0.28, every: 3 }, { scale: 0, every: 0 }];

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ------------------------------------------------------------------ shaders
  const COMMON = /* glsl */`
    uniform float uTime;
    uniform vec4 uWaves[3];               // dir x, dir z, k, amplitude
    uniform vec3 uWaveW;                  // angular frequency per wave
    varying vec3 vLocal;
    varying vec3 vWorld;
    varying float vFade;
  `;
  const VERT = /* glsl */`
    ${COMMON}
    uniform vec3 uCentre;
    #include <common>
    #include <fog_pars_vertex>
    void main() {
      float fade = 1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, length(position.xz));
      vec3 p = vec3(position.x + uCentre.x, 0.0, position.z + uCentre.z);
      vec3 d = vec3(0.0);
      for (int i = 0; i < 3; i++) {
        vec4 w = uWaves[i];
        float th = w.z * dot(w.xy, p.xz) - uWaveW[i] * uTime;
        d.xz += w.xy * (${STEEP.toFixed(2)} * w.w * cos(th));
        d.y += w.w * sin(th);
      }
      p += d * fade;
      vLocal = p; vFade = fade;
      vec4 wp = modelMatrix * vec4(p, 1.0);
      vWorld = wp.xyz;
      vec4 mvPosition = viewMatrix * wp;
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }
  `;
  const FRAG = /* glsl */`
    ${COMMON}
    uniform sampler2D uSwell;             // RG swell normal xy, B foam
    uniform sampler2D uRipple;            // RG ripple slope xy, B noise
    uniform sampler2D uField;             // R bed height, GB flow (m/s), A rock contact
    uniform vec4 uFieldRect;              // minX, cell, nx, nz
    uniform float uFieldZ0;               // local z of the field's first row (0 for Irkalla)
    uniform mat3 uRootRot;                // Irkalla local → world rotation
    uniform samplerCube uEnv;
    uniform mat3 uEnvRot;
    uniform float uEnvLod, uEnvOn, uEnvIntensity;
    uniform sampler2D uRefl;
    uniform mat4 uReflMatrix;             // world → reflection texture (at the time it was rendered)
    uniform float uReflOn;
    uniform vec3 uSunDir, uSunColor, uAmbient, uSkyColor;
    uniform vec3 uShallow, uMid, uDeep, uGold, uFoamColor;
    uniform float uBodyLight, uReflStrength, uDetail, uGlint;
    uniform vec4 uBoat;                   // x, z, heading, speed (local)
    uniform vec2 uBoatSize;               // half length, half beam
    uniform vec4 uWake[${WAKE_N}];        // trail: x, z, time, speed (newest first)
    uniform float uWakeN;
    uniform vec4 uRing[${RING_N}];        // x, z, time, strength
    #include <common>
    #include <fog_pars_fragment>
    #ifdef WATER_ABZU_REFRACTION
      uniform sampler2D uAbzuOpaque;
      uniform vec2 uAbzuPixel;
      uniform float uAbzuOpaqueOn;
    #endif

    // two-phase flow mapping: each phase slides its tile along the flow for half a cycle and fades out
    // before it jumps back; the blend keeps its contrast
    vec2 flowRead(sampler2D tex, vec2 uv, vec2 drift, float phase) {
      float p0 = fract(phase), p1 = fract(phase + 0.5), w0 = 1.0 - abs(2.0 * p0 - 1.0), w1 = 1.0 - w0;
      vec2 a = texture2D(tex, uv - drift * (p0 - 0.5)).rg * 2.0 - 1.0;
      vec2 b = texture2D(tex, uv - drift * (p1 - 0.5) + vec2(0.37, 0.61)).rg * 2.0 - 1.0;
      return (a * w0 + b * w1) * inversesqrt(w0 * w0 + w1 * w1);
    }
    float flowFoam(vec2 uv, vec2 drift, float phase) {
      float p0 = fract(phase), p1 = fract(phase + 0.5), w0 = 1.0 - abs(2.0 * p0 - 1.0);
      return mix(texture2D(uSwell, uv - drift * (p1 - 0.5) + vec2(0.21, 0.53)).b, texture2D(uSwell, uv - drift * (p0 - 0.5)).b, w0);
    }

    void main() {
      vec2 p = vLocal.xz;
      float dist = length(vWorld - cameraPosition);
      float far = smoothstep(140.0, 950.0, dist);

      // ---- field: bed, depth, flow
      vec2 fuv = vec2(((p.x - uFieldRect.x) / uFieldRect.y + 0.5) / uFieldRect.z, ((uFieldZ0 - p.y) / uFieldRect.y + 0.5) / uFieldRect.w);
      float inField = step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
      vec4 field = texture2D(uField, clamp(fuv, vec2(0.0), vec2(1.0)));
      float bed = mix(-14.0, field.r, inField);
      vec2 flow = field.gb * inField;
      float rockC = field.a * inField;
      float depth = vLocal.y - bed;

      // ---- surface slope (local frame): Gerstner swell, swell map, ripples
      vec2 slope = vec2(0.0);
      for (int i = 0; i < 3; i++) {
        vec4 w = uWaves[i];
        slope += w.xy * (w.z * w.w * cos(w.z * dot(w.xy, p) - uWaveW[i] * uTime));
      }
      slope *= vFade;
      float n0 = texture2D(uRipple, p / 173.0).b, n1 = texture2D(uRipple, p / 61.0 + 0.3).b;
      vec2 drift = flow * 8.0;                                  // metres slid over one 8 s cycle
      float phase = uTime / 8.0 + n1 * 0.7;
      vec2 sw = flowRead(uSwell, p / 33.0, drift / 33.0, phase);
      vec2 rp = flowRead(uRipple, p / 6.4, drift / 6.4, phase + 0.25);
      #ifndef WATER_LOW
        sw += (texture2D(uSwell, mat2(0.8, -0.6, 0.6, 0.8) * p / 57.0 + uTime * vec2(0.0042, -0.0031)).rg * 2.0 - 1.0) * 0.7;
        rp += (texture2D(uRipple, mat2(0.6, 0.8, -0.8, 0.6) * p / 10.9 + uTime * vec2(-0.012, 0.009)).rg * 2.0 - 1.0) * 0.65;
      #endif
      // glassy lanes and rippled patches; the fine ripples die out with distance (no shimmer) while the swell
      // keeps breaking the far reflections into streaks
      float paws = smoothstep(0.3, 0.8, n0 * 0.62 + n1 * 0.38);
      float rippleAmt = mix(0.22, 1.0, paws) * (1.0 - far) * uDetail;
      slope += sw * mix(0.075, 0.11, far) * mix(0.7, 1.0, paws) + rp * 0.06 * rippleAmt;
      #ifndef WATER_LOW
        // micro ripples near the eye (wind on the surface): the ripple map again, small and fast
        float nearEye = 1.0 - smoothstep(6.0, 34.0, dist);
        if (nearEye > 0.0) slope += (texture2D(uRipple, mat2(0.92, 0.39, -0.39, 0.92) * p / 1.7 + uTime * vec2(0.05, -0.037)).rg * 2.0 - 1.0) * 0.035 * nearEye * mix(0.5, 1.0, paws) * uDetail;
      #endif
      // calmer in the shallows (the bed takes the energy)
      slope *= mix(0.45, 1.0, smoothstep(0.2, 1.6, depth));

      float foam = 0.0;
      // ---- shoreline and obstacle contact foam (thin, broken, slid by the flow)
      float fTex = flowFoam(p / 4.6, drift / 4.6, phase);
      float contact = (1.0 - smoothstep(0.03, 0.22, depth)) * smoothstep(0.0, 0.04, depth);
      foam += contact * smoothstep(0.55, 0.92, fTex + 0.18 * contact) * (0.35 + 0.4 * n1) * (1.0 - far);
      // around the rock and the ruins standing in the water: a broken collar, calmer water in their lee
      foam += rockC * smoothstep(0.5, 0.95, fTex + 0.32 * rockC) * (0.3 + 0.35 * n1) * (1.0 - far);
      slope *= 1.0 - 0.35 * rockC;

      // ---- the boat: hull contact, bow wave, Kelvin wake, stern trail
      vec2 rel = p - uBoat.xy;
      float bd = length(rel);
      if (bd < 120.0) {
        vec2 fwd = vec2(sin(uBoat.z), cos(uBoat.z));
        float speed = abs(uBoat.w);
        float spd = min(1.65, sqrt(speed / 5.0));
        if (uBoat.w < -0.2) fwd = -fwd;
        float v = dot(rel, fwd), u = dot(rel, vec2(fwd.y, -fwd.x));
        float e = length(vec2(u / uBoatSize.y, v / uBoatSize.x));
        float collar = (e - 1.0) / 0.075;
        float ring = exp(-collar * collar);
        float bow = smoothstep(0.1, 0.9, v / uBoatSize.x) * spd;
        foam += ring * (0.15 + 0.68 * bow + 0.28 * spd) * smoothstep(0.27, 0.76, fTex + 0.24 * bow);
        // the bow pushes a low wave out to the sides
        float bowDist = (e - 1.25 - 0.25 * spd) / 0.22;
        float bowWave = exp(-bowDist * bowDist) * smoothstep(-0.2, 0.8, v / uBoatSize.x);
        slope += normalize(rel + 1e-4) * bowWave * spd * 0.22;
        #ifndef WATER_LOW
        // the trail: nearest segment of the recent track behind the stern
        float best = 1e9, age = 0.0, sp = 0.0; vec2 side = vec2(0.0);
        for (int i = 0; i < ${WAKE_N - 1}; i++) {
          if (float(i) >= uWakeN - 1.0) break;
          vec4 a = uWake[i], b = uWake[i + 1];
          vec2 ab = b.xy - a.xy;
          float t = clamp(dot(p - a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
          vec2 off = p - (a.xy + ab * t);
          float d = length(off);
          if (d < best) { best = d; age = uTime - mix(a.z, b.z, t); sp = mix(a.w, b.w, t); side = off / max(d, 1e-3); }
        }
        float behind = smoothstep(-0.2, 1.2, -(v + uBoatSize.x));
        if (best < 40.0 && uWakeN > 1.5) {
          float s = min(1.65, sqrt(max(sp, 0.0) / 5.0));
          float run = age * max(sp, 0.0);                       // metres the boat went on since
          // Kelvin arms (19.5°): crests travelling out from the track, fading with age
          float arm = best - 0.354 * run - 0.4;
          float width = 0.35 + 0.06 * run;
          float armEnv = exp(-arm * arm / (width * width)) * exp(-age / 7.5) * s * behind;
          slope += side * armEnv * cos(arm * 5.2) * 0.12;
          foam += armEnv * smoothstep(0.55, 0.95, fTex) * exp(-age / 2.2) * 0.6;
          // the turbulent strip right behind the stern: churned, foamy, rougher
          float strip = exp(-best * best / pow(0.55 + 0.11 * run, 2.0)) * exp(-age / 4.5) * s * behind;
          foam += strip * smoothstep(0.24, 0.86, fTex + 0.29 * strip) * 1.06;
          slope += rp * strip * 0.09;
        }
        #else
          float aft = -(v + uBoatSize.x);
          float stream = u / (0.56 + max(0.0, aft) * 0.08);
          float wash = spd * smoothstep(-0.35, 0.8, aft) * exp(-max(0.0, aft) / (2.1 + 0.48 * speed)) * exp(-stream * stream);
          foam += wash * smoothstep(0.32, 0.88, fTex + 0.18 * wash);
        #endif
      }
      // ---- paddle rings and splash froth
      for (int i = 0; i < ${RING_N}; i++) {
        vec4 r = uRing[i];
        float age = uTime - r.z;
        if (age < 0.0 || age > 3.2 || r.w <= 0.0) continue;
        vec2 o = p - r.xy;
        float dsq = dot(o, o);
        if (dsq > 5.0) continue;
        float d = sqrt(dsq), R = 0.12 + 1.05 * sqrt(age) * 0.9;
        float ringDist = (d - R) / (0.1 + 0.1 * age);
        float env = exp(-ringDist * ringDist) * exp(-age * 1.15) * r.w;
        slope += (o / max(d, 1e-3)) * env * sin((d - R) * 16.0) * 0.45;
        float churn = exp(-dsq / (0.12 + 0.37 * age)) * exp(-age * 1.95) * r.w;
        float bubbles = smoothstep(0.31, 0.78, 0.54 * fTex + 0.46 * flowFoam(p / 1.65, drift / 1.65, phase) + 0.2 * churn);
        foam += (churn * 1.10 + env * .19) * bubbles;
      }
      foam = clamp(foam, 0.0, 1.0);

      // ---- light
      vec3 N = normalize(uRootRot * normalize(vec3(-slope.x, 1.0, -slope.y)));
      vec3 V = normalize(cameraPosition - vWorld);
      float NdV = clamp(dot(N, V), 0.0, 1.0);
      float F = min((0.02 + 0.98 * pow(1.0 - NdV, 5.0)) * uReflStrength, 0.82);
      vec3 R = reflect(-V, N);
      R.y = abs(R.y);                                   // a wave never reflects the ground below the horizon
      vec3 env = uEnvOn > 0.5 ? textureLod(uEnv, uEnvRot * R, uEnvLod).rgb * uEnvIntensity : uSkyColor;
      vec4 rc = uReflMatrix * vec4(vWorld, 1.0);
      // the mirror image broken by the surface: the slope across the view shifts it sideways a little, the slope
      // along the view stretches it into vertical streaks (as the swell does to the reflected cliffs and sky)
      vec2 vf = normalize(vWorld.xz - cameraPosition.xz + 1e-4), vs = vec2(vf.y, -vf.x);
      float nA = dot(N.xz, vf), nS = dot(N.xz, vs), rk = 0.0025 + 1.0 / max(dist, 2.0);
      vec2 ruv = rc.xy / max(rc.w, 1e-4) + vec2(nS * rk * 1.6, nA * (rk * 1.6 + 0.05));
      vec2 border = smoothstep(vec2(0.0), vec2(0.04), ruv) * (1.0 - smoothstep(vec2(0.96), vec2(1.0), ruv));
      float inR = border.x * border.y * step(0.0, rc.w);
      vec3 mirror = texture2D(uRefl, clamp(ruv, 0.002, 0.998)).rgb;
      #ifndef WATER_LOW
        // the streaks: two more reads along the screen's vertical, their spread from the swell's slope
        vec2 st = vec2(0.0, 0.006 + abs(nA) * 0.06) * (0.6 + 0.8 * far);
        mirror = mirror * 0.5 + (texture2D(uRefl, clamp(ruv + st, 0.002, 0.998)).rgb + texture2D(uRefl, clamp(ruv - st * 0.7, 0.002, 0.998)).rgb) * 0.25;
      #endif
      vec3 refl = mix(env, mirror, uReflOn * inR);
      #ifdef WATER_ABZU
        // Roll off only bright reflection energy, preserving hue and shadow detail.
        float peak = max(max(refl.r, refl.g), refl.b);
        float shallowReflection = (1.0 - smoothstep(22.0, 54.0, dist)) * (1.0 - smoothstep(4.3, 8.2, depth));
        refl /= 1.0 + max(0.0, peak - mix(.65,.49,shallowReflection)) * mix(1.05,1.68,shallowReflection);
      #endif
      // the canyon's warm light in the reflection (copper sky, sunlit rock)
      refl *= mix(vec3(1.0), uGold * (1.0 / max(max(uGold.r, uGold.g), 1e-3)), 0.12);

      // clear water: the shallows show their bed (absorbed per channel in the terrain's own shading), the body
      // colour builds up with the path length through the water
      float path = max(depth, 0.0) / max(NdV, 0.16);
      float op = 1.0 - exp(-0.5 * path);
      vec3 body = mix(uShallow, uMid, smoothstep(0.35, 2.8, depth));
      body = mix(body, uDeep, smoothstep(2.4, 9.0, depth));
      vec3 lit = (uAmbient + uSunColor * clamp(uSunDir.y, 0.0, 1.0) * 0.55) * uBodyLight;   // ≈ 1 under the standard light
      // light passing through a wave toward the eye: a faint golden lift on the sun side
      float back = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 4.0) * clamp(length(slope) * 6.0, 0.0, 1.0);
      vec3 bodyRad = body * lit + uGold * uSunColor * back * 0.06;
      #ifdef WATER_ABZU
        vec3 transmittance = exp(-vec3(0.52, 0.16, 0.09) * path);
        bodyRad *= mix(vec3(0.86, 1.05, 1.10), vec3(1.04), transmittance);
        vec3 cove = mix(uShallow, uMid, smoothstep(.08,1.05,depth));
        bodyRad = mix(bodyRad, cove * lit, (1.0 - smoothstep(1.05,3.3,depth)) * .64);
        // The field stores the bed, not the depth of a fish near the surface.
        // Near shore, tame the overly deep bed-path in oblique views while still
        // preserving surface colour and reflections. Distant/deep water keeps
        // the unshortened optical path.
        float nearbyCove = (1.0 - smoothstep(34.0, 91.0, dist)) * (1.0 - smoothstep(4.85, 8.9, depth));
        float deepWater = smoothstep(4.65, 8.65, depth);
        float covePath = min(path, 3.05 + 0.23 * depth);
        float visiblePath = mix(path, covePath, nearbyCove * 0.98);
        op = 1.0 - exp(-mix(.20, .84, deepWater) * visiblePath);
        op = max(op, .17 * smoothstep(.22, 1.4, depth));
        F *= mix(.96, .51, nearbyCove);
      #endif
      vec3 H = normalize(uSunDir + V);
      float NdH = clamp(dot(N, H), 0.0, 1.0);
      // the sun's path: sharp glints and a broad golden lobe broken by the swell into streaks
      float sparkle = smoothstep(0.35, 0.85, texture2D(uRipple, p / 3.1 + uTime * vec2(0.021, 0.013)).b);
      float spec = (pow(NdH, 1600.0) * 16.0 + pow(NdH, 180.0) * 0.5 + pow(NdH, 48.0) * 0.18 * sparkle * smoothstep(0.0, 0.35, far + 0.15))
        * step(0.0, uSunDir.y) * uGlint * (1.0 - 0.6 * foam);
      #ifdef WATER_ABZU
        // Subpixel sun highlights cause white flashing during camera movement.
        spec = (pow(NdH, 220.0) * 0.26 + pow(NdH, 70.0) * 0.11 + pow(NdH, 32.0) * 0.07 * sparkle)
          * step(0.0, uSunDir.y) * uGlint * (1.0 - 0.6 * foam) * mix(1.0, .52, nearbyCove);
      #endif
      vec3 glint = uSunColor * mix(vec3(1.0), uGold * 1.9, 0.5) * spec;

      vec3 col = bodyRad * op * (1.0 - F) + refl * F + glint;
      float a = 1.0 - (1.0 - op) * (1.0 - F);
      vec3 foamRad = uFoamColor * lit * 1.35;
      col = col * (1.0 - foam) + foamRad * foam;
      a = a * (1.0 - foam) + foam;
      a = max(a, clamp(dot(glint, vec3(0.3333)), 0.0, 1.0));
      float shore = smoothstep(0.0, 0.16, depth);        // no hard water edge on the banks
      col *= shore; a *= shore;
      gl_FragColor = vec4(col / max(a, 1e-4), a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
      #ifdef WATER_ABZU_REFRACTION
        if (uAbzuOpaqueOn > 0.5 && shore > 0.02 && a < 0.96) {
          // The framebuffer is already tonemapped and sRGB: never tonemap it again.
          // Keep the shift within two output pixels: no foreground colour fringes.
          vec2 screenUV = gl_FragCoord.xy * uAbzuPixel;
          vec2 normalView = (mat3(viewMatrix) * vec3(N.x, 0.0, N.z)).xy;
          float refractWeight = shore * smoothstep(0.25, 0.95, depth) *
             (1.0 - smoothstep(3.2, 5.5, depth)) * smoothstep(0.10, 0.38, NdV);
          vec2 shift = clamp(normalView * 10.0, vec2(-1.65), vec2(1.65)) * uAbzuPixel * refractWeight;
          vec3 source = texture2D(uAbzuOpaque, clamp(screenUV + shift, uAbzuPixel, 1.0 - uAbzuPixel)).rgb;
          float transmit = (1.0 - a) * refractWeight * 0.82;
          gl_FragColor.rgb = (gl_FragColor.rgb * a + source * transmit) / max(a + transmit, 1e-4);
          gl_FragColor.a = a + transmit;
        }
      #endif
      #include <premultiplied_alpha_fragment>
    }
  `;

  // ------------------------------------------------------------------ geometry: camera-centred polar grid
  function polarGrid(T, segments, growth, radius) {
    const radii = [];
    for (let k = 1; k <= 8; k++) radii.push(k * 0.25);                 // 0.25 … 2 m
    for (let r = 2 * growth; r < radius; r *= growth) radii.push(r);
    radii.push(radius);
    const pos = new Float32Array((1 + radii.length * segments) * 3);
    let o = 3;
    for (const r of radii) for (let s = 0; s < segments; s++) {
      const a = s / segments * Math.PI * 2;
      pos[o++] = Math.cos(a) * r; pos[o++] = 0; pos[o++] = Math.sin(a) * r;
    }
    const idx = [];
    for (let s = 0; s < segments; s++) idx.push(0, 1 + (s + 1) % segments, 1 + s);
    for (let k = 0; k < radii.length - 1; k++) for (let s = 0; s < segments; s++) {
      const a = 1 + k * segments + s, b = 1 + k * segments + (s + 1) % segments, c = a + segments, d = b + segments;
      idx.push(a, b, c, b, d, c);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.boundingSphere = new T.Sphere(new T.Vector3(), radius);
    return g;
  }

  // ------------------------------------------------------------------ shared planar reflection
  function reflection(T, renderer) {
    const camera = new T.PerspectiveCamera();
    camera.layers.set(LAYER);
    const half = renderer.extensions.has('EXT_color_buffer_half_float') || renderer.extensions.has('EXT_color_buffer_float');
    const target = new T.WebGLRenderTarget(16, 16, { type: half ? T.HalfFloatType : T.UnsignedByteType, generateMipmaps: false,
      minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: true, stencilBuffer: false });
    target.texture.name = 'IRK_HuburReflection';
    const matrix = new T.Matrix4(), bias = new T.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    const normal = new T.Vector3(0, 1, 0), plane = new T.Plane(), clipList = [plane];
    const eye = new T.Vector3(), point = new T.Vector3(), view = new T.Vector3(), look = new T.Vector3(), tgt = new T.Vector3();
    const rot = new T.Matrix4(), size = new T.Vector2();
    const stats = { passes: 0, ms: 0, calls: 0, triangles: 0, width: 0, height: 0, half };
    function render(scene, main, planeY, scale) {
      renderer.getDrawingBufferSize(size);
      const w = Math.max(64, Math.round(size.x * scale)), h = Math.max(36, Math.round(size.y * scale));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      eye.setFromMatrixPosition(main.matrixWorld);
      point.set(eye.x, planeY, eye.z);
      if (eye.y <= planeY + 0.05) return false;
      view.subVectors(point, eye).reflect(normal).negate().add(point);
      rot.extractRotation(main.matrixWorld);
      look.set(0, 0, -1).applyMatrix4(rot).add(eye);
      tgt.subVectors(point, look).reflect(normal).negate().add(point);
      camera.position.copy(view);
      camera.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
      camera.lookAt(tgt);
      camera.far = main.far; camera.near = main.near;
      camera.updateMatrixWorld();
      camera.projectionMatrix.copy(main.projectionMatrix);
      camera.projectionMatrixInverse.copy(main.projectionMatrixInverse);
      matrix.copy(bias).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      // nothing under the surface is mirrored: one world clipping plane on the water. (Not an oblique near
      // plane: from an eye a few metres over the river, looking along it, the oblique frustum's far plane
      // collapses onto its near plane and culls the banks.) The mirror pass compiles its own program variants
      // anyway (no tone mapping into a target), so the clipping define adds none.
      plane.set(normal, -(planeY - 0.03));
      const t0 = performance.now(), info = renderer.info.render;
      const prevTarget = renderer.getRenderTarget(), prevShadow = renderer.shadowMap.autoUpdate, prevXr = renderer.xr.enabled;
      const prevClip = renderer.clippingPlanes;
      renderer.clippingPlanes = clipList;
      renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, camera);
      renderer.xr.enabled = prevXr; renderer.shadowMap.autoUpdate = prevShadow;
      renderer.clippingPlanes = prevClip;
      renderer.setRenderTarget(prevTarget);
      if (main.viewport !== undefined) renderer.state.viewport(main.viewport);
      stats.passes++; stats.ms = stats.ms * 0.9 + (performance.now() - t0) * 0.1;
      stats.calls = info.calls; stats.triangles = info.triangles; stats.width = w; stats.height = h;   // (render() resets the counters)
      return true;
    }
    return { camera, target, matrix, render, stats, dispose() { target.dispose(); } };
  }

  // ------------------------------------------------------------------ water controller
  function create(T, opts) {
    const { renderer, rootNode, palette } = opts;
    const abzu = palette === 'abzu';
    const gfx = root.SinGfx?.status?.() || {};
    const mobile = root.SinDevice?.isMobile ? root.SinDevice.isMobile(navigator) : /iPhone|iPad|Android/i.test(navigator.userAgent || '');
    const tier = gfx.tier || (mobile ? 'medium' : 'high');
    const low = tier === 'low';
    const mayCopyOpaque = abzu && !low && opts.refraction !== false && !!(T.FramebufferTexture && renderer?.copyFramebufferToTexture);
    const startRung = tier === 'high' && !mobile ? 0 : tier === 'medium' ? (mobile ? 2 : 1) : 3;
    // the palette is sRGB; the game runs with colour management off (r147 look), so it is linearised here
    // and pre-compensated for the renderer's ACES curve (which crushes the dark river tones): on screen, the
    // water body under the standard light shows the palette itself
    const lin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    const exposure = (renderer?.toneMappingExposure || 1) / 0.6;
    const aces = x => { x *= exposure; return Math.max(0, (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081)); };
    const untone = y => { let a = 0, b = 16; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (aces(m) < y) a = m; else b = m; } return (a + b) / 2; };
    const colour = hex => { const c = new T.Color(hex); return c.setRGB(untone(lin(c.r)), untone(lin(c.g)), untone(lin(c.b))); };
    const blank = new T.DataTexture(new Uint8Array([128, 128, 0, 255]), 1, 1); blank.needsUpdate = true;
    const blankCube = new T.CubeTexture();
    const uniforms = {
      uTime: { value: 0 }, uCentre: { value: new T.Vector3() },
      uWaves: { value: WAVES.map(w => new T.Vector4(w.dx, w.dz, w.k, w.A)) }, uWaveW: { value: new T.Vector3(...WAVES.map(w => w.w)) },
      uSwell: { value: blank }, uRipple: { value: blank }, uField: { value: blank }, uFieldRect: { value: new T.Vector4(0, 1, 1, 1) }, uFieldZ0: { value: 0 },
      uRootRot: { value: new T.Matrix3() },
      uEnv: { value: blankCube }, uEnvRot: { value: new T.Matrix3() }, uEnvLod: { value: 1.2 }, uEnvOn: { value: 0 }, uEnvIntensity: { value: 0.85 },
      uRefl: { value: blank }, uReflMatrix: { value: new T.Matrix4() }, uReflOn: { value: 0 },
      uSunDir: { value: new T.Vector3(0.3, 0.4, 0.2).normalize() }, uSunColor: { value: new T.Color(2.6, 1.9, 1.3) },
      uAmbient: { value: new T.Color(0.42, 0.42, 0.44) }, uSkyColor: { value: new T.Color(0.55, 0.5, 0.45) },
      uShallow: { value: colour(COLOURS.shallow) }, uMid: { value: colour(COLOURS.mid) }, uDeep: { value: colour(COLOURS.deep) },
      uGold: { value: colour(COLOURS.gold) }, uFoamColor: { value: new T.Color(0.8, 0.77, 0.7) },
      uBodyLight: { value: 1.0 }, uReflStrength: { value: 1.0 }, uDetail: { value: 1.0 }, uGlint: { value: 1.0 },
      uBoat: { value: new T.Vector4(0, 0, 0, 0) }, uBoatSize: { value: new T.Vector2(3.2, 0.96) },
      uWake: { value: Array.from({ length: WAKE_N }, () => new T.Vector4()) }, uWakeN: { value: 0 },
      uRing: { value: Array.from({ length: RING_N }, () => new T.Vector4(0, 0, -99, 0)) }
    };
    const material = new T.ShaderMaterial({
      name: 'IRK_HuburWater', uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, {}]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true, premultipliedAlpha: true,
      defines: { ...(low ? { WATER_LOW: '' } : {}), ...(abzu ? { WATER_ABZU: '' } : {}),
        ...(mayCopyOpaque ? { WATER_ABZU_REFRACTION: '' } : {}) }
    });
    if (mayCopyOpaque) Object.assign(uniforms, {
      uAbzuOpaque: { value: blank }, uAbzuPixel: { value: new T.Vector2(1, 1) }, uAbzuOpaqueOn: { value: 0 }
    });
    Object.assign(material.uniforms, uniforms);         // shared objects: the controller writes them directly
    const mesh = new T.Mesh(polarGrid(T, low ? 96 : 128, low ? 1.075 : 1.058, 4200), material);
    mesh.name = 'IRK_HuburSurface';
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    mesh.userData.noReflect = true;

    // At the transparent water draw the real opaque scene is already in the
    // framebuffer. This copy adds no scene/geometry render and uses at most 5 MiB.
    let abzuCapture = null, failedCopy = false;
    const maxCapturePixels = 1280 * 1024;
    const drawingSize = mayCopyOpaque ? new T.Vector2() : null;
    function releaseAbzuCapture() {
      if (!abzuCapture) return;
      abzuCapture.dispose(); abzuCapture = null; uniforms.uAbzuOpaque.value = blank;
      stats.refractionBytes = 0;
    }
    if (mayCopyOpaque) mesh.onBeforeRender = (r, _scene, camera) => {
      uniforms.uAbzuOpaqueOn.value = 0;
      if (failedCopy || r !== renderer || r.getRenderTarget() !== null || camera.isArrayCamera) return;
      const profile = root.SinGfx?.status?.();
      if (profile?.tier === 'low' || mobile && profile?.avgMs > 26) { releaseAbzuCapture(); return; }
      r.getDrawingBufferSize(drawingSize);
      const { x: w, y: h } = drawingSize;
      if (w < 2 || h < 2 || w * h > maxCapturePixels) { releaseAbzuCapture(); return; }
      if (abzuCapture && (abzuCapture.image?.width !== w || abzuCapture.image?.height !== h)) releaseAbzuCapture();
      try {
        if (!abzuCapture) {
          abzuCapture = new T.FramebufferTexture(w, h);
          abzuCapture.name = 'ABZU_OpaqueRefraction';
          abzuCapture.minFilter = abzuCapture.magFilter = T.LinearFilter;
          // This texture has no CPU pixel array, only its width/height
          // descriptor; the game's CPU pool must leave that descriptor intact.
          abzuCapture.userData.sinKeepCpu = true;
          abzuCapture.userData.sinGpuBytes = w * h * 4;
          uniforms.uAbzuOpaque.value = abzuCapture; uniforms.uAbzuPixel.value.set(1 / w, 1 / h);
          stats.refractionBytes = w * h * 4;
        }
        r.copyFramebufferToTexture(abzuCapture);
        uniforms.uAbzuOpaqueOn.value = 1;
        stats.refractionCopies++;
      } catch (_) { failedCopy = true; releaseAbzuCapture(); }
    };
    const causticMats = abzu ? new WeakSet() : null;
    const abzuSea = abzu ? { value: 0 } : null;
    function addSubmergedCaustics(m) {
      if (!abzu || !m || !(m.isMeshStandardMaterial || m.isMeshLambertMaterial) || causticMats.has(m)) return m;
      causticMats.add(m);
      const oldCompile = m.onBeforeCompile, oldKey = m.customProgramCacheKey();
      m.customProgramCacheKey = () => oldKey + '|abzu-submerged-light-v1';
      m.onBeforeCompile = function(sh, r) {
        oldCompile?.call(this, sh, r);
        Object.assign(sh.uniforms, { uAbzuCausticTime: uniforms.uTime, uAbzuSea: abzuSea });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAbzuCausticWorld;')
          .replace('#include <project_vertex>', `
            vec4 abzuP = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              abzuP = instanceMatrix * abzuP;
            #endif
            vAbzuCausticWorld = (modelMatrix * abzuP).xyz;
            #include <project_vertex>`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `
          #include <common>
          varying vec3 vAbzuCausticWorld;
          uniform float uAbzuCausticTime, uAbzuSea;`)
          .replace('#include <normal_fragment_begin>', `
            float abzuD = uAbzuSea - vAbzuCausticWorld.y;
            if (abzuD > 0.03 && abzuD < 5.5) {
              vec2 p = vAbzuCausticWorld.xz * 2.2;
              float t = uAbzuCausticTime * 0.75;
              vec2 b = mat2(0.84, -0.54, 0.54, 0.84) * p;
              float w = sin(b.x + 0.69 * sin(b.y * 1.08 - t) + 0.70 * t);
              float k = sin(b.y + 0.62 * sin(b.x * 0.91 + t) - 0.62 * t);
              float q = sin((p.x - p.y) * 0.79 + 0.8 * w - 0.57 * t);
              float fleck = smoothstep(0.78, 0.985, 1.0 - min(abs(w + k), abs(k - q)) * 0.49);
              float fade = smoothstep(0.03, 0.28, abzuD) * (1.0 - smoothstep(1.0, 5.5, abzuD));
              float nearEye = 1.0 - smoothstep(18.0, 82.0, distance(vAbzuCausticWorld, cameraPosition));
              float submergedTint = smoothstep(0.04, 1.30, abzuD) * (1.0 - smoothstep(4.0, 5.5, abzuD));
              diffuseColor.rgb *= mix(vec3(1.0), vec3(0.62, 0.92, 1.19), submergedTint * 0.71);
              diffuseColor.rgb *= 1.0 + fleck * fade * nearEye * vec3(0.22, 0.43, 0.49);
            }
            #include <normal_fragment_begin>`);
      };
      m.needsUpdate = true;
      return m;
    }

    // ---- textures
    async function loadTextures() {
      const url = p => root.__sinAsset ? root.__sinAsset(p) : p;
      const loader = new T.TextureLoader();
      const [swell, ripple] = await Promise.all(['water-swell.png', 'water-ripple.png'].map(n => loader.loadAsync(url(BASE + n))));
      for (const t of [swell, ripple]) {
        t.colorSpace = T.NoColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.flipY = false;
        t.anisotropy = Math.min(mobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
        t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
      }
      swell.name = 'IRK_WaterSwell'; ripple.name = 'IRK_WaterRipple';
      if (disposed) { swell.dispose(); ripple.dispose(); return; }
      uniforms.uSwell.value = swell; uniforms.uRipple.value = ripple;
    }

    // ---- field (bed + flow), from the caller's grids: Float32Arrays nx × nz
    // A: contact with the rock and the ruins standing in the water (0 … 1), for their foam and their calm
    function setField(bed, fx, fz, rect, contact) {
      const n = rect.nx * rect.nz, data = new Uint16Array(n * 4), H = T.DataUtils.toHalfFloat, zero = H(0);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        data[o] = H(bed[i]); data[o + 1] = H(fx[i]); data[o + 2] = H(fz[i]); data[o + 3] = contact ? H(contact[i]) : zero;
      }
      const t = new T.DataTexture(data, rect.nx, rect.nz, T.RGBAFormat, T.HalfFloatType);
      t.minFilter = t.magFilter = T.LinearFilter; t.generateMipmaps = false;
      t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.colorSpace = T.NoColorSpace; t.needsUpdate = true;
      t.name = 'IRK_HuburField';
      if (uniforms.uField.value !== blank) uniforms.uField.value.dispose();
      uniforms.uField.value = t;
      uniforms.uFieldRect.value.set(rect.minX, rect.cell, rect.nx, rect.nz);
      uniforms.uFieldZ0.value = rect.z0 || 0;
      stats.fieldBytes = data.byteLength;
    }

    // ---- sky and light
    let scene = null, sky = null, sun = null, hemi = null, bodyRef = 0;
    const BODY_GAIN = 1.0;
    const tmpV = new T.Vector3(), tmpV2 = new T.Vector3(), envEuler = new T.Euler(), envM = new T.Matrix4();
    function setEnvironment(s, sk) {
      scene = s; sky = sk;
      const env = sk?.env?.texture;
      if (env && (env.isCubeTexture || env.isPMREMTexture || env.isRenderTargetTexture)) {
        uniforms.uEnv.value = env; uniforms.uEnvOn.value = 1;
        const mips = env.mipmaps?.length || 0;
        uniforms.uEnvLod.value = mips > 2 ? Math.min(mips - 1, 1.6) : 0;
      }
      const envelope = rootNode.parent || rootNode;
      sun = envelope.children.find(o => o.isDirectionalLight) || null;
      hemi = envelope.children.find(o => o.isHemisphereLight) || null;
      for (const l of [sun, hemi]) l?.layers.enable(LAYER);
      if (s?.fog) uniforms.uSkyColor.value.copy(s.fog.color);
    }
    function updateLight() {
      if (sun) {
        sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
        tmpV.setFromMatrixPosition(sun.matrixWorld).sub(tmpV2.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
        uniforms.uSunDir.value.copy(tmpV);
        uniforms.uSunColor.value.copy(sun.color).multiplyScalar(sun.intensity * Math.PI * (sun.userData.lookGain ?? 1));
      }
      if (hemi) uniforms.uAmbient.value.copy(hemi.color).lerp(hemi.groundColor, 0.4).multiplyScalar(hemi.intensity * Math.PI * (hemi.userData.lookGain ?? 1));
      // the palette is the water's look under the light of its first frame: later light changes scale it
      if (!bodyRef) {
        const sy = Math.max(uniforms.uSunDir.value.y, 0) * 0.55, a = uniforms.uAmbient.value, c = uniforms.uSunColor.value;
        const lum = 0.2126 * (a.r + c.r * sy) + 0.7152 * (a.g + c.g * sy) + 0.0722 * (a.b + c.b * sy);
        if (lum > 0) { bodyRef = lum; uniforms.uBodyLight.value = BODY_GAIN / lum; }
      }
      if (scene) {
        envEuler.copy(scene.environmentRotation || envEuler.set(0, 0, 0));
        uniforms.uEnvRot.value.setFromMatrix4(envM.makeRotationFromEuler(envEuler)).transpose();
        uniforms.uEnvIntensity.value = scene.backgroundIntensity ?? 0.85;
        if (scene.fog) uniforms.uSkyColor.value.copy(scene.fog.color);
      }
      rootNode.updateWorldMatrix(true, false);
      uniforms.uRootRot.value.setFromMatrix4(rootNode.matrixWorld);
    }

    // ---- reflection: shared target, rate and size from the device and the frame time
    let refl = null, rung = startRung, lockRung = false, slowFor = 0, fastFor = 0, frameNo = 0, mainCamera = null;
    const lastFrame = { t: 0, ema: 16.7 };
    if (renderer) {
      refl = reflection(T, renderer);
      uniforms.uRefl.value = refl.target.texture;
    }
    function adapt(now) {
      if (lockRung) return;
      if (lastFrame.t) {
        const ms = Math.min(100, now - lastFrame.t);
        lastFrame.ema += (ms - lastFrame.ema) * 0.05;
        const avg = Math.max(lastFrame.ema, root.SinGfx?.status?.().avgMs || 0);
        if (avg > 21.5) { slowFor += ms; fastFor = 0; } else if (avg < 14.5) { fastFor += ms; slowFor = 0; } else { slowFor = fastFor = 0; }
        if (slowFor > 1500 && rung < LADDER.length - 1) { rung++; slowFor = 0; }
        if (fastFor > 6000 && rung > startRung) { rung--; fastFor = 0; }
      }
      lastFrame.t = now;
    }
    // The mirror pass runs before the frame's own render (not nested in it: the game's render wrapper scales
    // the lights per render() call, three-compat.js). Its texture matrix is kept with the image, so a frame
    // drawn between two updates (or with a camera that moved since) still samples world-locked reflections.
    let lastPass = 0;
    function renderReflection(force) {
      if (!refl || !scene || !mainCamera || !mesh.parent) return;
      const now = performance.now();
      if (!force && now - lastPass < 4) return;       // one pass per displayed frame (test drivers tick faster)
      const step = LADDER[rung];
      // the panorama is the background the mirror needs (the U2 valley's cloud dome replaces it: then sky only)
      if (!step.every || !(scene.background || dome?.visible)) { uniforms.uReflOn.value = 0; return; }
      if (!force && ++frameNo % step.every !== 0 && uniforms.uReflOn.value > 0) return;
      lastPass = now;
      rootNode.updateWorldMatrix(true, false);
      const planeY = tmpV.set(0, 0, 0).applyMatrix4(rootNode.matrixWorld).y;
      mesh.visible = false;
      const ok = refl.render(scene, mainCamera, planeY, step.scale);
      mesh.visible = true;
      if (ok) { uniforms.uReflMatrix.value.copy(refl.matrix); uniforms.uReflOn.value = 1; }
      else uniforms.uReflOn.value = 0;
    }
    // reflection layer: solid surfaces only (no dust, veils, particles, glass)
    let tagCountdown = 0;
    function reflective(o) {
      if (!o.isMesh || o.userData.noReflect) return false;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      return !(m && m.transparent && !m.depthWrite);
    }
    let dome = null;
    function tagLayers(hero) {
      rootNode.traverse(o => { if (reflective(o)) o.layers.enable(LAYER); });
      dome = scene?.getObjectByName('U2_CloudOpening') || null;     // irkalla-atmosphere.js valleyLook
      dome?.layers.enable(LAYER);
      hero?.traverse(o => { if (o.isMesh || o.isSkinnedMesh) o.layers.enable(LAYER); });
    }

    // ---- boat wake trail and paddle rings
    const trail = [];                                    // newest first: { x, z, t, s }
    let ringIndex = 0, trailClock = 0, headingSign = 1;
    function setBoat(x, z, yaw, speed, dt, sailing) {
      uniforms.uBoat.value.set(x, z, yaw, speed);
      trailClock += dt;
      const t = uniforms.uTime.value;
      const pace = Math.abs(speed);
      if (pace > 0.25) headingSign = Math.sign(speed);
      const stern = (uniforms.uBoatSize.value.x - .25) * headingSign;
      const sx = x - Math.sin(yaw) * stern, sz = z - Math.cos(yaw) * stern;
      if (!sailing || trail.length && Math.hypot(sx - trail[0].x, sz - trail[0].z) > 25) trail.length = 0;
      if (sailing && pace > 0.25 && trailClock > 0.20) {
        trailClock = 0;
        trail.unshift({ x: sx, z: sz, t, s: pace });
        if (trail.length > WAKE_N - 1) trail.length = WAKE_N - 1;
      }
      while (trail.length && t - trail[trail.length - 1].t > 10) trail.pop();
      const W = uniforms.uWake.value;
      W[0].set(sx, sz, t, pace);
      for (let i = 0; i < trail.length; i++) W[i + 1].set(trail[i].x, trail[i].z, trail[i].t, trail[i].s);
      uniforms.uWakeN.value = trail.length ? trail.length + 1 : 0;
    }
    function addRing(x, z, strength) {
      uniforms.uRing.value[ringIndex++ % RING_N].set(x, z, uniforms.uTime.value, strength);
      stats.rings++;
    }

    // ---- buoyancy: the same swell as the vertex shader, same clock, same fade
    const centre = uniforms.uCentre.value;
    function heightAt(x, z) {
      const f = 1 - sstep(FADE[0], FADE[1], Math.hypot(x - centre.x, z - centre.z));
      const t = uniforms.uTime.value;
      let y = 0;
      for (const w of WAVES) y += w.A * Math.sin(w.k * (w.dx * x + w.dz * z) - w.w * t);
      return y * f;
    }

    // ---- per frame (before the scene is drawn)
    const camLocal = new T.Vector3();
    const stats = { rung: startRung, tier, mobile, rings: 0, fieldBytes: 0, ...(abzu ? { refractionBytes: 0, refractionCopies: 0 } : {}) };
    let time = 0;
    function frame(dt, camera, hero) {
      time += dt;
      uniforms.uTime.value = time;
      if (camera) {
        mainCamera = camera;
        camera.updateMatrixWorld();
        rootNode.worldToLocal(camLocal.setFromMatrixPosition(camera.matrixWorld));
        centre.set(Math.round(camLocal.x), 0, Math.round(camLocal.z));
      }
      if (abzuSea) { rootNode.updateWorldMatrix(true, false); abzuSea.value = rootNode.matrixWorld.elements[13]; }
      updateLight();
      if (--tagCountdown <= 0) { tagLayers(hero); tagCountdown = 45; }
      adapt(performance.now());
      stats.rung = rung;
    }

    let disposed = false;
    return {
      mesh, material, uniforms, colours: COLOURS, waves: WAVES, stats, layer: LAYER,
      ready: () => loadTextures(),
      setField, setEnvironment, frame, render: renderReflection, setBoat, addRing, heightAt,
      ...(abzu ? { addSubmergedCaustics } : {}),
      reflectionCamera: () => refl?.camera,
      reflection: () => refl && { ...refl.stats, rung, scale: LADDER[rung].scale, every: LADDER[rung].every, on: uniforms.uReflOn.value },
      // another palette (sRGB, the on-screen look as COLOURS): { shallow, mid, deep, gold }, any of them
      setColours(map) {
        for (const [k, u] of [['shallow', 'uShallow'], ['mid', 'uMid'], ['deep', 'uDeep'], ['gold', 'uGold']]) if (map && map[k]) uniforms[u].value.copy(colour(map[k]));
      },
      setQuality(r, lock = true) { rung = clamp(r | 0, 0, LADDER.length - 1); lockRung = lock; if (!LADDER[rung].every) uniforms.uReflOn.value = 0; },
      dispose() {
        disposed = true;
        mesh.removeFromParent(); mesh.geometry.dispose(); material.dispose();
        for (const k of ['uSwell', 'uRipple', 'uField']) if (uniforms[k].value !== blank) uniforms[k].value.dispose();
        releaseAbzuCapture();
        blank.dispose(); refl?.dispose(); refl = null;
        for (const l of [sun, hemi]) l?.layers.disable(LAYER);
        rootNode.traverse(o => o.layers?.disable(LAYER));
      }
    };
  }

  root.SinIrkallaWater = { COLOURS, WAVES, FADE, LAYER, create };
})(typeof window !== 'undefined' ? window : globalThis);
