/* ABZU · A1, the arrival mooring — its cladding: PBR materials over the surface slots of abzu-arrival.js.
   ---------------------------------------------------------------------------------------------------------------
   Source: the texture arrays tools/abzu-a1-textures.py extracts from the three A1 sheets (assets/abzu/a1, listed in
   a1-cladding.json): `stone` (paving, ashlar, cobble, wet paving, masonry, carved blocks, step treads and risers,
   coping, the glazed pilaster), `band` (the blue and gold friezes, the inlay strips, the arc band), `rock` (lichen,
   dark rock, wet moss, ivy, blocks, the relief, ledges, scree) and the `medallion`. Each set is two JPEG sheets (its
   layers in a grid, each flipped so v = 1 is its top): albedo (sRGB, cavity occlusion baked in) and pbr (normal X, Y;
   roughness). They are decoded once and packed for the GPU as two texture arrays per set: RGBA8 sRGB (albedo, the
   roughness in alpha) and RG8 (the normal), with mipmaps and 4× anisotropy; the CPU copies are dropped after upload.

   Materials (three programs):
     arch     MeshStandardMaterial for every architectural slot. The `clad` attribute (abzu-arrival.js CLAD) picks
              the stone layer (uv in metres, its own tile size) and, where 0 ≤ band v ≤ 1, the band (friezes,
              inlay strips, stair runners, archivolts, the pylons' panels, the medallion; their coordinates come from
              the mesher). Gold reads as metal (found from the colour of the glazed bands), the blue glaze as a
              smooth dielectric; macro variation in stage space breaks the tiles' repetition; the walls darken, take
              algae and turn glossy at the waterline and under the spouts.
     rock     MeshStandardMaterial for the cliff curtain, its crest and the relief panels: triplanar (world space,
              whiteout-style normal blend, warped coordinates) over the rock array, blended by region: lichen and
              dark rock in large patches, wet moss at the waterline and down the falls, ivy in patches up the face,
              ledges on the faces that look up; the relief panels carry the carved relief, feathered into the rock.
     terrain  MeshLambertMaterial (the stage's terrain, vertex colours) patched with the same triplanar rock where the
              per-vertex weight `rockw` (the carved mountains round A1) asks for it; lit as the rest of the terrain,
              so sectors with and without it meet without a seam.

   Classic script: window.SinAbzuArrivalCladding = { load(T, renderer, asset, { maxTextureSize }), materials(T, kit, opts), MANIFEST }.
   load() rejects if anything is missing (abzu-world.js keeps the placeholder colours then). */
