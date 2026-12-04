'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../irkalla-world.js');
const U5 = require('../irkalla-u5.js');
const root = path.join(__dirname,'..');
function glb(file) {
  const data=fs.readFileSync(path.join(root,file));
  return JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
}

test('U5 streams one gate per pack, retaining all authored hinge tracks and shared KTX2 materials', () => {
  const original=glb('assets/البوابات السبعة.glb');
  const materials=glb('assets/irkalla/u5/materials.glb'), horizon=glb('assets/irkalla/u5/horizon.glb');
  assert.equal(horizon.scenes[0].nodes.length,I.PLAN.landmarks.gates.length);
  assert.equal(horizon.animations?.length || 0,0);
  assert.ok(materials.extensionsUsed.includes('KHR_texture_basisu'));
  for (const g of I.PLAN.landmarks.gates) {
    const pack=glb('assets/irkalla/u5/gate-'+g.index+'.glb');
    const prefix='Gate_0'+g.index+'_';
    assert.equal(pack.scenes[0].nodes.length,1);
    assert.equal(pack.images?.length || 0,0);
    assert.ok(pack.extensionsUsed.includes('EXT_meshopt_compression'));
    const keys=(doc,a)=>a.channels.map(c=>[doc.nodes[c.target.node].name,c.target.path,doc.accessors[a.samplers[c.sampler].input].count]);
    const expected=original.animations.filter(a=>a.name.startsWith(prefix));
    assert.equal(expected.length,4);
    for (const a of expected) {
      const clip=pack.animations.find(c=>c.name===a.name);
      assert.ok(clip,a.name);
      assert.deepEqual(keys(pack,clip),keys(original,a));
      assert.equal(new Set(clip.channels.map(c=>c.target.node)).size,2);
    }
    assert.ok(U5.dimensions(g.index).opening>3.7);
    assert.deepEqual([g.x,g.y,g.z],I.ANCHOR[g.id]);
  }
});

test('U5 excludes imported river rock footprints from the gates without claiming the Hubur moorings', () => {
  const exclude=U5.exclusions(I);
  for (const g of I.PLAN.landmarks.gates) assert.equal(exclude(g.x,g.z),true,g.id);
  for (const m of I.PLAN.landmarks.moorings) assert.equal(exclude(...m.shore),false,m.id);
});
