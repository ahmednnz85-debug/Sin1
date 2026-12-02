#!/usr/bin/env node
'use strict';
// NODE_PATH=<gltf-transform and meshoptimizer> node tools/irkalla-u2/build-boat.cjs
// The source GLB stores both objects in one primitive. Separate its connected
// surface islands, preserving the UVs and the shared original material.
const path = require('node:path');
const { NodeIO } = require('@gltf-transform/core');
const { prune, simplifyPrimitive, weld } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const root = path.resolve(__dirname, '../..');

async function build() {
  const io = new NodeIO();
  const doc = await io.read(path.join(root, 'assets/قارب ومجداف.glb'));
  const scene = doc.getRoot().listScenes()[0], node = doc.getRoot().listNodes().find(n => n.getMesh());
  const mesh = node.getMesh(), source = mesh.listPrimitives()[0];
  const positions = source.getAttribute('POSITION').getArray(), indices = source.getIndices().getArray();
  const parents = new Uint32Array(positions.length / 3).map((_, i) => i), vertices = new Map();
  function find(i) {
    while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; }
    return i;
  }
  function join(a, b) { parents[find(a)] = find(b); }
  for (let i = 0; i < parents.length; i++) {
    const p = Array.from(positions.subarray(i * 3, i * 3 + 3), x => Math.round(x * 100000)).join(',');
    if (vertices.has(p)) join(i, vertices.get(p));
    else vertices.set(p, i);
  }
  for (let i = 0; i < indices.length; i += 3) { join(indices[i], indices[i + 1]); join(indices[i], indices[i + 2]); }
  const islands = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const key = find(indices[i]);
    if (!islands.has(key)) islands.set(key, []);
    islands.get(key).push(indices[i], indices[i + 1], indices[i + 2]);
  }
  const parts = [...islands.values()].sort((a, b) => b.length - a.length);
  if (parts.length !== 2 || parts[1].length < 300) throw Error('Expected a separate hull and oar in the boat source');
  await MeshoptSimplifier.ready;
  for (const [i, name] of ['BoatHull', 'BoatOar'].entries()) {
    const p = doc.createPrimitive().setMaterial(source.getMaterial());
    const map = new Map(), used = [], triangles = [];
    for (const item of parts[i]) {
      if (!map.has(item)) { map.set(item, used.length); used.push(item); }
      triangles.push(map.get(item));
    }
    for (const attribute of source.listSemantics()) {
      const a = source.getAttribute(attribute), array = a.getArray(), size = a.getElementSize();
      const copy = new array.constructor(used.length * size);
      used.forEach((index, j) => copy.set(array.subarray(index * size, (index + 1) * size), j * size));
      p.setAttribute(attribute, doc.createAccessor().setBuffer(a.getBuffer()).setType(a.getType()).setArray(copy));
    }
    p.setIndices(doc.createAccessor().setBuffer(source.getIndices().getBuffer()).setType('SCALAR').setArray(Uint16Array.from(triangles)));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
    await simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: i ? .55 : .42, error: .006 });
    console.log(name, p.getIndices().getCount() / 3, 'triangles');
  }
  node.dispose(); mesh.dispose();
  await doc.transform(weld(), prune());
  await io.write(path.join(root, 'assets/irkalla/boat.glb'), doc);
}
build().catch(err => { console.error(err); process.exitCode = 1; });