(function (root) {
  'use strict';
  const DIR = 'assets/abzu/a1/', MANIFEST = DIR + 'a1-cladding.json';
  // the layer orders the shaders (and abzu-arrival.js CLAD) rely on; load() checks them against the manifest
  const ORDER = Object.freeze({
    stone: ['paving', 'ashlar', 'cobble', 'wet', 'masonry', 'carved', 'tread', 'riser', 'coping', 'pilaster'],
    band: ['frieze', 'frieze_gilt', 'frieze_double', 'frieze_small', 'palmette', 'lozenge', 'narrow', 'arc'],
    rock: ['lichen', 'dark', 'wetmoss', 'ivy', 'blocks', 'relief', 'ledges', 'scree'],
    medallion: ['medallion']
  });

  // ============================================================================ decoding and packing
  // decoded at exactly w × h: the size is always asked of createImageBitmap, so device-profile.js's decode cap (which
  // would shrink a whole sheet to the phone's texture cap and break its grid) forwards it as is; load() applies that
  // cap to the layers instead. drawImage scales whatever a browser that ignores the resize options returns.
  async function pixels(url, w, h) {
    const res = await root.fetch(url);
    if (!res.ok) throw new Error('[A1 cladding] ' + url + ' ' + res.status);
    const blob = await res.blob();
    let img;
    if (typeof root.createImageBitmap === 'function') {
      const o = { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' };
      try { img = await root.createImageBitmap(blob, Object.assign({ colorSpaceConversion: 'none', premultiplyAlpha: 'none' }, o)); }
      catch (_) { img = await root.createImageBitmap(blob, o); }
    } else {
      img = await new Promise((ok, no) => { const i = new root.Image(), u = URL.createObjectURL(blob); i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = no; i.src = u; });
    }
    if (!img.width || !img.height) throw new Error('[A1 cladding] ' + url + ' not decoded');
    const c = typeof root.OffscreenCanvas === 'function' ? new root.OffscreenCanvas(w, h) : Object.assign(root.document.createElement('canvas'), { width: w, height: h });
    const x = c.getContext('2d', { willReadFrequently: true });
    if (img.width === w && img.height === h) x.drawImage(img, 0, 0);
    else { x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, w, h); }
    if (img.close) img.close();
    const data = x.getImageData(0, 0, w, h).data;
    c.width = c.height = 1;                                // release the backing store now
    return data;
  }
  // the sheets' grid (layer k at column k % cols, row k // cols) → the array's layers: RGBA (albedo, the roughness in
  // alpha) and RG (the normal)
  function pack(alb, pbr, w, h, cols, depth) {
    const a = new Uint8Array(w * h * depth * 4), m = new Uint8Array(w * h * depth * 2), stride = cols * w;
    for (let k = 0; k < depth; k++) {
      const c0 = (k % cols) * w, r0 = Math.floor(k / cols) * h;
      for (let y = 0; y < h; y++) {
        let j = ((r0 + y) * stride + c0) * 4, i = (k * h + y) * w;
        for (let x = 0; x < w; x++, i++, j += 4) {
          const o = i * 4, q = i * 2;
          a[o] = alb[j]; a[o + 1] = alb[j + 1]; a[o + 2] = alb[j + 2]; a[o + 3] = pbr[j + 2];
          m[q] = pbr[j]; m[q + 1] = pbr[j + 1];
        }
      }
    }
    return [a, m];
  }
  function arrayTexture(T, data, w, h, depth, format, colorSpace, aniso, name) {
    const t = new T.DataArrayTexture(data, w, h, depth);
    Object.assign(t, { format, type: T.UnsignedByteType, colorSpace, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, minFilter: T.LinearMipmapLinearFilter,
      magFilter: T.LinearFilter, generateMipmaps: true, anisotropy: aniso, unpackAlignment: 1, name });
    t.onUpdate = () => { t.image.data = null; t.userData.sinCpuReleased = true; };   // uploaded: the GPU holds it (the source bytes go)
    t.userData.sinGpuBytes = Math.ceil(data.byteLength * 4 / 3);                    // the process-memory estimate: layers × texel + mips
    t.needsUpdate = true;
    return t;
  }
  // one set after the other (the decoding's peak memory stays near one set's sheets)
  async function load(T, renderer, asset, opts) {
    const url = p => (asset ? asset(p) : encodeURI(p));
    const res = await root.fetch(url(MANIFEST));
    if (!res.ok) throw new Error('[A1 cladding] manifest ' + res.status);
    const man = await res.json(), kit = { manifest: man, textures: [], gpuBytes: 0 };
    const aniso = Math.max(1, Math.min(4, renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1));
    // the device's texture cap (device-profile.js: 1024 on phones) bounds each layer, never the packed sheet
    const cap = (opts && opts.maxTextureSize) || (root.SinDevice && typeof root.SinDevice.detect === 'function' && root.SinDevice.detect().maxTextureSize) || 0;
    for (const name of Object.keys(ORDER)) {
      const set = man.sets && man.sets[name];
      if (!set || ORDER[name].join() !== set.layers.join()) throw new Error('[A1 cladding] layer order of ' + name);
      const depth = set.layers.length, [cols, rows] = set.grid || [1, depth];
      if (cols * rows < depth) throw new Error('[A1 cladding] grid of ' + name);
      const k = cap ? Math.min(1, cap / Math.max(set.width, set.height)) : 1;
      const w = Math.max(4, Math.floor(set.width * k)), h = Math.max(4, Math.floor(set.height * k)), n = w * h * depth;
      const sw = cols * w, sh = rows * h;
      const [A, P] = await Promise.all([pixels(url(DIR + set.albedo), sw, sh), pixels(url(DIR + set.pbr), sw, sh)]);
      const [a, m] = pack(A, P, w, h, cols, depth);
      kit[name] = {
        alb: arrayTexture(T, a, w, h, depth, T.RGBAFormat, T.SRGBColorSpace, aniso, 'A1_' + name + '_albedo'),
        nrm: arrayTexture(T, m, w, h, depth, T.RGFormat, T.NoColorSpace, aniso, 'A1_' + name + '_normal')
      };
      kit.textures.push(kit[name].alb, kit[name].nrm);
      kit.gpuBytes += Math.round(n * 6 * 4 / 3);            // RGBA8 + RG8 with their mip chains
    }
    if (renderer && renderer.initTexture) for (const t of kit.textures) renderer.initTexture(t);
    return kit;
  }

  // ============================================================================ shader code
  const NOISE = /* glsl */`
float cHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float cNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(cHash(i), cHash(i + vec2(1., 0.)), f.x), mix(cHash(i + vec2(0., 1.)), cHash(i + vec2(1., 1.)), f.x), f.y);
}
float cFbm(vec2 p) { return .5 * cNoise(p) + .3 * cNoise(p * 2.03 + 17.1) + .2 * cNoise(p * 4.07 - 9.3); }
vec3 cUnpack(vec2 xy, float s) { vec2 n = (xy * 2. - 1.) * s; return vec3(n, sqrt(max(1e-4, 1. - dot(n, n)))); }
// the cotangent frame of a mapping from screen derivatives (view space); N the surface normal
mat3 cFrame(vec3 N, vec3 p, vec2 uv) {
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 a = cross(dp2, N), b = cross(N, dp1);
  vec3 t = a * du1.x + b * du2.x, B = a * du1.y + b * du2.y;
  float s = inversesqrt(max(1e-20, max(dot(t, t), dot(B, B))));
  return mat3(t * s, B * s, N);
}
`;
  // spouts and falls: a wet streak below each (stage x, z, half width, top)
  const FALLS = /* glsl */`
uniform vec4 uFalls[FALL_COUNT];
float cFallWet(vec3 p) {
  float w = 0.;
  for (int i = 0; i < FALL_COUNT; i++) {
    vec4 f = uFalls[i];
    float d = length(p.xz - f.xy);
    w = max(w, (1. - smoothstep(f.z * .7, f.z * 2.6, d)) * (1. - smoothstep(f.w - .4, f.w + 1.6, p.y)));
  }
  return w;
}
`;

  // ---------------------------------------------------------------- arch: stone, bands, medallion
  const ARCH_VERT_PARS = /* glsl */`
attribute vec4 clad;
varying vec4 vClad;
varying vec2 vCUv;
varying vec3 vCPos;
varying float vCUp;
`;
  const ARCH_VERT = /* glsl */`
vClad = clad; vCUv = uv; vCPos = position; vCUp = normal.y;
`;
  const ARCH_FRAG_PARS = /* glsl */`
uniform sampler2DArray tStoneA, tStoneN, tBandA, tBandN, tMedA, tMedN;
uniform vec3 uNormalScale;   // stone, band, medallion
varying vec4 vClad;
varying vec2 vCUv;
varying vec3 vCPos;
varying float vCUp;
const float C_TILE[10] = float[10](TILES);
`;
  const ARCH_FRAG_MAP = /* glsl */`
float cL = floor(vClad.w + .5), cBL = floor(vClad.z + .5);
vec2 cSuv = vCUv / C_TILE[int(cL)], cBuv = vClad.xy;
bool cBand = vClad.y >= 0. && vClad.y <= 1. && (cBL < 7.5 || (vClad.x >= 0. && vClad.x <= 1.));
vec2 cBdx = dFdx(cBuv), cBdy = dFdy(cBuv);
vec2 cDuv = vCUv / .55, cDdx = dFdx(cDuv), cDdy = dFdy(cDuv);      // the mosaic's tesserae: the paving at 1 / 7 scale
vec4 cA = texture(tStoneA, vec3(cSuv, cL));
vec2 cN = texture(tStoneN, vec3(cSuv, cL)).xy;
float cNs = uNormalScale.x;
if (cBand) {
  if (cBL < 7.5) { cA = textureGrad(tBandA, vec3(cBuv, cBL), cBdx, cBdy); cN = textureGrad(tBandN, vec3(cBuv, cBL), cBdx, cBdy).xy; cNs = uNormalScale.y; }
  else if (cBL < 8.5) { cA = textureGrad(tStoneA, vec3(cBuv, 9.), cBdx, cBdy); cN = textureGrad(tStoneN, vec3(cBuv, 9.), cBdx, cBdy).xy; cNs = uNormalScale.y; }
  else {
    cA = textureGrad(tMedA, vec3(cBuv, 0.), cBdx, cBdy); cN = textureGrad(tMedN, vec3(cBuv, 0.), cBdx, cBdy).xy; cNs = uNormalScale.z;
    vec4 d = textureGrad(tStoneA, vec3(cDuv, 0.), cDdx, cDdy);
    vec2 dn = textureGrad(tStoneN, vec3(cDuv, 0.), cDdx, cDdy).xy;
    cA.rgb *= mix(1., clamp(dot(d.rgb, vec3(.3, .55, .15)) / .34, .55, 1.35), .42);
    cN = clamp(cN + (dn - .5) * .55, 0., 1.);
    cA.a = mix(cA.a, d.a, .35);
  }
}
vec3 cP = vCPos, cAlb = cA.rgb;
float cRough = cA.a;
// macro variation of the stone (large slow patches, a finer mottling, a warm/cool drift): no two tiles read alike
float cM = cFbm(cP.xz / 13. + cP.y / 29.), cM2 = cNoise(cP.xz / 3.3 + cP.y / 2.9 + 7.);
if (!cBand) cAlb *= mix(.82, 1.12, cM) * mix(.94, 1.05, cM2) * mix(vec3(1.03, .99, .94), vec3(.97, .99, 1.02), cFbm(cP.zx / 37. + 3.));
// gold (the glazed bands' gilding) is metal; the blue glaze a smooth dielectric (its roughness is in the map)
float cMx = max(cAlb.r, max(cAlb.g, cAlb.b)), cMn = min(cAlb.r, min(cAlb.g, cAlb.b));
float cMetal = cBand ? smoothstep(.74, .9, (cMx - cMn) / max(cMx, 1e-3)) * smoothstep(.05, .18, cAlb.r) * step(cAlb.b, cAlb.g) * step(cAlb.g, cAlb.r) : 0.;
// gilding is beaten leaf, not polish; glaze underfoot is worn matt
cRough = mix(cRough, max(cRough, .44), cMetal);
if (cBand) cRough = mix(cRough, max(cRough, .52), smoothstep(.6, .9, vCUp));
// water: algae and darkening at the line, glossy wet stone above it and down the spouts' streaks
float cWet = clamp(1. - smoothstep(-.4, 1.8, cP.y), 0., 1.) * (.8 + .4 * cM2);
#ifdef FALL_COUNT
cWet = max(cWet, cFallWet(cP) * .9);
#endif
cWet = clamp(cWet, 0., 1.);
float cAlg = (1. - smoothstep(.1, 1.2, cP.y)) * smoothstep(.38, .72, cFbm(cP.xz / 2.1 + vec2(cP.y * .7)));
cAlb = mix(cAlb, cAlb * vec3(.5, .62, .38), clamp(cAlg, 0., 1.) * .85);
cAlb *= mix(1., .56, cWet);
cRough = mix(cRough, .14, cWet * .85);
cMetal *= 1. - cWet;
vec3 cTn = cUnpack(cN, cNs);
cTn.xy *= 1. - .55 * cWet;
float cAO = mix(1., cTn.z * cTn.z * cTn.z * cTn.z, .55);
diffuseColor.rgb *= cAlb;
`;
  const ARCH_FRAG_NORMAL = /* glsl */`
mat3 cTs = cFrame(normal, -vViewPosition, cSuv), cTb = cFrame(normal, -vViewPosition, cBuv);
normal = normalize((cBand ? cTb : cTs) * normalize(cTn));
`;
  const AO = /* glsl */`
reflectedLight.indirectDiffuse *= cAO;
reflectedLight.indirectSpecular *= mix(1., cAO, .6);
`;

  // ---------------------------------------------------------------- rock: triplanar, blended by region
  const ROCK_FN = /* glsl */`
uniform sampler2DArray tRockA, tRockN;
// one layer by three projections (x: zy, y: xz, z: xy; each right-handed about its outward axis, so the rock never
// reads mirrored and its relief lights from the right side); weights bw; the normals blended UDN-style in stage space
void rockTri(vec3 p, vec3 dpx, vec3 dpy, vec3 n, vec3 bw, float L, out vec4 A, out vec3 N) {
  vec3 s = sign(n + 1e-5), acc = vec3(0.);
  float tw = 0.;
  A = vec4(0.);
  if (bw.x > .02) {
    vec2 uv = vec2(-p.z * s.x, p.y), dx = vec2(-dpx.z * s.x, dpx.y), dy = vec2(-dpy.z * s.x, dpy.y);
    vec3 t = cUnpack(textureGrad(tRockN, vec3(uv, L), dx, dy).xy, 1.);
    A += textureGrad(tRockA, vec3(uv, L), dx, dy) * bw.x; acc += vec3(n.x * t.z, n.y + t.y, n.z - s.x * t.x) * bw.x; tw += bw.x;
  }
  if (bw.y > .02) {
    vec2 uv = vec2(-p.x * s.y, p.z), dx = vec2(-dpx.x * s.y, dpx.z), dy = vec2(-dpy.x * s.y, dpy.z);
    vec3 t = cUnpack(textureGrad(tRockN, vec3(uv, L), dx, dy).xy, 1.);
    A += textureGrad(tRockA, vec3(uv, L), dx, dy) * bw.y; acc += vec3(n.x - s.y * t.x, n.y * t.z, n.z + t.y) * bw.y; tw += bw.y;
  }
  if (bw.z > .02) {
    vec2 uv = vec2(p.x * s.z, p.y), dx = vec2(dpx.x * s.z, dpx.y), dy = vec2(dpy.x * s.z, dpy.y);
    vec3 t = cUnpack(textureGrad(tRockN, vec3(uv, L), dx, dy).xy, 1.);
    A += textureGrad(tRockA, vec3(uv, L), dx, dy) * bw.z; acc += vec3(n.x + s.z * t.x, n.y + t.y, n.z * t.z) * bw.z; tw += bw.z;
  }
  A /= max(tw, 1e-4); N = normalize(acc + n * 1e-3);
}
vec3 rockWeights(vec3 n) { vec3 w = pow(abs(n), vec3(4.)); return w / (w.x + w.y + w.z); }
// a layer's mean colour and roughness (its last mip)
vec4 rockMean(float L) { return textureLod(tRockA, vec3(.5, .5, L), 12.); }
// the stage's rock at p (metres) with geometric normal n, by the pixel's footprint: near, the layer at its own scale
// mixed with itself 2.6 × larger; farther, the larger scale alone; far, the layers' mean colours (no tile can show).
// dpx, dpy: the screen derivatives of p, taken by the caller outside any branch
void rockAt(vec3 p, vec3 dpx, vec3 dpy, vec3 n, float wet, float decorate, out vec4 A, out vec3 N) {
  vec3 q = p + (vec3(cNoise(p.zy / 19.), cNoise(p.xz / 23. + 4.), cNoise(p.xy / 21. + 9.)) - .5) * 7.;   // warped: no grid
  vec3 bw = rockWeights(n);
  float fp = max(length(dpx), length(dpy)), fFine = smoothstep(.05, .2, fp), fMacro = smoothstep(.22, .75, fp);
  vec3 uvp = q / ROCK_TILE, uvm = uvp * .385 + vec3(11.3, 5.7, 3.1);
  dpx /= ROCK_TILE; dpy /= ROCK_TILE;
  float dark = smoothstep(.5, .66, cFbm(p.xz / 27. + p.y / 19. + 3.)), Lb = dark > .5 ? 1. : 0.;
  float up = smoothstep(.74, .93, n.y);
  float ivy = decorate * smoothstep(.56, .7, cFbm(p.xz / 13. + vec2(p.y / 9.))) * smoothstep(7., 16., p.y) * (1. - up) * (1. - wet);
  float ledge = up * (1. - wet) * mix(.22, .5, decorate);
  A = mix(rockMean(0.), rockMean(1.), dark); N = n;
  if (fMacro < .98) {
    vec4 Am; vec3 Nm;
    rockTri(uvm, dpx * .385, dpy * .385, n, bw, Lb, Am, Nm);
    if (fFine < .98) {
      vec4 Af; vec3 Nf;
      if (dark < .02 || dark > .98) rockTri(uvp, dpx, dpy, n, bw, Lb, Af, Nf);
      else {
        vec4 A1; vec3 N1;
        rockTri(uvp, dpx, dpy, n, bw, 0., Af, Nf); rockTri(uvp, dpx, dpy, n, bw, 1., A1, N1);
        Af = mix(Af, A1, dark); Nf = normalize(mix(Nf, N1, dark));
      }
      Am = mix(mix(Af, Am, .45), Am, fFine); Nm = normalize(mix(mix(Nf, Nm, .4), Nm, fFine));
    }
    A = mix(Am, A, fMacro); N = normalize(mix(Nm, n, fMacro));
  }
  // one overlay: wet moss, ledges (scree on the flats), ivy, in that order of precedence
  float w2 = wet, L2 = 2.;
  if (ledge > w2) { w2 = ledge; L2 = n.y > .95 ? 7. : 6.; }
  if (ivy > w2) { w2 = ivy; L2 = 3.; }
  if (w2 > .02) {
    vec4 A2 = rockMean(L2); vec3 N2 = n;
    if (fFine < .98) {
      vec4 Af; vec3 Nf; rockTri(uvp, dpx, dpy, n, bw, L2, Af, Nf);
      A2 = mix(Af, A2, fFine); N2 = normalize(mix(Nf, n, fFine));
    }
    float h0 = dot(A.rgb, vec3(.3, .55, .15)), h2 = dot(A2.rgb, vec3(.3, .55, .15));
    float t = clamp((w2 * 1.3 - .15) + (h2 - h0) * mix(.8, 0., fFine), 0., 1.);
    A = mix(A, A2, t); N = normalize(mix(N, N2, t));
  }
  A.rgb *= mix(.84, 1.12, cFbm(p.xz / 41. + p.y / 33.)) * mix(.93, 1.06, cNoise(p.xz / 9. - p.y / 7.));
}
`;
  const ROCK_VERT_PARS = /* glsl */`
attribute vec4 clad;
varying vec3 vRPos, vRNrm;
varying vec4 vRClad;
`;
  const ROCK_VERT = /* glsl */`
vRPos = position; vRNrm = normal; vRClad = clad;
`;
  const ROCK_FRAG_PARS = /* glsl */`
varying vec3 vRPos, vRNrm;
varying vec4 vRClad;
`;
  const ROCK_FRAG_MAP = /* glsl */`
vec3 rP = vRPos, rN0 = normalize(vRNrm);
float rWet = clamp(1. - smoothstep(.4, 3.6, rP.y), 0., 1.);
#ifdef FALL_COUNT
rWet = max(rWet, cFallWet(rP));
#endif
vec4 rA; vec3 rNW;
rockAt(rP, dFdx(rP), dFdy(rP), rN0, rWet, 1., rA, rNW);
vec3 rNV = normalize(mat3(viewMatrix) * rNW);
// the relief panels: the carved relief over the panel, feathered into the rock at its frame
float rRel = 0.;
vec2 rDuv = vRClad.xy;
if (vRClad.y > -.5) {
  vec2 e = min(rDuv, 1. - rDuv);
  rRel = smoothstep(0., .06, min(e.x, e.y));
}
vec2 rDdx = dFdx(rDuv), rDdy = dFdy(rDuv);
mat3 rTb = cFrame(normalize(vNormal), -vViewPosition, rDuv);
if (rRel > 0.) {
  vec4 a = textureGrad(tRockA, vec3(clamp(rDuv, 0., 1.), 5.), rDdx, rDdy);
  vec3 t = cUnpack(textureGrad(tRockN, vec3(clamp(rDuv, 0., 1.), 5.), rDdx, rDdy).xy, 1.2);
  rA = mix(rA, a, rRel);
  rNV = normalize(mix(rNV, rTb * t, rRel));
}
float rRough = mix(rA.a, .18, rWet * .8);
vec3 rAlb = rA.rgb * mix(1., .6, rWet);
float rAO = mix(1., pow(max(dot(rNV, normalize(vNormal)), 0.), 3.), .5);
diffuseColor.rgb *= rAlb;
`;
  const ROCK_FRAG_NORMAL = /* glsl */`
normal = rNV;
`;
  const ROCK_AO = /* glsl */`
reflectedLight.indirectDiffuse *= rAO;
reflectedLight.indirectSpecular *= mix(1., rAO, .6);
`;
  // ---------------------------------------------------------------- terrain: Lambert, the rock where rockw asks
  const TER_VERT_PARS = /* glsl */`
attribute float rockw;
varying float vRockW;
varying vec3 vTPos, vTNrm;
`;
  const TER_VERT = /* glsl */`
vRockW = rockw; vTPos = position; vTNrm = normal;
`;
  const TER_FRAG_PARS = /* glsl */`
varying float vRockW;
varying vec3 vTPos, vTNrm;
`;
  const TER_FRAG_COLOR = /* glsl */`
vec3 tNW = normalize(vTNrm), tDx = dFdx(vTPos), tDy = dFdy(vTPos);
float tW = 0.;
if (vRockW > .01) {
  vec4 tA; vec3 tN;
  rockAt(vTPos, tDx, tDy, tNW, clamp(1. - smoothstep(.4, 3.6, vTPos.y), 0., 1.), 0., tA, tN);
  float h = dot(tA.rgb, vec3(.3, .55, .15));
  tW = clamp(vRockW * 1.25 - .1 + (h - .3) * .8, 0., 1.);
  diffuseColor.rgb = mix(diffuseColor.rgb, tA.rgb * TERRAIN_TONE, tW);
  tNW = normalize(mix(tNW, tN, tW));
}
`;
  const TER_FRAG_NORMAL = /* glsl */`
#include <normal_fragment_maps>
if (tW > 0.) normal = normalize(mix(normal, normalize(mat3(viewMatrix) * tNW), tW));
`;

  // ============================================================================ materials
  const glslFloat = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
  function fallUniform(T, falls) {
    return (falls || []).slice(0, 16).map(f => new T.Vector4(f.x, f.z, Math.max(.3, f.width / 2), f.top));
  }
  function materials(T, kit, opts = {}) {
    const tile = (opts.tile && opts.tile.length === 10) ? opts.tile : [4, 2.6, 2.8, 3.6, 3, 2.4, 1, 1, 1.2, 1];
    const archFalls = fallUniform(T, opts.archFalls), rockFalls = fallUniform(T, opts.rockFalls);
    const rockTile = opts.rockTile || 6;
    const shared = {
      tStoneA: { value: kit.stone.alb }, tStoneN: { value: kit.stone.nrm }, tBandA: { value: kit.band.alb }, tBandN: { value: kit.band.nrm },
      tMedA: { value: kit.medallion.alb }, tMedN: { value: kit.medallion.nrm }, tRockA: { value: kit.rock.alb }, tRockN: { value: kit.rock.nrm },
      uNormalScale: { value: new T.Vector3(1, 1.15, .9) }
    };
    const defines = (m, falls, extra) => Object.assign({}, m.defines, falls.length ? { FALL_COUNT: falls.length } : {}, extra || {});

    const arch = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, name: 'ABZU_A1_Cladding' });
    arch.envMapIntensity = opts.archEnv ?? 1;
    arch.defines = defines(arch, archFalls);
    arch.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, shared, archFalls.length ? { uFalls: { value: archFalls } } : {});
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + ARCH_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ARCH_VERT);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + NOISE + (archFalls.length ? FALLS : '') + ARCH_FRAG_PARS.replace('TILES', tile.map(glslFloat).join(', ')))
        .replace('#include <map_fragment>', ARCH_FRAG_MAP)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(cRough, .06, 1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal * .78;')
        .replace('#include <normal_fragment_maps>', ARCH_FRAG_NORMAL)
        .replace('#include <aomap_fragment>', AO);
    };
    arch.customProgramCacheKey = () => 'abzu-a1-arch-' + archFalls.length;

    const rock = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, name: 'ABZU_A1_Rock' });
    rock.envMapIntensity = opts.rockEnv ?? .9;
    rock.defines = defines(rock, rockFalls, { ROCK_TILE: glslFloat(rockTile) });
    rock.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, shared, rockFalls.length ? { uFalls: { value: rockFalls } } : {});
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + ROCK_VERT_PARS)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + ROCK_VERT);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + NOISE + (rockFalls.length ? FALLS : '') + ROCK_FN + ROCK_FRAG_PARS)
        .replace('#include <map_fragment>', ROCK_FRAG_MAP)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rRough, .08, 1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.;')
        .replace('#include <normal_fragment_maps>', ROCK_FRAG_NORMAL)
        .replace('#include <aomap_fragment>', ROCK_AO);
    };
    rock.customProgramCacheKey = () => 'abzu-a1-rock-' + rockFalls.length;

    // the terrain: a copy of the stage's Lambert terrain material, patched
    function terrain(base) {
      const m = base.clone(); m.name = (base.name || 'Terrain') + '_A1Rock';
      const tone = opts.terrainTone || [1, 1, 1];
      m.defines = Object.assign({}, m.defines, { ROCK_TILE: glslFloat(rockTile) });
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { tRockA: shared.tRockA, tRockN: shared.tRockN });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + TER_VERT_PARS)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + TER_VERT);
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\n' + NOISE + ROCK_FN + TER_FRAG_PARS)
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + TER_FRAG_COLOR.replace('TERRAIN_TONE', 'vec3(' + tone.map(glslFloat).join(', ') + ')'))
          .replace('#include <normal_fragment_maps>', TER_FRAG_NORMAL);
      };
      m.customProgramCacheKey = () => 'abzu-a1-terrain';
      m.uniforms = { tRockA: shared.tRockA, tRockN: shared.tRockN };
      return m;
    }
    // three reads `uniforms` only on shader materials; here it lets process-memory.js see the arrays as live (its
    // estimate, its null-upload guard, and the orphan purge, which would otherwise dispose them on a chapter change)
    arch.uniforms = rock.uniforms = shared;
    return { arch, rock, terrain, uniforms: shared };
  }

  const api = { load, materials, MANIFEST, DIR, ORDER };
  root.SinAbzuArrivalCladding = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
