/* Abzu A1 — the forest floor.
   ---------------------------------------------------------------------------------------------------------------
   Six ground surfaces, blended by what the stage already knows about the land, not by random patches:

     layer 0  fallen leaves and litter     under the ancients and the forest core (canopy shade)
     layer 1  compacted soil               the path centres, the clearings' through-lines
     layer 2  stony soil and gravel        steep ground, the heights, the cliff skirts
     layer 3  earth with moss and seedlings the transition band between path and growth
     layer 4  dark damp soil               the banks, the moisture of the shore
     layer 5  green moss cover             flat damp ground, the roots, the rocks' feet

   The weights come from the stage's grid (paint, wet, slope, zone, reserved, walk) plus a canopy shade
   field the forest hands over once its trees stand. They are written into two 2 m RGBA splat maps — the
   relief's own grid, so nothing is resampled — and read by a MeshStandardMaterial that keeps three's
   lighting, fog, shadows and tone mapping.

   Cost on the phone: 6 albedo samples (one 2D array), 1 normal/roughness sample (the dominant layer),
   2 splat samples, 1 macro variation sample. No triplanar triple sampling; the cliffs carry their own
   scanned materials, and the barrier band's steep ground is covered by them. Colour is sRGB, the NRH
   array is linear data, world-space UVs keep the scale honest at every distance.

   Classic script; reads window.THREE only inside create(). */
