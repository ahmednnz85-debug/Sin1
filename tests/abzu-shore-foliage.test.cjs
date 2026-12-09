'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { plan, FILE, mount } = require('../abzu-shore-foliage');

test('Shore vegetation comes from the pictured parts without the white backing', () => {
  const raw = fs.readFileSync(path.resolve(__dirname,'..',FILE));
  assert.equal(raw.length, raw.readUInt32LE(8));
  assert(raw.length < 1000000);
  const jsonLength = raw.readUInt32LE(12);
  const gltf = JSON.parse(raw.toString('utf8', 20, 20 + jsonLength));
  assert.match(gltf.extras.source, /bush__ivy_pack_lowpoly\.glb/);
  assert.deepEqual(gltf.nodes.map(n => n.name), [
    'ShoreIvyMat', 'ShoreIvyBranch', 'ShoreIvyStrand', 'ShoreHosta', 'ShoreFernA', 'ShoreFernB']);
  assert(gltf.nodes.every(n => !/wall/i.test(n.name)));
  assert.equal(gltf.materials[0].alphaMode, 'MASK');
  assert(gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION].count > 1800);
  for (const m of gltf.meshes.slice(3)) {
    assert.equal(gltf.accessors[m.primitives[0].attributes.POSITION].min[1], 0);
  }
});

test('Shore foliage accepts targeted cliff patches and rooted ledges only', () => {
  const project = (x, y, z) => [x, y, z];
  const base = { kind: 'ivy', y: 4, x: 10, z: 11, project };
  const patches = [
    base, { ...base, x: 10.26 }, { ...base, y: 5.5 }, { ...base, y: .1 }, { ...base, project: null },
    { x: 15, z: 7, kind: 'shrub', variant: -1 },
    { x: 20, z: 7, kind: 'shrub', surface: x => x < 20 ? 3 : 4 },
    { x: 27, z: 7, kind: 'shrub' },
    { x: 35, z: 7, kind: 'shrub', surface: () => -.3 }
  ];
  const planted = plan({ patches, surface: () => 2, blocked: x => x > 24 && x < 30 });
  assert.deepEqual(planted.map(x => [x.kind,x.y]), [['ivy',4],['ivy',5.5],['shrub',2]]);
  assert.equal(planted[2].variant, 2);
  assert.equal(planted[0].project, project);
  assert.equal(plan({ patches: Array.from({length:140},(_,i) => ({x:i * 2,z:0})), surface:()=>1 }).length, 108);
});

test('Runtime follows cliff surfaces, rejects disconnected or blocked leaves, and releases geometry',
  {skip: !process.env.THREE_MODULE_PATH}, async () => {
    const T = await import(process.env.THREE_MODULE_PATH);
    function fixture() {
      const scene = new T.Scene();
      const geo = new T.BufferGeometry();
      // Copies share one mesh geometry/material as the asset does with its atlas.
      geo.setAttribute('position', new T.Float32BufferAttribute([
        -.3, 0, 0, .3, 0, .02, 0, .4, .02,
        -.3, 0, 0, .3, 0, .02, 0, .4, .02], 3));
      geo.setAttribute('uv', new T.Float32BufferAttribute([0,0,1,0,.5,1,0,0,1,0,.5,1], 2));
      const texture = new T.Texture();
      const mat = new T.MeshStandardMaterial({ map: texture });
      for (const name of ['ShoreIvyMat','ShoreHosta']) {
        const mesh = new T.Mesh(geo, mat);
        mesh.name = name;
        scene.add(mesh);
      }
      return { scene, texture };
    }
    const gltf = fixture();
    let released = 0;
    gltf.texture.addEventListener('dispose', () => released++);
    const planting = plan({ surface: () => 2, patches: [
      { kind:'shrub', variant:0, width:1, x:6, z:4 },
      { kind:'ivy', x:12, z:73, y:4, width:1, yaw:0, project:(x,y,z)=>[x,y,z+.6] }
    ] });
    // Keep the test target independent of the location-hash's visual variant.
    planting[1].strand = false;
    const out = await mount(T, { planting, gltf, mobile:true });
    assert.equal(out.stats.shrubs, 1);
    assert.equal(out.stats.ivy, 1);
    const pos = out.group.children[0].geometry.getAttribute('position');
    assert(Array.from({length:pos.count}, (_,i) => pos.getZ(i)).some(z => z > 73.6 && z < 73.85));
    out.update(1500,1500);
    assert.equal(out.stats.visible,0);
    out.dispose();
    out.dispose();
    assert.equal(released,1);
    const miss = await mount(T, { planting:[{...planting[1],project:()=>null}], gltf:fixture() });
    assert.equal(miss.stats.ivy,0);
    assert.equal(miss.stats.triangles,0);
    miss.dispose();
  });
