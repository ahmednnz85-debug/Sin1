'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../abzu-arrival-cladding.js');

// Test the material wiring without a GPU. Actual fragment rendering is covered by
// the low-tier game capture; no engine dependency is needed for this quick check.
const T = {
  Vector3: class { constructor(...values) { this.values = values; } },
  Vector4: class { constructor(...values) { this.values = values; } },
  MeshStandardMaterial: class { constructor(values) { Object.assign(this, values); } }
};
const textureSet = () => ({ alb: {}, nrm: {} });
const materials = (ground = true) => {
  const kit = Object.fromEntries(['stone', 'band', 'medallion', 'rock'].map(k => [k, textureSet()]));
  if (ground) kit.ground = textureSet();
  const base = { name: 'Terrain', clone: () => ({ userData: {} }) };
  return { kit, materials: C.materials(T, kit), base };
};
function inject(m) {
  const shader = { uniforms: {},
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: ['#include <common>', '#include <map_fragment>', '#include <color_fragment>', '#include <normal_fragment_maps>'].join('\n')
  };
  m.onBeforeCompile(shader);
  return shader;
}

test('M1 cliff keeps the original triplanar rock atlas with bounded grazing-angle filter', () => {
  const { kit, materials: m } = materials();
  const s = inject(m.rock);
  assert.equal(s.uniforms.tRockA.value, kit.rock.alb);
  assert.equal(s.uniforms.tRockN.value, kit.rock.nrm);
  assert.ok(!('tGroundA' in s.uniforms), 'sixth ground layer must never paint the cliff');
  assert.match(s.fragmentShader, /float fp = rockDetailFootprint\(dpx, dpy\)/);
  assert.match(s.fragmentShader, /return max\(minor, major \* \.25\)/);
  assert.match(s.fragmentShader, /rockTri\(uvm/);
  assert.doesNotMatch(s.fragmentShader, /M1_GRASS_PATCHES|m1CliffGrass/);
});

test('original six terrain layers still use the processed ground atlas; rock overlays stay independent', () => {
  const { kit, materials: m, base } = materials();
  const s = inject(m.terrain(base));
  assert.equal(s.uniforms.tGroundA.value, kit.ground.alb);
  assert.equal(s.uniforms.tGroundN.value, kit.ground.nrm);
  assert.equal(s.uniforms.tRockA.value, kit.rock.alb);
  assert.match(s.fragmentShader, /const float G_TILE\[6\]/);
  assert.match(s.fragmentShader, /rockAt\(vTPos/);
  assert.doesNotMatch(s.fragmentShader, /M1_GRASS_PATCHES|m1CliffGrass/);
  const without = materials(false);
  assert.ok(!('tGroundA' in inject(without.materials.terrain(without.base)).uniforms));
});
