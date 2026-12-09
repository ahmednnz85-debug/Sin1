'use strict';
const { afterEach, before, test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
require('../irkalla-water.js');
require('../process-memory.js');
const W = globalThis.SinIrkallaWater;
let T;
before(async () => { T = process.env.THREE_DIR ? await import(pathToFileURL(path.resolve(process.env.THREE_DIR, 'build/three.module.js'))) : await import(pathToFileURL(path.resolve(__dirname, '..', 'vendor/three/build/three.module.js'))); });

afterEach(() => { delete globalThis.SinGfx; delete globalThis.SinDevice; });
function make(tier, palette = 'abzu') {
  const profile = { tier, avgMs: 16 };
  globalThis.SinGfx = { status: () => profile };
  globalThis.SinDevice = { isMobile: () => true };
  const renderer = {
    extensions: { has: () => false }, frames: 0, target: null, w: 960, h: 480,
    getRenderTarget() { return this.target; },
    getDrawingBufferSize(v) { return v.set(this.w, this.h); },
    copyFramebufferToTexture() { this.frames++; }
  };
  const node = new T.Group();
  const water = W.create(T, { renderer, rootNode: node, palette });
  return { water, renderer, profile, node };
}

test('Abzu gets bounded same-frame framebuffer refraction, releasing its texture on slow phones, resize or disposal', () => {
  const { water, renderer, profile, node } = make('high');
  try {
    assert.ok('WATER_ABZU_REFRACTION' in water.material.defines);
    water.mesh.onBeforeRender(renderer, {}, {});
    assert.equal(renderer.frames, 1);
    assert.equal(water.stats.refractionBytes, 960 * 480 * 4);
    assert.equal(water.uniforms.uAbzuOpaqueOn.value, 1);
    const tex = water.uniforms.uAbzuOpaque.value;
    assert.equal(tex.userData.sinKeepCpu, true, 'process-memory must preserve the descriptor; it has no CPU pixels');
    renderer.initTexture = () => {};
    renderer.properties = { get: t => t === tex ? { __webglTexture: true } : null };
    node.add(water.mesh);
    globalThis.SinProcessMemory.releaseCpuFromObject(node, renderer, { upload: false });
    assert.deepEqual([tex.image.width, tex.image.height], [960, 480]);
    renderer.target = {};
    water.mesh.onBeforeRender(renderer, {}, {});
    assert.equal(renderer.frames, 1, 'not rendered into a reflection or another offscreen pass');
    assert.equal(water.uniforms.uAbzuOpaqueOn.value, 0, 'never reuse a stale capture');
    renderer.target = null;
    let disposed = false;
    tex.addEventListener('dispose', () => disposed = true);
    profile.avgMs = 30;
    water.mesh.onBeforeRender(renderer, {}, {});
    assert.equal(water.stats.refractionBytes, 0);
    assert.equal(disposed, true);
    profile.avgMs = 15;
    renderer.w = renderer.h = 2048;
    water.mesh.onBeforeRender(renderer, {}, {});
    assert.equal(renderer.frames, 1, 'never copy over 5 MiB');
  } finally { water.dispose(); }
});

test('Abzu low and the original Hubur never allocate an opaque copy', () => {
  for (const [tier, palette] of [['low', 'abzu'], ['high', 'hubur']]) {
    const { water, renderer } = make(tier, palette);
    try {
      assert.ok(!('WATER_ABZU_REFRACTION' in water.material.defines));
      water.mesh.onBeforeRender(renderer, {}, {});
      assert.equal(renderer.frames, 0);
      assert.equal(water.material.depthWrite, false);
      assert.equal(water.material.transparent, true);
      if (palette === 'hubur') {
        assert.ok(!('WATER_ABZU' in water.material.defines));
        assert.equal(water.addSubmergedCaustics, undefined);
        assert.equal(water.stats.refractionCopies, undefined);
      }
    } finally { water.dispose(); }
  }
});

test('caustics preserve terrain shader hooks, world sea level and instanced sampling; opt-in is idempotent', () => {
  const { water, node } = make('low');
  try {
    node.position.y = 3.75;
    const material = new T.MeshLambertMaterial();
    let calls = 0;
    material.customProgramCacheKey = () => 'existing-rock-mapping';
    material.onBeforeCompile = sh => { calls++; sh.uniforms.original = { value: 1 }; };
    assert.equal(water.addSubmergedCaustics(material), material);
    const installed = material.onBeforeCompile;
    water.addSubmergedCaustics(material);
    assert.equal(material.onBeforeCompile, installed);
    water.frame(.12);
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\n#include <project_vertex>',
      fragmentShader: '#include <common>\n#include <normal_fragment_begin>'
    };
    material.onBeforeCompile(shader);
    assert.equal(calls, 1);
    assert.equal(shader.uniforms.uAbzuSea.value, 3.75);
    assert.equal(shader.uniforms.uAbzuCausticTime.value, .12);
    assert.equal(shader.uniforms.original.value, 1);
    assert.match(material.customProgramCacheKey(), /^existing-rock-mapping/);
    assert.match(shader.vertexShader, /instanceMatrix/);
    assert.match(shader.fragmentShader, /uAbzuSea - vAbzuCausticWorld/);
  } finally { water.dispose(); }
});
