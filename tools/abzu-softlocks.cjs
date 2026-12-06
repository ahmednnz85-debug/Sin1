'use strict';
/* ABZU: soft-lock cells. Sîn may walk down any slope but climbs only gentle ones, so a steep bank can lead down into
   ground he cannot leave (a shore fringe, a slope's foot). This tool walks the stage's own collision (blocked() and
   surfaceAt(), a 1 m lattice, every level) from each region's spawn, keeps the cells reached from which the spawn
   cannot be reached again, and writes their 2 m nodes into abzu-world.js (LOCKS): the walk mask closes them, so Sîn
   stops at the top of such a bank. Closing a node removes moves only, so no new trap can appear; the tool repeats
   until none is left.
     node tools/abzu-softlocks.cjs          write LOCKS
     node tools/abzu-softlocks.cjs --check  fail if a trap is left */
const fs = require('fs'), path = require('path');
const A = require('../abzu-world.js');
const SPAWNS = ['A1', 'A3', 'A4', 'A5', 'A6', 'A7', 'CAVE', 'HALL', 'ARENA', 'L67'];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function traps(g, sp) {
  const id = (i, j, f) => i + ',' + j + ',' + Math.round(f * 2);
  const f0 = A.surfaceAt(g, Math.round(sp[0]), Math.round(sp[2]), sp[1] + .3).y, s0 = [Math.round(sp[0]), Math.round(sp[2]), f0];
  const nodes = new Map([[id(...s0), s0]]), into = new Map(), q = [s0];
  while (q.length) {
    const [i, j, f] = q.pop(), me = id(i, j, f);
    for (const [di, dj] of DIRS) {
      let px = i, pz = j, pf = f, ok = true;
      for (let s = 1; s <= 6 && ok; s++) {
        const qx = i + di * s / 6, qz = j + dj * s / 6;
        if (A.blocked(g, qx, qz, px, pz, pf)) ok = false; else { pf = A.surfaceAt(g, qx, qz, pf).y; px = qx; pz = qz; }
      }
      if (!ok) continue;
      const k = id(i + di, j + dj, pf);
      let l = into.get(k); if (!l) into.set(k, l = []); l.push(me);
      if (!nodes.has(k)) { nodes.set(k, [i + di, j + dj, pf]); q.push([i + di, j + dj, pf]); }
    }
  }
  const back = new Set([id(...s0)]), rq = [id(...s0)];
  while (rq.length) for (const p of into.get(rq.pop()) || []) if (!back.has(p)) { back.add(p); rq.push(p); }
  return [...nodes].filter(([k]) => !back.has(k)).map(([, v]) => v);
}
async function find(g) {
  const out = new Set();
  for (const key of SPAWNS) for (const [x, z] of traps(g, A.PLAN.spawns[key])) out.add(A.nodeOf(x, z));
  return out;
}
module.exports = { traps, find };
if (require.main === module) (async () => {
  const g = await A.buildGrid(), all = new Set();
  for (let round = 1; round <= 8; round++) {
    const found = await find(g);
    console.log('round', round, 'trap nodes', found.size);
    if (!found.size) break;
    if (process.argv.includes('--check')) { console.error('soft-lock cells left: run node tools/abzu-softlocks.cjs'); process.exit(1); }
    for (const k of found) { g.walk[k] = 0; all.add(k); }
  }
  if (process.argv.includes('--check')) return console.log('no soft-lock cell');
  const file = path.join(__dirname, '..', 'abzu-world.js'), src = fs.readFileSync(file, 'utf8');
  const merged = [...new Set([...A.LOCKS, ...all])].sort((a, b) => a - b), text = merged.map(k => k.toString(36)).join(' ');
  const next = src.replace(/const LOCKS_TEXT = '[^']*';/, `const LOCKS_TEXT = '${text}';`);
  if (next === src && merged.length !== A.LOCKS.length) throw new Error('LOCKS_TEXT not found in abzu-world.js');
  fs.writeFileSync(file, next);
  console.log('LOCKS', merged.length, 'nodes written');
})().catch(e => { console.error(e); process.exit(1); });
