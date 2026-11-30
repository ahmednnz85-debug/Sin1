// Slim the Blender export: keep rotations (+ pelvis translation), drop constant / scale / non-root translation
// channels, share time accessors, drop redundant linear keys. usage: node pack.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
import { resample, dedup, prune } from '@gltf-transform/functions';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO(); const doc = await io.read(inp);
let drop = 0;
for (const a of doc.getRoot().listAnimations()) for (const ch of a.listChannels()) {
  const n = ch.getTargetNode()?.getName(), path = ch.getTargetPath();
  const rm = a.getName().endsWith('_RM');
  const keep = rm ? (n === 'pelvis' && path === 'translation') : (path === 'rotation' && n !== 'root') || (path === 'translation' && n === 'pelvis');
  if (!keep) { const s = ch.getSampler(); ch.dispose(); s.dispose(); drop++; }
}
await doc.transform(resample({ tolerance: 2e-4 }), dedup(), prune());
await io.write(out, doc);
console.log('dropped', drop);
