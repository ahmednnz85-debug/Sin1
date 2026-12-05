/* Irkalla — shared terrain material (every sector, every LOD, the horizon ring).
   ---------------------------------------------------------------------------------------------
   One MeshStandardMaterial, extended in its shader:
     • the surface normal comes from ONE kingdom normal texture built from the 4 m height grid, not from the
       vertices of each LOD: LOD0 / LOD1 / LOD2 sectors are lit identically (no rectangular light changes
       between detail levels); outside the grid (the horizon ring) the vertex normal is kept;
     • districts (U2 first) add a PBR layer set: a 2D-array of six seamless layers (albedo; normal xy,
       roughness, height), a splat pair over the district rectangle (layer weights, district mask, contact
       AO). Ground layers are projected from above, rock layers tri-planar (no stretching on cliffs). The
       weights are height-blended (crisp, natural transitions) and broken by macro variation. Outside the
       mask the greybox vertex colour is kept, at the cost of a single texture fetch.
   Classic script; reads window.THREE when called. */
(function (root) {
  'use strict';

  // Kingdom normal texture from the height grid (RGBA8: xyz normal, a: 1).
  function normalTexture(T, grid, cell, minX) {
    const nx = grid.nx, nz = grid.nz, h = grid.h, data = new Uint8Array(nx * nz * 4);
    const H = (i, j) => h[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell), dz = (H(i, j + 1) - H(i, j - 1)) / (-2 * cell);
      const l = Math.hypot(dx, 1, dz), o = 4 * (j * nx + i);
      data[o] = Math.round((-dx / l * 0.5 + 0.5) * 255); data[o + 1] = Math.round((1 / l * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((-dz / l * 0.5 + 0.5) * 255); data[o + 3] = 255;
    }
    const t = new T.DataTexture(data, nx, nz, T.RGBAFormat, T.UnsignedByteType);
    t.magFilter = t.minFilter = T.LinearFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.colorSpace = T.NoColorSpace; t.needsUpdate = true;
    t.name = 'IRK_KingdomNormals';
    // texel centres: u = ((x - minX) / cell + 0.5) / nx, v = (-z / cell + 0.5) / nz
    t.userData.rect = [minX, cell, nx, nz];
    return t;
  }

  // A district's sculpted surface: normals from its visual height function at `cell` metres over rect
  // [x0, z0, width, depth] (RGBA8, linear, no mips: it is sampled at about its own density).
  function detailNormalTexture(T, heightAt, rect, cell) {
    const nx = Math.round(rect[2] / cell) + 1, nz = Math.round(rect[3] / cell) + 1, data = new Uint8Array(nx * nz * 4);
    const hs = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) hs[j * nx + i] = heightAt(rect[0] + i * cell, rect[1] - j * cell);
    const H = (i, j) => hs[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const dx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell), dz = (H(i, j + 1) - H(i, j - 1)) / (-2 * cell);
      const l = Math.hypot(dx, 1, dz), o = 4 * (j * nx + i);
      data[o] = Math.round((-dx / l * 0.5 + 0.5) * 255); data[o + 1] = Math.round((1 / l * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((-dz / l * 0.5 + 0.5) * 255); data[o + 3] = 255;
    }
    const t = new T.DataTexture(data, nx, nz, T.RGBAFormat, T.UnsignedByteType);
    t.magFilter = t.minFilter = T.LinearFilter; t.generateMipmaps = false;
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.colorSpace = T.NoColorSpace; t.needsUpdate = true;
    t.name = 'IRK_DetailNormals';
    // the rect handed to the shader spans the texel areas (texel centres on the sampled points)
    return { texture: t, heights: hs, rect: [rect[0] - cell / 2, rect[1] + cell / 2, rect[2] + cell, rect[3] + cell] };
  }

  const FRAG_DECL = /* glsl */`
    varying vec3 vIrkLocal;
    uniform sampler2D irkNormals;
    varying vec3 vIrkN;
    uniform vec4 irkNormalRect;          // minX, cell, nx, nz
    uniform mat3 irkRootRot;             // local frame → world rotation
    uniform float irkLayersOn;
    uniform sampler2D irkDetailNormals;  // a district's sculpted surface at 2 m (all its LODs alike)
    uniform vec4 irkDetailRect;          // x0, z0, width, depth (z decreasing); width 0: none
    uniform sampler2D irkSplatA;         // ground: cracked earth, compact soil, rubble, bedrock
    uniform sampler2D irkSplatB;         // ground: sand & dust, fine gravel; district mask; contact AO
    uniform vec4 irkSplatRect;           // x0, z0, width, depth (z decreasing)
    uniform highp sampler2DArray irkGAlb; uniform highp sampler2DArray irkGNrh;   // 6 ground layers
    uniform highp sampler2DArray irkRAlb; uniform highp sampler2DArray irkRNrh;   // 6 rock layers
    uniform float irkGTile[6]; uniform float irkRTile[6];                         // metres per repeat
    uniform vec3 irkGMean[6]; uniform vec3 irkRMean[6];                           // mean colours (linear): distance
    uniform float irkGreybox;            // exposure of the untextured greybox (vertex colours) under the sky light
    uniform highp sampler2DArray irkSplat2;  // U3's A, B and plant cover masks
    uniform highp sampler2DArray irkHuburPBR; // flat grass/moss/mud followed by their normal/roughness/height
    uniform float irkHuburOn;
    uniform vec4 irkSplatRect2;
    uniform float irkLayers2On;
    uniform float irkWaterOn;            // the Hubur's surface is shown (irkalla-water.js): wet band, under water
    uniform float irkTime;
    uniform sampler2D irkWaterMap;       // the water's ripple / noise map (RG slopes, B noise)
    uniform vec3 irkWetColor;            // wet shore (linear)
    uniform vec4 irkGrade2;              // the second district's grade: warm tint (unit luminance) rgb, strength a
    uniform vec4 irkGradeRect;           // where the grade applies (x0, z0, x1, z1; z0 > z1), 120 m soft edge
    uniform float irkFarRock;            // the horizon ring as distant rock (a district's layer set is bound)
    float irkHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float irkNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(irkHash(i), irkHash(i + vec2(1, 0)), f.x), mix(irkHash(i + vec2(0, 1)), irkHash(i + vec2(1, 1)), f.x), f.y); }
    vec3 irkN; vec3 irkAlbedo; float irkRough; float irkMask; float irkAO;
    // Kurnugi (irkalla-u4.js): the soils of "خامات ارضية اللاعودة" (a 4 x 3 atlas) and the pavements of
    // "خامات ارضية اللاعوده 2" laid from the city's ground plan (R processional way, G plazas and streets,
    // B floors, A the city's ground). Explicit gradients: no mip seams at the tile borders.
    // Both photographs share one texture (irkalla-assets.js stacks them): this program stays within the 16 samplers
    // of a phone's GPU (iPhone), with the three of the standard material (envMap, dfgLUT, the sun's shadow).
    uniform sampler2D irkU4Atlas;
    uniform vec4 irkU4SoilXf;            // the soils' place in the shared texture: scale xy, offset zw
    uniform vec4 irkU4PaveXf;            // the pavements' place
    uniform sampler2D irkU4Plan;
    uniform vec4 irkU4Frame;             // origin x, z; the axis direction
    uniform vec4 irkU4PlanRect;          // u0, v0, width, depth
    uniform vec4 irkU5PlanRect;          // kingdom x, z, width, depth
    uniform float irkU6On;               // U6 / Ganzir: the kingdom's soils and rock over the land round the dais and the palace
    uniform vec4 irkU6A, irkU6B;         // two discs: centre x, z, full radius, fade radius
    uniform float irkU5On, irkCityPlanWidth;
    uniform vec4 irkU4Med[3];            // inlaid medallions: u, v, half size, kind (0 sun, 1 rosette, 2 star)
    uniform vec4 irkU4Courts[2];         // walled courts: u, v, half width, half depth (patterned floors)
    uniform float irkU4On;
    // the paving atlas (UV rects, flipY): slabs, slabs with rosette bands, medallions, patterned floors
    const vec4 U4_SLABS = vec4(.0104,.6709,.2298,.3135);
    const vec4 U4_FLAGS = vec4(.2585,.6709,.2324,.3135);
    const vec4 U4_WAY = vec4(.5085,.6709,.2409,.3135);
    const vec4 U4_ROSETTE = vec4(.7650,.6631,.2298,.3291);
    const vec4 U4_STAR = vec4(.0046,.4248,.1777,.2285);
    const vec4 U4_SUN = vec4(.1914,.4248,.1634,.2285);
    const vec4 U4_HERRING = vec4(.3685,.4316,.1523,.2148);
    const vec4 U4_DIAMOND = vec4(.5365,.4316,.1523,.2148);
    // a soil cell, its photographed vignette (dark by up to 28 % at the border: a grid from afar) evened out
    vec3 irkU4Soil(vec2 p, vec2 cell, vec2 gx, vec2 gy, float vignette) {
      vec2 k = vec2(.86 / 4., .86 / 3.), f = fract(p);
      vec2 s = irkU4SoilXf.xy;
      vec3 c = textureGrad(irkU4Atlas, ((cell + .07) / vec2(4., 3.) + f * k) * s + irkU4SoilXf.zw, gx * k * s, gy * k * s).rgb;
      float r = max(abs(f.x - .5), abs(f.y - .5));
      return c / (1. - vignette * smoothstep(.06, .5, r));
    }
    // a paving tile: rect r, p in tiles; each tile mirrored at random (the slabs' joints stay on its border)
    vec3 irkU4Pave(vec2 p, vec4 r, vec2 gx, vec2 gy, float mirror) {
      vec2 f = fract(p), id = floor(p);
      vec2 flip = step(.5, vec2(irkHash(id + 3.1), irkHash(id + 7.9))) * mirror;
      f = mix(f, 1. - f, flip);
      vec2 k = r.zw * .99, s = irkU4PaveXf.xy;
      return textureGrad(irkU4Atlas, (r.xy + r.zw * .005 + f * k) * s + irkU4PaveXf.zw, gx * k * s, gy * k * s).rgb;
    }
    // the city's ground at p (U4 frame, metres); gx, gy its screen gradients
    vec3 irkU4City(vec2 p, vec4 plan, vec2 gx, vec2 gy) {
      mat2 turn = mat2(.91, .41, -.41, .91);
      vec2 q = turn * p, qx = turn * gx, qy = turn * gy;
      float n1 = irkNoise(p / 21.), n2 = irkNoise(q / 6.7), n3 = irkNoise(p / 1.9 + 4.3);
      // soils: dirt and dried mud in broad patches, drifts of dust, broken stone where the pavements fray
      vec3 soil = mix(irkU4Soil(p / 4.4, vec2(0., 0.), gx / 4.4, gy / 4.4, .27), irkU4Soil(q / 3.8, vec2(0., 2.), qx / 3.8, qy / 3.8, 0.),
        smoothstep(.44, .7, n1));
      soil = mix(soil, irkU4Soil(q / 3.3, vec2(1., 1.), qx / 3.3, qy / 3.3, .23), smoothstep(.5, .8, n2) * .7);
      soil *= .9 + .2 * irkNoise(q / 41. + 2.7);                       // broad weathering
      float paved = max(max(plan.r, plan.g), plan.b);
      float fray = smoothstep(.06, .3, paved) * (1. - smoothstep(.55, .95, paved));
      soil = mix(soil, irkU4Soil(p / 3.5, vec2(3., 1.), gx / 3.5, gy / 3.5, .1), fray * smoothstep(.3, .62, n3 * .6 + n2 * .4));
      vec3 c = soil;
      float wear = n2 * .55 + n3 * .25 + n1 * .2;
      // plazas and streets: slabs worn through to the soil
      float pg = smoothstep(.42, .6, plan.g + (wear - .5) * .6);
      if (pg > .003) c = mix(c, irkU4Pave(p / vec2(4.6, 4.2), U4_SLABS, gx / vec2(4.6, 4.2), gy / vec2(4.6, 4.2), 1.) * .94, pg);
      // floors: flagstones in the houses, patterned in the courts
      float pb = smoothstep(.42, .6, plan.b + (wear - .5) * .5);
      if (pb > .003) {
        vec3 f = irkU4Pave(p / vec2(5.3, 4.8), U4_FLAGS, gx / vec2(5.3, 4.8), gy / vec2(5.3, 4.8), 1.);
        for (int i = 0; i < 2; i++) {
          vec4 k = irkU4Courts[i];
          if (k.z > 0. && abs(p.x - k.x) < k.z && abs(p.y - k.y) < k.w)
            f = irkU4Pave(p / 3.2, i == 0 ? U4_HERRING : U4_DIAMOND, gx / 3.2, gy / 3.2, 0.);
        }
        c = mix(c, f * .9, pb);
      }
      // the processional way: one tile across (16 m), its rosette bands along the axis
      float pr = smoothstep(.4, .58, plan.r + (wear - .5) * .45 + (irkNoise(p / 3.3 + 9.1) - .5) * .5);
      if (pr > .003) {
        vec2 s = vec2(1. / 16., 1. / 13.9);
        c = mix(c, irkU4Pave(vec2(p.x + 8., p.y) * s, U4_WAY, gx * s, gy * s, 0.) * .95, pr);
      }
      // drifted dust over the stone, thicker away from the middle of the ways
      float drift = smoothstep(.55, .85, n1 * .5 + n2 * .5) * paved * .35;
      c = mix(c, soil * 1.06, drift);
      // medallions inlaid in the pavement, cracked and dusted
      for (int i = 0; i < 3; i++) {
        vec4 m = irkU4Med[i];
        if (m.z <= 0.) continue;
        vec2 d = (p - m.xy) / (2. * m.z) + .5;
        float e = min(min(d.x, 1. - d.x), min(d.y, 1. - d.y)) * 2. * m.z;   // metres inside the inlay's edge
        float w = smoothstep(-.1, .5, e + (n3 - .5) * .5) * (1. - .55 * smoothstep(.62, .86, wear));
        if (w <= .003) continue;
        vec4 r = m.w < .5 ? U4_SUN : m.w < 1.5 ? U4_ROSETTE : U4_STAR;
        vec2 k = r.zw * .99 / (2. * m.z) * irkU4PaveXf.xy;
        vec2 uv = (r.xy + r.zw * .005 + clamp(d, 0., 1.) * r.zw * .99) * irkU4PaveXf.xy + irkU4PaveXf.zw;
        c = mix(c, textureGrad(irkU4Atlas, uv, gx * k, gy * k).rgb * .95, w);
      }
      return c;
    }
    // Stochastic sampling (measured cheapest that removes the repetition): the tile plane is cut into warped cells
    // about 1.6 tiles wide; each cell reads the tile at its own random offset; within 14 % of a cell border the
    // neighbour cell is height-blended in (2 reads there, 1 elsewhere). Explicit gradients: continuous mips.
    void irkStoch(highp sampler2DArray A, highp sampler2DArray N, vec2 uv, float L, float normalLayer, out vec4 alb, out vec4 nrh) {
      vec2 gx = dFdx(uv), gy = dFdy(uv);
      vec2 cu = uv / 1.6 + (vec2(irkNoise(uv * 0.37 + L), irkNoise(uv * 0.37 + 9.1 - L)) - 0.5) * 0.7;
      vec2 id = floor(cu), f = fract(cu), e = min(f, 1.0 - f);
      vec2 nid = id + (e.x < e.y ? vec2(f.x < 0.5 ? -1.0 : 1.0, 0.0) : vec2(0.0, f.y < 0.5 ? -1.0 : 1.0));
      float tb = 1.0 - smoothstep(0.0, 0.14, min(e.x, e.y));
      vec2 o1 = vec2(irkHash(id + L * 7.0), irkHash(id + 3.7 + L * 7.0));
      alb = textureGrad(A, vec3(uv + o1, L), gx, gy); nrh = textureGrad(N, vec3(uv + o1, normalLayer), gx, gy);
      if (tb > 0.01) {
        vec2 o2 = vec2(irkHash(nid + L * 7.0), irkHash(nid + 3.7 + L * 7.0));
        vec4 a2 = textureGrad(A, vec3(uv + o2, L), gx, gy), n2 = textureGrad(N, vec3(uv + o2, normalLayer), gx, gy);
        float hb = clamp(0.5 * tb + (n2.a - nrh.a) * 0.8 * tb, 0.0, 1.0);
        alb = mix(alb, a2, hb); nrh = mix(nrh, n2, hb);
      }
    }
    // the strongest two of six weights
    void irkTop2(float w[6], out int i1, out int i2) {
      i1 = 0; for (int i = 1; i < 6; i++) if (w[i] > w[i1]) i1 = i;
      i2 = i1 == 0 ? 1 : 0; for (int i = 0; i < 6; i++) if (i != i1 && w[i] > w[i2]) i2 = i;
    }
  `;
  const FRAG_SURFACE = /* glsl */`
    {
      // under the water (the Hubur's surface at local y = 0): the bed is seen through moving ripples
      vec3 irkP = vIrkLocal;
      float irkUnder = irkWaterOn * (1.0 - smoothstep(-0.05, 0.05, vIrkLocal.y));
      if (irkUnder > 0.0) irkP.xz += (texture2D(irkWaterMap, vIrkLocal.xz / 5.3 + irkTime * vec2(0.021, -0.017)).rg * 2.0 - 1.0) * min(-vIrkLocal.y, 1.5) * 0.07 * irkUnder;
      // kingdom normal (every LOD alike); outside the grid, the vertex normal
      vec2 kuv = vec2(((vIrkLocal.x - irkNormalRect.x) / irkNormalRect.y + 0.5) / irkNormalRect.z,
                      (-vIrkLocal.z / irkNormalRect.y + 0.5) / irkNormalRect.w);
      bool inGrid = kuv.x > 0.0 && kuv.x < 1.0 && kuv.y > 0.0 && kuv.y < 1.0;
      irkN = inGrid ? normalize(texture2D(irkNormals, kuv).xyz * 2.0 - 1.0) : vec3(0.0, -2.0, 0.0);   // y < -1.5: keep the vertex normal
      #ifdef IRK_CLIFF
        irkN = normalize(vIrkN);         // rock curtains: their own surface (vertical, overhanging)
      #endif
      #ifndef IRK_CLIFF
      if (irkDetailRect.z > 0.0) {
        vec2 duv = vec2((vIrkLocal.x - irkDetailRect.x) / irkDetailRect.z, (irkDetailRect.y - vIrkLocal.z) / irkDetailRect.w);
        if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) irkN = normalize(texture2D(irkDetailNormals, duv).xyz * 2.0 - 1.0);
      }
      #endif
      irkMask = 0.0; irkAO = 1.0; irkRough = 1.0; irkAlbedo = diffuseColor.rgb;
      vec2 suv = vec2((vIrkLocal.x - irkSplatRect.x) / irkSplatRect.z, (irkSplatRect.y - vIrkLocal.z) / irkSplatRect.w);
      vec4 sa = vec4(0.0), sb = vec4(0.0);
      if (inGrid && irkLayersOn > 0.5 && suv.x > 0.0 && suv.x < 1.0 && suv.y > 0.0 && suv.y < 1.0) { sa = texture2D(irkSplatA, suv); sb = texture2D(irkSplatB, suv); }
      // the second district's pair where the first fades out (masks combined, weights blended: no seam)
      vec2 suv2 = vec2((vIrkLocal.x - irkSplatRect2.x) / irkSplatRect2.z, (irkSplatRect2.y - vIrkLocal.z) / irkSplatRect2.w);
      float irkW2 = 0.0;                 // the second district's share (its grade)
      if (sb.b < 0.996 && inGrid && irkLayers2On > 0.5 && suv2.x > 0.0 && suv2.x < 1.0 && suv2.y > 0.0 && suv2.y < 1.0) {
        vec4 a2 = texture(irkSplat2, vec3(suv2,0.)), b2 = texture(irkSplat2, vec3(suv2,1.));
        float m2 = b2.b * (1.0 - sb.b), mm = sb.b + m2;
        if (mm > 0.0) { float w2 = m2 / mm; sa = mix(sa, a2, w2); sb = mix(sb, b2, w2); sb.b = mm; irkW2 = w2; }
      }
      vec2 p4 = vec2(0.0);
      float land4 = 0.0;
      if (irkU4On > 0.5 && inGrid) {
        vec2 d4 = vIrkLocal.xz - irkU4Frame.xy;
        p4 = vec2(dot(d4,vec2(-irkU4Frame.w,irkU4Frame.z)),dot(d4,irkU4Frame.zw));
        land4 = (1.0-smoothstep(170.,215.,abs(p4.x))) *
          smoothstep(-264.,-222.,p4.y) * (1.0-smoothstep(205.,257.,p4.y));
        if (land4 > .003) {
          float weathering = irkNoise(p4 / 22.0);
          float scree = smoothstep(.04,.38,1.0-irkN.y);
          float soil = mix(.38,.67,weathering) * (1.0-.82*scree);
          float rubble = mix(.19,.44,weathering) * (1.0-.41*scree);
          float cracked = (1.0-weathering)*.36*(1.0-scree);
          sa = mix(sa,vec4(cracked,soil,rubble,0.),land4);
          sb = mix(sb,vec4(0.,.12,1.,1.),land4);
        }
      }
      float land6 = 0.0;
      if (irkU6On > 0.5 && inGrid) {
        vec2 q6 = vIrkLocal.xz;
        // never over another district's own splat (U2 / U3) or the Hubur's wet bed
        land6 = max(1.0 - smoothstep(irkU6A.z, irkU6A.w, length(q6 - irkU6A.xy)), 1.0 - smoothstep(irkU6B.z, irkU6B.w, length(q6 - irkU6B.xy)))
          * (1.0 - land4) * (1.0 - sb.b) * smoothstep(1.0, 4.0, vIrkLocal.y);
        if (land6 > .003) {
          float weathering = irkNoise(q6 / 22.0);
          float scree = smoothstep(.04,.38,1.0-irkN.y);
          float soil = mix(.38,.67,weathering) * (1.0-.82*scree);
          float rubble = mix(.19,.44,weathering) * (1.0-.41*scree);
          float cracked = (1.0-weathering)*.36*(1.0-scree);
          sa = mix(sa,vec4(cracked,soil,rubble,0.),land6);
          sb = mix(sb,vec4(0.,.12,1.,1.),land6);
        }
      }
      if (sb.b > 0.003) {
        irkMask = sb.b; irkAO = mix(1.0, sb.a, irkMask);
        if (irkMask > 0.003) {
          float dist = length(vViewPosition);
          float far = smoothstep(60.0, 230.0, dist);       // detail → layer means (no reads at all beyond ~230 m)
          float macro = irkNoise(irkP.xz / 61.0) * 0.5 + irkNoise(irkP.xz / 17.0) * 0.3 + irkNoise(irkP.xz / 5.0) * 0.2;
          // ground weights (splat) and the rock left over
          float g[6]; g[0] = sa.r; g[1] = sa.g; g[2] = sa.b; g[3] = sa.a; g[4] = sb.r; g[5] = sb.g;
          // The high-resolution face normal catches cuts that fall between
          // splat samples. Keep the top-down soil projection off those faces.
          float groundFacing = smoothstep(0.34, 0.68, irkN.y);
          for (int i = 0; i < 6; i++) g[i] *= groundFacing;
          float gs = g[0] + g[1] + g[2] + g[3] + g[4] + g[5], rockF = clamp(1.0 - gs, 0.0, 1.0);
          #ifdef IRK_CLIFF
            for (int i = 0; i < 6; i++) g[i] = 0.0; rockF = 1.0;
          #endif
          // rock layers by geology: how steep, how high, which massif (bed zones, dark masses, weathered patches)
          float st = 1.0 - clamp(irkN.y, 0.0, 1.0), y = irkP.y;
          float nA = irkNoise(irkP.xz / 140.0), nB = irkNoise(irkP.xz / 60.0 + y / 45.0), nC = irkNoise(vec2(irkP.x + irkP.z, y) / 35.0);
          // three geological families by massif (a few hundred metres each, soft boundaries), each with its face rock
          // and its crest rock; gentle rock everywhere is rocky soil
          float fam = irkNoise(irkP.xz / 230.0 + 3.7) * 0.75 + irkNoise(irkP.xz / 90.0) * 0.25;
          float fa = 1.0 - smoothstep(0.34, 0.44, fam), fc = smoothstep(0.58, 0.68, fam), fb = clamp(1.0 - fa - fc, 0.0, 1.0);
          float face = smoothstep(0.32, 0.6, st), crest = smoothstep(100.0, 140.0, y + nC * 30.0) * smoothstep(0.4, 0.72, st);
          float r[6];
          r[0] = fa * face * (1.0 - crest * 0.6) * (0.75 + 0.25 * nB);                 // grey: vertical fractured faces
          r[4] = (fa + fc * 0.6) * crest + fa * face * 0.3 * nB;                       // grey / dark: sharp crests and edges
          r[1] = fb * face * (0.35 + 0.65 * smoothstep(0.3, 0.7, nB));                  // orange: sedimentary beds
          r[3] = fb * face * (0.35 + 0.65 * (1.0 - smoothstep(0.3, 0.7, nB)));          // orange: eroded, weathered
          r[2] = fc * face * (1.0 - crest * 0.4);                                       // dark cracked masses
          r[5] = (1.0 - smoothstep(0.28, 0.5, st)) * (1.0 - 0.6 * crest);               // gentle rock: rocky soil (not on the tops)
          r[2] += fa * (1.0 - smoothstep(0.28, 0.5, st)) * smoothstep(110.0, 150.0, y) * 0.8;   // high gentle tops: dark rock
          int r1, r2, g1, g2; irkTop2(r, r1, r2); irkTop2(g, g1, g2);
          float rs = r[r1] + r[r2] + 1e-4;
          // the four active layers of this pixel: two ground, two rock
          float wv[4]; wv[0] = g[g1]; wv[1] = g[g2]; wv[2] = rockF * r[r1] / rs; wv[3] = rockF * r[r2] / rs;
          float ws = wv[0] + wv[1] + wv[2] + wv[3] + 1e-4;
          for (int i = 0; i < 4; i++) wv[i] /= ws;
          int lay[4]; lay[0] = g1; lay[1] = g2; lay[2] = r1; lay[3] = r2;
          vec3 tri = pow(abs(irkN), vec3(4.0)); tri /= (tri.x + tri.y + tri.z);
          // rock: the two dominant projection planes only
          vec2 pl = tri.x >= tri.y && tri.x >= tri.z ? vec2(tri.x, tri.y >= tri.z ? tri.y : tri.z) : tri.y >= tri.z ? vec2(tri.y, tri.x >= tri.z ? tri.x : tri.z) : vec2(tri.z, tri.x >= tri.y ? tri.x : tri.y);
          vec3 a = vec3(0.0), tn = vec3(0.0); float rr = 0.0, sum = 0.0;
          vec4 alb[4]; vec4 nrh[4]; float hsel[4]; float top = 0.0;
          for (int k = 0; k < 4; k++) {
            alb[k] = vec4(0.0); nrh[k] = vec4(0.5, 0.5, 0.9, 0.5); hsel[k] = 0.0;
            if (wv[k] < 0.02) continue;
            float L = float(lay[k]);
            if (far < 0.99) {
              if (k < 2) irkStoch(irkGAlb, irkGNrh, irkP.xz / irkGTile[lay[k]], L, L, alb[k], nrh[k]);
              else {
                float s = 1.0 / irkRTile[lay[k]];
                vec4 ax = vec4(0.0), nx = vec4(0.0), ay = vec4(0.0), ny = vec4(0.0), az = vec4(0.0), nz = vec4(0.0);
                float ux = tri.x >= pl.y ? tri.x : 0.0, uy = tri.y >= pl.y ? tri.y : 0.0, uz = tri.z >= pl.y ? tri.z : 0.0, us = ux + uy + uz;
                if (ux > 0.0) irkStoch(irkRAlb, irkRNrh, irkP.zy * s, L, L, ax, nx);
                if (uy > 0.0) irkStoch(irkRAlb, irkRNrh, irkP.xz * s, L, L, ay, ny);
                if (uz > 0.0) irkStoch(irkRAlb, irkRNrh, irkP.xy * s, L, L, az, nz);
                alb[k] = (ax * ux + ay * uy + az * uz) / us; nrh[k] = (nx * ux + ny * uy + nz * uz) / us;
                // the tangent normals per plane, carried into the local frame
                vec2 dx = nx.rg * 2.0 - 1.0, dy = ny.rg * 2.0 - 1.0, dz = nz.rg * 2.0 - 1.0;
                vec3 t = (vec3(0.0, dx.y, dx.x) * ux + vec3(dy.x, 0.0, dy.y) * uy + vec3(dz.x, dz.y, 0.0) * uz) / us;
                nrh[k].rg = vec2(0.5);  alb[k].a = 1.0;
                tn += t * wv[k] * (1.0 - far);
              }
              if (k < 2) { vec2 d = nrh[k].rg * 2.0 - 1.0; tn += vec3(d.x, 0.0, d.y) * wv[k] * (1.0 - far) * 1.35; }
              alb[k].rgb = mix(alb[k].rgb, k < 2 ? irkGMean[lay[k]] : irkRMean[lay[k]], far * 0.85);
            } else {
              alb[k].rgb = k < 2 ? irkGMean[lay[k]] : irkRMean[lay[k]];
            }
            hsel[k] = wv[k] * (0.65 + 0.7 * nrh[k].a);   // height blend; a faint layer never pokes through
            top = max(top, hsel[k]);
          }
          for (int k = 0; k < 4; k++) {
            float q = max(hsel[k] - (top - 0.16), 0.0) * step(0.02, wv[k]);
            sum += q; a += alb[k].rgb * q; rr += nrh[k].b * q;
          }
          if (sum > 0.0) {
            a /= sum; rr /= sum;
            // macro variation over tens of metres (ground and rock), broad tint patches on the rock faces
            a *= mix(0.84, 1.12, macro);
            float rockW = wv[2] + wv[3];
            float rv = irkNoise(irkP.xz / 47.0 + irkP.y / 61.0), rv2 = irkNoise(irkP.zy / 33.0 + 9.0);
            a *= mix(vec3(1.0), mix(vec3(0.9, 0.88, 0.88), vec3(1.08, 1.0, 0.9), rv) * mix(0.9, 1.08, rv2), rockW);
            // the plate's earthy restraint: a little less saturation than the photographed sheets
            a = mix(vec3(dot(a, vec3(0.299, 0.587, 0.114))), a, 0.86);
            // the second district's grade: one warm ochre-brown family for every layer (the scans' own palette),
            // the pale dust a little darker; the texture's contrast kept (luminance times the tint)
            // (over the river corridor, whichever district's splat paints it: the landing at A is U2's)
            float gw = irkGrade2.a * (1.0-land4) * smoothstep(0.0, 120.0, min(min(irkP.x - irkGradeRect.x, irkGradeRect.z - irkP.x), min(irkGradeRect.y - irkP.z, irkP.z - irkGradeRect.w)));
            if (gw > 0.0) {
              float la = dot(a, vec3(0.299, 0.587, 0.114));
              // the pale dust and sand darkened most (they read as snow under the open sky next to the scans)
              vec3 graded = irkGrade2.rgb * la * mix(1.0, 0.64, smoothstep(0.08, 0.32, la)) * mix(0.9, 1.0, rockW);
              a = mix(a, graded, gw * mix(0.9, 1.0, rockW));
            }
            // U6 / Ganzir: the same earthy dusk family as the dais (dark ochre-brown, no pale dust)
            if (land6 > 0.0) {
              float l6 = dot(a, vec3(0.299, 0.587, 0.114));
              a = mix(a, vec3(1.06, 0.7, 0.46) * l6 * mix(0.9, 0.48, smoothstep(0.06, 0.32, l6)), land6 * 0.92);
            }
            irkAlbedo = mix(diffuseColor.rgb, a, irkMask);
            irkRough = mix(1.0, rr, irkMask);
            irkN = normalize(irkN + tn * 0.85 * irkMask);
          }
        }
      }
      // the horizon ring (outside the grid) as distant rock: the rock layers' means by massif and steepness, the
      // rock normal maps at a mountain scale (300 m and 90 m per repeat: fractured ridges and gullies over the
      // 40 m facets), shaded hollows; two cheap reads, no detail texture at that distance
      if (!inGrid && (irkFarRock > 0.5 || irkU6On > 0.5)) {
        vec3 vn = normalize(vIrkN);
        float stp = 1.0 - clamp(vn.y, 0.0, 1.0);
        vec4 f1 = textureLod(irkRNrh, vec3(irkP.xz / 300.0, 0.0), 3.0), f2 = textureLod(irkRNrh, vec3(irkP.xz / 90.0 + 0.37, 2.0), 3.0);
        vec2 d = (f1.rg * 2.0 - 1.0) * 1.3 + (f2.rg * 2.0 - 1.0) * 0.7;
        irkN = normalize(vn + vec3(d.x, 0.0, d.y) * (0.35 + 0.9 * smoothstep(0.08, 0.45, stp)));
        float fam = irkNoise(irkP.xz / 520.0 + 1.3);
        vec3 rc = mix(mix(irkRMean[1], irkRMean[3], smoothstep(0.3, 0.7, fam)), irkRMean[2], smoothstep(0.55, 0.85, irkNoise(irkP.xz / 230.0)) * 0.6);
        rc = mix(irkGMean[4] * 0.55, rc, smoothstep(0.1, 0.3, stp + (f1.a - 0.5) * 0.2));
        float lr = dot(rc, vec3(0.299, 0.587, 0.114));
        rc = mix(rc, irkGrade2.rgb * lr, irkGrade2.a * 0.8);
        if (irkU6On > 0.5) rc = mix(rc, vec3(1.06, 0.7, 0.46) * lr * 0.62, 0.85);    // U6 / Ganzir: the same earthy family far out
        irkAlbedo = rc * mix(0.55, 0.95, f1.a) * mix(0.85, 1.1, f2.a);
        irkMask = 1.0;
      }
      // the greybox outside the district keeps the exposure it had under the test lights (the kingdom sky's key
      // and image-based fill are brighter): its colour is scaled, the district's PBR layers are not
      diffuseColor.rgb = mix(irkAlbedo * irkGreybox, irkAlbedo, irkMask) * irkAO;
      if (irkU5On > .5 && inGrid) {
        vec2 pu = (vIrkLocal.xz-irkU5PlanRect.xy)/irkU5PlanRect.zw;
        if (all(greaterThan(pu,vec2(0.))) && all(lessThan(pu,vec2(1.)))) {
          float start = irkU4On * irkCityPlanWidth;
          vec4 road = texture2D(irkU4Plan,vec2(start+pu.x*(1.-start),pu.y));
          if (road.a > .003) {
            vec2 tile = vIrkLocal.xz / vec2(4.7,4.25);
            vec2 dx = dFdx(tile), dy = dFdy(tile);
            vec3 flags = irkU4Pave(tile,U4_SLABS,dx,dy,1.);
            if (road.g > .015) {
              flags = mix(flags,irkU4Pave(tile,U4_WAY,dx,dy,0.) * .81,road.g);
            }
            diffuseColor.rgb = mix(diffuseColor.rgb,flags * vec3(.91,.86,.80),road.a);
            irkRough = mix(irkRough,.87,road.a);
          }
        }
      }
      if (irkU4On > 0.5 && inGrid) {                                      // the city and its causeway to the landing
        vec2 pu = (p4 - irkU4PlanRect.xy) / irkU4PlanRect.zw;
        vec4 plan = texture2D(irkU4Plan,clamp(pu,0.,1.)*vec2(irkCityPlanWidth,1.));
        float city = plan.a * step(0., pu.x) * step(pu.x, 1.) * step(0., pu.y) * step(pu.y, 1.);
        if (city > .003) {
          vec3 c = irkU4City(p4, plan, dFdx(p4), dFdy(p4));
          diffuseColor.rgb = mix(diffuseColor.rgb, c * vec3(.98,.92,.87) * irkAO, city);
          irkRough = mix(irkRough, .93, city);
        }
      }
      if (irkHuburOn > .5 && inGrid && land4 < .05 && vIrkLocal.y > -1.8 && vIrkLocal.y < 23. &&
          all(greaterThan(suv2,vec2(0.))) && all(lessThan(suv2,vec2(1.)))) {
        vec4 cover=texture(irkSplat2,vec3(suv2,2.));
        float y=vIrkLocal.y;
        float groundShape=smoothstep(.34,.73,irkN.y);
        float variegate=irkNoise(irkP.xz/4.2);
        // A thin height-controlled wet fringe keeps the transition soft between mask texels.
        float verge=smoothstep(-1.1,.01,y)*(1.-smoothstep(.28,1.32+variegate*.43,y));
        float green=smoothstep(.08,.92,y);
        float moss=cover.g*green*(.68+.32*variegate);
        float grass=cover.r*green*groundShape;
        float mud=cover.b*verge;
        float mossMix=1.-smoothstep(-.19,.19,grass-moss*(.75+.86*variegate));
        float mudMix=smoothstep(-.13,.14,mud-max(grass,moss))*smoothstep(.02,.29,mud);
        float weight=max(mud,max(grass,moss*.86));
        if (weight>.025) {
          int layer=mudMix>.65?2:mossMix>.5?1:0;
          vec2 uv=irkP.xz/(layer==0?2.15:layer==1?2.72:2.38);
          vec4 a,n;
          irkStoch(irkHuburPBR,irkHuburPBR,uv,float(layer),float(layer)+3.,a,n);
          if (mudMix>.10 && mudMix<.90) {
            float blendLayer=layer==2?(mossMix>.5?1.:0.):2.;
            vec2 other=irkP.xz/(blendLayer==2.?2.38:2.55);
            a=mix(a,texture(irkHuburPBR,vec3(other,blendLayer)),layer==2?1.-mudMix:mudMix);
          } else if (layer!=2 && mossMix>.17 && mossMix<.83) {
            a=mix(a,texture(irkHuburPBR,vec3(irkP.xz/2.55,1.-float(layer))),layer==1?1.-mossMix:mossMix);
          }
          // The array is linear so the packed NRH shares a sampler with colour. Decode the colour only.
          vec3 albedo=mix(a.rgb/12.92,pow((a.rgb+.055)/1.055,vec3(2.4)),step(vec3(.04045),a.rgb));
          float grain=.72*irkNoise(irkP.xz/17.1)+.28*irkNoise(irkP.xz/5.3);
          albedo*=mix(.72,1.34,grain);
          diffuseColor.rgb=mix(diffuseColor.rgb, albedo*(.80+.20*irkAO), clamp(weight,0.,1.));
          irkRough=mix(irkRough,n.b,weight);
          irkN=normalize(irkN+vec3(n.r*2.-1.,0.,n.g*2.-1.)*(weight*.32));
        }
      }
      if (irkWaterOn > 0.5) {
        // the wet band over the waterline (wavy, a little higher where the swell reaches) and the bed under it:
        // darker, a little glossier, the river's silt; caustics play on the bed near the eye
        float y = vIrkLocal.y, wn = irkNoise(vIrkLocal.xz / 3.1) * 0.6 + irkNoise(vIrkLocal.xz / 0.9) * 0.4;
        float wet = (1.0 - smoothstep(0.18 + 0.3 * wn, 0.55 + 0.45 * wn, y)) * (1.0 - irkUnder);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.52 + irkWetColor * 0.2, wet * 0.85);
        irkRough = mix(irkRough, 0.42, wet * 0.8);
        float depth = clamp(-y, 0.0, 12.0);
        // the bed through the water: absorbed per channel along the depth (red first: the river's grey-teal)
        vec3 bed = diffuseColor.rgb * exp(-depth * vec3(0.4, 0.21, 0.18)) * 0.92 + vec3(0.008, 0.015, 0.017) * smoothstep(0.0, 3.0, depth);
        float cz = (1.0 - smoothstep(25.0, 70.0, length(vViewPosition))) * smoothstep(0.05, 0.4, depth) * (1.0 - smoothstep(2.5, 7.0, depth));
        if (cz > 0.0) {
          vec2 cp = vIrkLocal.xz / 2.6;
          float c1 = texture2D(irkWaterMap, cp + irkTime * vec2(0.031, 0.012)).b, c2 = texture2D(irkWaterMap, cp * 1.37 + irkTime * vec2(-0.017, 0.027) + 0.43).b;
          float caustic = pow(1.0 - abs(c1 - c2), 14.0);
          bed *= 1.0 + caustic * 0.85 * cz;
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, bed, irkUnder);
        irkRough = mix(irkRough, 0.7, irkUnder);
      }
    }
  `;

  function createMaterial(T, { normals, rootRotation }) {
    const blankArray = new T.DataArrayTexture(new Uint8Array([128, 128, 255, 0]), 1, 1, 1);
    blankArray.needsUpdate = true;
    const blank = new T.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blank.needsUpdate = true;
    const uniforms = {
      irkU4Atlas: { value: blank }, irkU4Frame: { value: new T.Vector4() }, irkU4On: { value: 0 }, irkU4View: { value: 0 },
      irkU4SoilXf: { value: new T.Vector4(1, 1, 0, 0) }, irkU4PaveXf: { value: new T.Vector4(1, 1, 0, 0) }, irkU4Plan: { value: blank }, irkU4PlanRect: { value: new T.Vector4(0, 0, 1, 1) },
      irkU5PlanRect: { value:new T.Vector4(0,0,1,1) }, irkU5On:{ value:0 }, irkU6On:{ value:0 }, irkU6A:{ value:new T.Vector4() }, irkU6B:{ value:new T.Vector4() }, irkCityPlanWidth:{ value:1 },
      irkU4Med: { value: [0, 1, 2].map(() => new T.Vector4()) }, irkU4Courts: { value: [0, 1].map(() => new T.Vector4()) },
      irkNormals: { value: normals }, irkNormalRect: { value: new T.Vector4(...normals.userData.rect) },
      irkRootRot: { value: new T.Matrix3().setFromMatrix4(new T.Matrix4().makeRotationY(rootRotation)) },
      irkLayersOn: { value: 0 }, irkSplatA: { value: blank }, irkSplatB: { value: blank }, irkSplatRect: { value: new T.Vector4(0, 0, 1, 1) },
      irkGAlb: { value: blankArray }, irkGNrh: { value: blankArray }, irkRAlb: { value: blankArray }, irkRNrh: { value: blankArray },
      irkGTile: { value: [3, 2.2, 2, 4.5, 3.4, 2.4] }, irkRTile: { value: [9, 11, 8, 8, 6, 4.5] },
      irkGMean: { value: Array.from({ length: 6 }, () => new T.Vector3(0.2, 0.15, 0.1)) },
      irkRMean: { value: Array.from({ length: 6 }, () => new T.Vector3(0.2, 0.15, 0.1)) },
      irkGreybox: { value: 1 },
      irkDetailNormals: { value: null }, irkDetailRect: { value: new T.Vector4(0, 0, 0, 0) },
      irkSplat2: { value: blankArray }, irkHuburPBR: { value: blankArray }, irkHuburOn: {value:0}, irkSplatRect2: { value: new T.Vector4(0, 0, 1, 1) }, irkLayers2On: { value: 0 },
      irkWaterOn: { value: 0 }, irkTime: { value: 0 }, irkWaterMap: { value: blank }, irkWetColor: { value: new T.Vector3(0.13, 0.09, 0.06) },
      irkGrade2: { value: new T.Vector4(1, 1, 1, 0) }, irkGradeRect: { value: new T.Vector4(0, 0, 0, 0) }, irkFarRock: { value: 0 }
    };
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, name: 'IRK_Terrain' });
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vIrkLocal; varying vec3 vIrkN; uniform vec4 irkU4Frame; uniform float irkU4View;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vIrkLocal = (instanceMatrix * vec4(position, 1.0)).xyz;           // rock blocks: their place in the Irkalla frame
            vIrkN = normalize(inverse(transpose(mat3(instanceMatrix))) * objectNormal);
          #else
            if (irkU4View > .01) {
              // Lower only the distant terrain behind the ancient skyline while viewed from Kurnugi.
              vec2 u4d = position.xz - irkU4Frame.xy;
              float u4v = dot(u4d,irkU4Frame.zw);
              float u4u = abs(dot(u4d,vec2(-irkU4Frame.w,irkU4Frame.z)));
              float rim = max(smoothstep(75.,112.,u4u),smoothstep(67.,112.,u4v));
              float beyondScans = max(smoothstep(213.,251.,u4v),smoothstep(154.,190.,u4u));
              float ceiling = mix(32.5,21.2,beyondScans);
              transformed.y = mix(transformed.y,min(transformed.y,ceiling),
                rim * smoothstep(-122.,-78.,u4v) * irkU4View);
            }
            vIrkLocal = transformed; vIrkN = objectNormal;
          #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_DECL)
        .replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_SURFACE)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = irkRough;')
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          if (irkN.y > -1.5) { normal = normalize((viewMatrix * vec4(irkRootRot * irkN, 0.0)).xyz); nonPerturbedNormal = normal; }`);
    };
    m.customProgramCacheKey = () => 'irk-terrain-34';
    let city = null, gates = null, packed = null;
    function applyGroundPlans() {
      packed?.dispose();
      packed = null;
      if (city && gates) {
        const a = city.plan.image, b = gates.plan.image, w = a.width+b.width, h = a.height;
        const data = new Uint8Array(w*h*4);
        for (let i=0; i<h; i++) {
          data.set(a.data.subarray(i*a.width*4,(i+1)*a.width*4),i*w*4);
          data.set(b.data.subarray(i*b.width*4,(i+1)*b.width*4),(i*w+a.width)*4);
        }
        packed = new T.DataTexture(data,w,h);
        packed.magFilter = T.LinearFilter;
        packed.minFilter = T.LinearMipmapLinearFilter;
        packed.generateMipmaps = true;
        packed.needsUpdate = true;
      }
      const faces = city || gates;
      uniforms.irkU4Atlas.value = faces?.atlas || blank;
      uniforms.irkU4PaveXf.value.fromArray(faces?.paving || [1,1,0,0]);
      uniforms.irkU4Plan.value = packed || faces?.plan || blank;
      uniforms.irkCityPlanWidth.value = packed ? city.plan.image.width / packed.image.width : 1;
    }
    m.userData.setU5Ground = data => {
      gates = data;
      uniforms.irkU5On.value = data ? 1 : 0;
      if (data) uniforms.irkU5PlanRect.value.fromArray(data.planRect);
      applyGroundPlans();
    };
    // U6: the dais's and Ganzir's surroundings take the shared layer set (held by irkalla-u6.js while near)
    m.userData.setU6Ground = data => {
      u6Layers = data?.layers || null;
      uniforms.irkU6On.value = data ? 1 : 0;
      if (data) { uniforms.irkU6A.value.fromArray(data.areas[0]); uniforms.irkU6B.value.fromArray(data.areas[1]); }
      applyLayers();
    };
    m.userData.setU4Ground = data => {
      city = data;
      uniforms.irkU4SoilXf.value.fromArray(data?.soil || [1, 1, 0, 0]);
      uniforms.irkU4On.value = data ? 1 : 0;
      if (data) uniforms.irkU4Frame.value.set(data.origin[0],data.origin[2],...data.direction);
      if (data?.planRect) uniforms.irkU4PlanRect.value.fromArray(data.planRect);
      uniforms.irkU4Med.value.forEach((m, i) => m.fromArray(data?.medallions?.[i] || [0, 0, 0, 0]));
      uniforms.irkU4Courts.value.forEach((m, i) => m.fromArray(data?.courts?.[i] || [0, 0, 0, 0]));
      u4Layers = data?.layers || null;
      applyLayers();
      applyGroundPlans();
    };
    m.userData.uniforms = uniforms;
    m.userData.blank = [blank, blankArray];
    // districts plug their layer set and splat pair in / out (textures stay owned by the districts; the layer
    // set is the kingdom's shared one, irkalla-assets.js): slot 1 (U2), slot 2 (U3); the arrays stay bound
    // while either slot is on
    const slots = [null, null];
    let u4Layers = null, u6Layers = null;
    function applyLayers() {
      const L = slots[0] || slots[1] || u4Layers || u6Layers;
      if (!L) {
        uniforms.irkGAlb.value = uniforms.irkGNrh.value = uniforms.irkRAlb.value = uniforms.irkRNrh.value = blankArray;
      } else {
        uniforms.irkGAlb.value = L.groundAlbedo; uniforms.irkGNrh.value = L.groundNrh;
        uniforms.irkRAlb.value = L.rockAlbedo; uniforms.irkRNrh.value = L.rockNrh;
        if (L.groundTile) uniforms.irkGTile.value = L.groundTile.slice();
        if (L.rockTile) uniforms.irkRTile.value = L.rockTile.slice();
        if (L.groundMean) L.groundMean.forEach((m, i) => uniforms.irkGMean.value[i].fromArray(m));
        if (L.rockMean) L.rockMean.forEach((m, i) => uniforms.irkRMean.value[i].fromArray(m));
      }
      const [a, b] = slots;
      uniforms.irkSplatA.value = a ? a.splatA : blank; uniforms.irkSplatB.value = a ? a.splatB : blank;
      if (a) uniforms.irkSplatRect.value.fromArray(a.rect);
      uniforms.irkLayersOn.value = a ? 1 : 0;
      uniforms.irkSplat2.value = b?.splat || blankArray;
      uniforms.irkHuburPBR.value = b?.riparian || blankArray;
      uniforms.irkHuburOn.value = b?.riparian ? 1 : 0;
      if (b) uniforms.irkSplatRect2.value.fromArray(b.rect);
      uniforms.irkLayers2On.value = b ? 1 : 0;
      // the second district's grade (and the horizon's distant rock while it is on)
      if (b && b.grade) { uniforms.irkGrade2.value.fromArray(b.grade); uniforms.irkGradeRect.value.fromArray(b.gradeRect || b.rect); }
      else uniforms.irkGrade2.value.set(1, 1, 1, 0);
      uniforms.irkFarRock.value = b && b.farRock ? 1 : 0;
    }
    m.userData.setLayers = layers => { slots[0] = layers || null; applyLayers(); };
    m.userData.setLayers2 = layers => { slots[1] = layers || null; applyLayers(); };
    // the water surface: its ripple map and clock (owned by irkalla-water.js), the wet shore colour
    m.userData.setWater = water => {
      uniforms.irkWaterOn.value = water ? 1 : 0;
      uniforms.irkWaterMap.value = water?.map || blank;
      if (water?.wet) uniforms.irkWetColor.value.fromArray(water.wet);
    };
    m.userData.setTime = t => { uniforms.irkTime.value = t; };
    uniforms.irkDetailNormals.value = blank;
    // a district's sculpted surface: its own normal texture over its rectangle (owned by the world)
    m.userData.setDetailNormals = (tex, rect) => { uniforms.irkDetailNormals.value = tex || blank; uniforms.irkDetailRect.value.set(...(tex ? rect : [0, 0, 0, 0])); };
    m.userData.disposeOwn = () => { blank.dispose(); blankArray.dispose(); normals.dispose(); if (uniforms.irkDetailNormals.value !== blank) uniforms.irkDetailNormals.value.dispose(); };
    return m;
  }

  // The rock curtains' material: the terrain's own shader and the same uniforms (the district's layer set
  // plugs into both at once), reading the curtain's own normals and its rock-only weights.
  function createCliffMaterial(T, terrain) {
    const uniforms = terrain.userData.uniforms;
    const m = new T.MeshStandardMaterial({ color: new T.Color(0.43, 0.41, 0.38), roughness: 1, metalness: 0, name: 'IRK_Cliff' });
    m.defines = { IRK_CLIFF: '' };
    m.onBeforeCompile = shader => { terrain.onBeforeCompile(shader); Object.assign(shader.uniforms, uniforms); };
    m.customProgramCacheKey = () => terrain.customProgramCacheKey() + '-cliff';
    return m;
  }

  root.SinIrkallaTerrain = { normalTexture, detailNormalTexture, createMaterial, createCliffMaterial };
})(typeof window !== 'undefined' ? window : globalThis);