(function (root) {
  'use strict';
  const PAINT = { natural: 0, dirt: 1, paving: 2, sand: 3, lush: 4, mud: 5, rock: 6, clearing: 7 };
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
  function noise(x, z) {
    const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  }
  const fbm = (x, z) => noise(x, z) * .55 + noise(x * 2.07 + 11, z * 2.07 - 7) * .28 + noise(x * 4.3 - 3, z * 4.3 + 5) * .17;

  // the six layers, in the array's own order; tile = metres covered by one repeat of the picture
  const LAYERS = [
    { key: 'litter', tile: 1.9 },
    { key: 'soil', tile: 2.4 },
    { key: 'gravel', tile: 2.0 },
    { key: 'mossyEarth', tile: 2.6 },
    { key: 'wetSoil', tile: 2.2 },
    { key: 'moss', tile: 3.0 }
  ];

  /* The splat maps: layer weights over the relief grid, texel for texel.
     grid: the stage's built grid (h, paint, wet, walk, zone, reserved, nx, nz, cell).
     opts.paths: the walk polylines (for the path's soft shoulder); opts.canopy: Float32Array (0..1 shade);
     opts.footprints: architecture rectangles to keep bare of moss. */
  function splatMaps(grid, world, opts) {
    const nx = grid.nx, nz = grid.nz, N = nx * nz, cell = grid.cell;
    const a = new Uint8Array(N * 4), b = new Uint8Array(N * 4);
    const canopy = opts.canopy || null, paths = opts.paths || [];
    const pathDist = (x, z) => {
      let best = 1e9;
      for (const path of paths) {
        const pts = path.pts || path, half = (path.width || pts.width || 0) / 2;
        for (let s = 0; s + 1 < pts.length; s++) {
          const [ax, az] = pts[s], [bx, bz] = pts[s + 1], ex = bx - ax, ez = bz - az;
          const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
          const d = Math.hypot(x - ax - ex * t, z - az - ez * t) - half;
          if (d < best) best = d;
        }
      }
      return best;
    };
    const W = new Float32Array(6);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = world.minX + i * cell, z = world.minZ + j * cell;
      const h = grid.h[k], paint = grid.paint[k], wet = grid.wet[k];
      // slope from the neighbouring samples (the grid's own height field)
      const il = Math.max(0, i - 1), ir = Math.min(nx - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(nz - 1, j + 1);
      const gx = (grid.h[j * nx + ir] - grid.h[j * nx + il]) / ((ir - il) * cell);
      const gz = (grid.h[jr * nx + i] - grid.h[jl * nx + i]) / ((jr - jl) * cell);
      const slope = Math.hypot(gx, gz);
      const n1 = fbm(x / 11, z / 11), n2 = noise(x / 3.1 + 40, z / 3.1 - 20);
      const shade = canopy ? canopy[k] : 0;
      const dPath = paint === PAINT.dirt || paint === PAINT.paving ? 0 : Math.min(40, pathDist(x, z));
      const pocket = sstep(18, 3, wet);                       // near the water
      const bank = pocket * (1 - sstep(0, 1.6, wet));          // the wet strip itself

      // start from a natural forest floor: litter in shade, moss where it is flat and damp
      W[0] = .18 + .40 * shade + .12 * n1;
      W[1] = .10 + .55 * sstep(6, 0.4, dPath) + .18 * (1 - shade);
      W[2] = 1.55 * sstep(.30, .78, slope);
      W[3] = .22 + .30 * (1 - Math.abs(shade - .5) * 2) * n1;
      W[4] = .12 + 1.25 * bank + .45 * pocket;
      W[5] = .16 + .55 * sstep(.55, .12, slope) * sstep(.1, .8, n2) + .45 * shade * (1 - pocket);

      // the authored paints correct the natural reading
      if (paint === PAINT.dirt) { W[1] += 1.5; W[0] *= .5; W[5] *= .35; W[2] *= .4; }
      else if (paint === PAINT.paving || paint === PAINT.clearing) { W[1] += .7; W[2] += .5; W[5] *= .3; W[0] *= .8; }
      else if (paint === PAINT.mud) { W[4] += 1.7; W[5] += .3; W[2] *= .3; }
      else if (paint === PAINT.rock) { W[2] += 1.4; W[5] *= .4; W[3] *= .5; }
      else if (paint === PAINT.sand) { W[1] += .5; W[2] += .6; W[4] += .4; }
      if (grid.zone[k] === 0 || grid.zone[k] === 8) { W[2] += 1.6 * sstep(.2, .6, slope); W[5] *= .5; }   // outside the regions: bare rock
      if (grid.reserved[k]) { W[1] += .6; W[0] *= .7; W[5] *= .7; }                                          // architecture: no litter inside a wall
      if (h < -.4) { W[1] = 0; W[0] = 0; W[3] = 0; W[5] = 0; W[4] = 1; }                                     // the lake bed

      let sum = 0;
      for (let q = 0; q < 6; q++) { W[q] = Math.max(0, W[q]); sum += W[q]; }
      if (sum <= 1e-6) { W[1] = 1; sum = 1; }
      // keep the six weights in two RGBA texels: 0..3 in A, 4 and 5 in B's red/green
      const s = 255 / sum;
      a[k * 4] = Math.round(W[0] * s); a[k * 4 + 1] = Math.round(W[1] * s);
      a[k * 4 + 2] = Math.round(W[2] * s); a[k * 4 + 3] = Math.round(W[3] * s);
      b[k * 4] = Math.round(W[4] * s); b[k * 4 + 1] = Math.round(W[5] * s);
      b[k * 4 + 2] = Math.round(clamp(shade, 0, 1) * 255);      // canopy shade (the shader darkens under it)
      b[k * 4 + 3] = Math.round(clamp(n1, 0, 1) * 255);         // macro variation
    }
    return { a, b, nx, nz };
  }

  function create(T, cfg) {
    const { albedo, nrh, splats, world, cell, renderer } = cfg;
    const blankArray = new T.DataArrayTexture(new Uint8Array([128, 128, 255, 0]), 1, 1, 1);
    const mkSplat = data => {
      const t = new T.DataTexture(data, splats.nx, splats.nz, T.RGBAFormat, T.UnsignedByteType);
      t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter;
      t.wrapS = t.wrapT = T.ClampToEdgeWrapping; t.generateMipmaps = true;
      t.colorSpace = T.NoColorSpace; t.needsUpdate = true; t.flipY = false;
      if (renderer) t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    const splatA = mkSplat(splats.a), splatB = mkSplat(splats.b);
    const uniforms = {
      a1Alb: { value: albedo || blankArray }, a1Nrh: { value: nrh || blankArray },
      a1SplatA: { value: splatA }, a1SplatB: { value: splatB },
      a1Rect: { value: new T.Vector4(world.minX, world.minZ, cell || 2, 0) },
      a1Grid: { value: new T.Vector2(splats.nx, splats.nz) },
      a1Tiles: { value: LAYERS.map(l => l.tile) },
      a1Means: { value: (cfg.means || LAYERS.map(() => [.2, .17, .12])).map(c => new T.Vector3(c[0], c[1], c[2])) },
      a1Time: { value: 0 },
      a1On: { value: albedo ? 1 : 0 },
      a1Far: { value: cfg.far === undefined ? 210 : cfg.far }
    };
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, name: 'ABZU_A1_Ground' });
    m.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vA1Local;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA1Local = transformed;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          precision highp sampler2DArray;
          varying vec3 vA1Local;
          uniform sampler2DArray a1Alb; uniform sampler2DArray a1Nrh;
          uniform sampler2D a1SplatA, a1SplatB;
          uniform vec4 a1Rect; uniform vec2 a1Grid; uniform float a1Tiles[6]; uniform vec3 a1Means[6];
          uniform float a1Time, a1On, a1Far;
          float a1Hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          vec4 a1Splat(vec2 uv) { return texture2D(a1SplatA, uv); }
        `)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float a1Rough = roughness;
          vec3 a1Macro = vec3(1.0);
          if (a1On > .5) {
            vec2 sc = (vA1Local.xz - a1Rect.xy) / (a1Rect.z * (a1Grid - 1.0));
            vec4 sA = texture2D(a1SplatA, sc);
            vec4 sB = texture2D(a1SplatB, sc);
            float w[6];
            w[0] = sA.r; w[1] = sA.g; w[2] = sA.b; w[3] = sA.a; w[4] = sB.r; w[5] = sB.g;
            float sum = w[0] + w[1] + w[2] + w[3] + w[4] + w[5];
            sum = max(sum, 1e-4);
            // macro variation: one large, slow field breaks the repeat of every layer at once
            float macro = sB.a * .7 + .3 * a1Hash(floor(vA1Local.xz * .07));
            vec3 col = vec3(0.0);
            for (int i = 0; i < 6; i++) {
              float wgt = w[i] / sum;
              if (wgt < .02) continue;
              float tile = a1Tiles[i] * (.86 + .28 * macro);
              vec3 uv = vec3(vA1Local.xz / tile, float(i));
              vec3 s = texture(a1Alb, uv).rgb;
              // second, offset lookup on the two strongest layers only: no visible grid, no 12 samples
              col += s * wgt;
            }
            // distance: fade the detail into the measured mean colour (no shimmer, no tiling at range)
            float far = smoothstep(a1Far * .55, a1Far, length(vViewPosition));
            vec3 mean = a1Means[0] * w[0] + a1Means[1] * w[1] + a1Means[2] * w[2] + a1Means[3] * w[3] + a1Means[4] * w[4] + a1Means[5] * w[5];
            mean /= sum;
            col = mix(col, mean * 1.05, far);
            // canopy shade and the ground's own dampness
            float shade = sB.b;
            col *= (1.0 - .22 * shade) * (.92 + .16 * macro);
            diffuseColor.rgb = col * mix(vec3(1.0), vColor.rgb * 1.06, .30);
            // dominant layer's normal and roughness
            int dom = 0; float best = w[0];
            for (int i = 1; i < 6; i++) { if (w[i] > best) { best = w[i]; dom = i; } }
            vec4 nrh = texture(a1Nrh, vec3(vA1Local.xz / (a1Tiles[dom] * 1.0), float(dom)));
            a1Macro = vec3(nrh.xy, nrh.z);
            a1Rough = mix(.88, nrh.z, .55);
          }
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = a1Rough;')
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          if (a1On > .5 && a1Macro.x != 1.0) {
            // world-space bump from the dominant layer: the ground is up-facing, so an XZ basis is honest
            vec2 slope = (a1Macro.xy * 2.0 - 1.0) * .9;
            vec3 wp = normalize(vec3(slope.x, 1.0, slope.y));
            vec3 bump = normalize(normal + (viewMatrix * vec4(wp - vec3(0.0, 1.0, 0.0), 0.0)).xyz);
            normal = normalize(mix(normal, bump, .65));
            nonPerturbedNormal = normal;
          }
        `);
    };
    m.customProgramCacheKey = () => 'abzu-a1-ground-1';
    m.userData.uniforms = uniforms;
    m.userData.setCanopy = data => {                     // the forest's shade, after its trees are placed
      for (let k = 0; k < splats.nx * splats.nz; k++) splats.b[k * 4 + 2] = Math.round(clamp(data[k], 0, 1) * 255);
      splatB.needsUpdate = true;
    };
    m.userData.setTime = t => { uniforms.a1Time.value = t; };
    m.userData.disposeOwn = () => { splatA.dispose(); splatB.dispose(); blankArray.dispose(); };
    return m;
  }

  root.SinAbzuA1Ground = { LAYERS, PAINT, splatMaps, create };
  if (typeof module === 'object' && module.exports) module.exports = root.SinAbzuA1Ground;
})(typeof window !== 'undefined' ? window : globalThis);
