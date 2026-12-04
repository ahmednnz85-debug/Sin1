#!/usr/bin/env node
/* Sîn — clean release pipeline.

   node tools/release/build-release.cjs --out <dir> [--report <dir>] [--trace <trace.json>[,<trace.json>…]] [--check]

   Builds a standalone release folder that holds only the files the game needs, and its reports. Nothing in the
   repository is changed, moved or deleted: the release preserves resource paths and bytes and enables the production bootstrap.

   The dependency graph (repository files tracked by git only):
     1. Runtime text closure from index.html. Every text file the game ships (JS, JSON, CSS, HTML, GLTF, GLSL) is
        scanned; a file named in it (full path, URI-encoded path, file name, or stem) joins the graph, and if it is
        itself text it is scanned in turn. Paths built at run time ('assets/' + name + '.glb', DIR + name + '-' +
        channel + '.webp', manifests) are covered by the stem and directory evidence below.
     2. GLB / GLTF external references (buffers[].uri, images[].uri that are not data: URIs), resolved against the
        model's folder.
     3. Dynamic evidence: every same-origin request recorded by tools/release/trace-areas.cjs on the approved build
        (main menu + every area of sin-areas.js through the Developer Hub), and by the story regression
        (tools/story-regression.cjs) when its report is passed as a trace.
     4. Build outputs: files the deployment generates (tools/prepare-hero.py writes the hero model and its
        animation data into the release).
   Classification:
     runtime      named by path / file name in the runtime text, referenced by a model, or requested at run time
     uncertain    only weak evidence (its stem or its folder is named by runtime code, e.g. a computed path) and
                  never requested in the traces: KEPT in the release (never dropped on a guess)
     development  tests/, tools/, docs/, evidence/, .github/, reports (*.md), local servers, lab pages
     source       raw inputs for reprocessing (archives, the hero source, files read only by tools/): no runtime
                  loader reads their format, or only the build tools name them
     unused       no evidence anywhere (runtime, tools, tests, traces)
   The release = runtime + uncertain + build outputs. development / source / unused stay in the repository only.

   --check   also verifies the release (missing dependencies): every runtime reference and every traced request
             resolves to a file in the release; exits 1 on a miss. */
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const OUT = path.resolve(opt('out', path.join(ROOT, '..', 'sin1-release')));
const REPORT = path.resolve(opt('report', OUT + '-report'));
const TRACES = (opt('trace', '') || '').split(',').filter(Boolean)
  .concat(fs.existsSync(path.join(__dirname, 'data', 'traces')) ? fs.readdirSync(path.join(__dirname, 'data', 'traces')).filter(f => f.endsWith('.json')).map(f => path.join(__dirname, 'data', 'traces', f)) : []);
const CHECK = args.includes('--check');
const INVENTORY = opt('inventory', null);
if (OUT === ROOT || ROOT.startsWith(OUT + path.sep)) throw new Error('--out must be outside the repository root');

// ---- repository files (git-tracked only: the release never depends on local, ignored or generated files) ----
const files = execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-z'], { cwd: ROOT, maxBuffer: 1 << 26 }).toString('utf8')
  .split('\0').filter(f => f && fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());
const size = f => fs.statSync(path.join(ROOT, f)).size;
const ext = f => path.extname(f).toLowerCase();
const TEXT = new Set(['.js', '.mjs', '.json', '.webmanifest', '.css', '.html', '.gltf', '.glsl', '.txt']);

// ---- fixed knowledge ----
const ALWAYS = ['index.html', 'build.json', 'favicon.ico', 'manifest.webmanifest', 'sin-service-worker.js', 'vfx-lab.html'];
// generated into the release by tools/prepare-hero.py from assets/Sin_Final_Enhanced.zip (as the Pages build does)
const GENERATED = ['assets/Sin_Final_Enhanced.glb', 'assets/Sin_Final_Animation_Data.json'];
const DEV_DIRS = ['tests/', 'tools/', 'docs/', 'evidence/', '.github/'];
const DEV_ROOT = new Set(['static-server.mjs', 'ASSET_MAPPING.csv', '.gitignore']);
// formats no runtime loader reads (the game has no zip / FBX / Blender / Python / video / audio loader)
const NO_LOADER = new Set(['.zip', '.fbx', '.blend', '.blend1', '.psd', '.py', '.pyc', '.cjs', '.md', '.csv', '.max', '.ma', '.mb', '.obj', '.mtl']);
// sources whose runtime copy is a different file (named in comments only): the approved Pages build leaves them out
const SOURCE_KNOWN = {
  'assets/realistic_hd_yellow_bush_lupine_125.glb': 'Hubur lupine source, atlased and packed into assets/irkalla/u3/hubur-plants.glb',
  'assets/grass.glb': 'Hubur vegetation source, packed into assets/irkalla/u3/hubur-plants.glb',
  'assets/reed_plants_pack.glb': 'Hubur reed source, packed into assets/irkalla/u3/hubur-plants.glb',
  'assets/shrub_04_2k.gltf.zip': 'Hubur shrub source, packed into assets/irkalla/u3/hubur-plants.glb',
  'assets/F611C9E6-3538-4EBA-A2B5-3B9F0C301BC1.PNG': 'Hubur flat swatches, packed into assets/irkalla/u3/hubur-ground.ktx2',
  'assets/Sin_Final_Enhanced.zip': 'hero source archive: tools/prepare-hero.py extracts the hero model and animation data into the release',
  'assets/Sin_combat_FINAL3_axe.glb': 'hero source: the game loads its trimmed runtime copy assets/Sin_hero_runtime.glb (tools/trim-hero-clips.py)'
};

function classPath(f) {
  if (DEV_DIRS.some(d => f.startsWith(d)) || /^assets\/vfx\/(preview|source)\//.test(f)) return 'development';
  if (!f.includes('/') && (ext(f) === '.md' || DEV_ROOT.has(f))) return 'development';
  if (!f.includes('/') && ext(f) === '.html' && !ALWAYS.includes(f)) return 'development';
  return null;
}

// ---- text helpers ----
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
function decodeAll(t) {
  // percent-encoded literals ('%D8%A7…') and \uXXXX escapes, so encoded names are found as written in the tree
  let out = t;
  try { out += '\n' + t.replace(/(?:%[0-9A-Fa-f]{2})+/g, m => { try { return decodeURIComponent(m); } catch (e) { return m; } }); } catch (e) {}
  if (/\\u[0-9a-fA-F]{4}/.test(t)) out += '\n' + t.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  return out.normalize('NFC');
}
function glbJson(f) {
  const b = fs.readFileSync(path.join(ROOT, f));
  if (ext(f) === '.gltf') return JSON.parse(b.toString('utf8'));
  if (b.readUInt32LE(0) !== 0x46546C67) return null;
  const len = b.readUInt32LE(12); return JSON.parse(b.slice(20, 20 + len).toString('utf8'));
}

// ---- 1-4: the graph ----
const runtimeFiles = files.filter(f => !classPath(f) && !NO_LOADER.has(ext(f)) && !SOURCE_KNOWN[f]);
const evidence = new Map();                         // file -> [{ kind, from }]
const add = (f, kind, from) => { if (!evidence.has(f)) evidence.set(f, []); const e = evidence.get(f); if (!e.some(x => x.kind === kind && x.from === from) && e.length < 12) e.push({ kind, from }); };
const scanned = new Set(), queue = [];
const enqueue = f => { if (!scanned.has(f)) { scanned.add(f); queue.push(f); } };
for (const f of ALWAYS) if (files.includes(f)) { add(f, 'entry', 'pipeline'); if (TEXT.has(ext(f))) enqueue(f); }

const keyOf = f => ({ f, nfc: f.normalize('NFC'), base: path.basename(f).normalize('NFC'), stem: path.basename(f, path.extname(f)).normalize('NFC'),
  dir: path.dirname(f) === '.' ? '' : path.dirname(f).normalize('NFC') + '/' });
const keys = runtimeFiles.map(keyOf);
// folders named by runtime code with something appended at run time: their files are reachable by a computed path
function dirNamed(text, dir) {
  if (!dir || dir === 'assets/') return false;
  const segs = dir.split('/').filter(Boolean);
  for (let i = 0; i < segs.length - 1; i++) { const tail = segs.slice(i).join('/') + '/'; if (tail.split('/').length - 1 >= 2 && text.includes(tail)) return true; }
  return text.includes(dir);
}
while (queue.length) {
  const src = queue.shift();
  if (ext(src) === '.glb' || ext(src) === '.gltf') {
    try {
      const j = glbJson(src);
      for (const u of [...(j?.buffers || []), ...(j?.images || [])].map(x => x.uri).filter(u => u && !u.startsWith('data:'))) {
        const t = path.posix.normalize(path.posix.join(path.posix.dirname(src), decodeURIComponent(u)));
        if (files.includes(t)) { add(t, 'model-uri', src); if (TEXT.has(ext(t))) enqueue(t); }
        else add(t, 'missing-model-uri', src);
      }
    } catch (e) { add(src, 'model-parse-error', String(e.message).slice(0, 80)); }
    continue;
  }
  if (!TEXT.has(ext(src))) continue;
  const text = decodeAll(read(src));
  for (const k of keys) {
    if (k.f === src) continue;
    let kind = null;
    if (text.includes(k.nfc)) kind = 'path';
    else if (text.includes(k.base)) kind = 'name';
    else if (k.stem.length >= 3 && text.includes(k.stem)) kind = 'stem';
    else if (dirNamed(text, k.dir)) kind = 'dir';
    if (!kind) continue;
    add(k.f, kind, src);
    if ((kind === 'path' || kind === 'name' || kind === 'stem') && (TEXT.has(ext(k.f)) || ext(k.f) === '.glb' || ext(k.f) === '.gltf')) enqueue(k.f);
  }
}

// dynamic evidence
const traced = new Map();                           // path -> Set(scenario)
for (const t of TRACES) {
  const j = JSON.parse(fs.readFileSync(t, 'utf8'));
  const sc = j.scenarios || {};
  for (const [id, s] of Object.entries(sc)) for (const [p, st] of Object.entries(s.requests || {})) {
    if (st >= 400) continue;
    const q = p.split('?')[0].normalize('NFC');
    if (!traced.has(q)) traced.set(q, new Set()); traced.get(q).add(path.basename(t, '.json') + ':' + id);
  }
}
const fileByNfc = new Map(files.map(f => [f.normalize('NFC'), f]));
for (const [p, s] of traced) { const f = fileByNfc.get(p); if (f) add(f, 'traced', [...s].slice(0, 3).join(' ')); }

// tools / tests evidence (who reads the non-runtime files)
const toolText = files.filter(f => (f.startsWith('tools/') || f.startsWith('tests/') || f.startsWith('.github/')) && (TEXT.has(ext(f)) || ['.cjs', '.py', '.mjs', '.sh', '.yml'].includes(ext(f))))
  .map(f => ({ f, t: decodeAll(read(f)) }));
const toolRefs = f => { const k = keyOf(f); return toolText.filter(x => x.t.includes(k.base) || (k.stem.length >= 4 && x.t.includes(k.stem))).map(x => x.f); };

// ---- classify ----
const STRONG = new Set(['entry', 'path', 'name', 'model-uri', 'traced']);
const rows = files.map(f => {
  const ev = evidence.get(f) || [];
  let cls = classPath(f), reason = '';
  if (cls) reason = 'development folder / file (tests, tools, docs, evidence, reports, lab pages)';
  else if (SOURCE_KNOWN[f]) { cls = 'source'; reason = SOURCE_KNOWN[f]; }
  else if (ev.some(e => STRONG.has(e.kind))) { cls = 'runtime'; reason = ev.filter(e => STRONG.has(e.kind)).slice(0, 3).map(e => e.kind + ' ← ' + e.from).join('; '); }
  else if (ev.length) { cls = 'uncertain'; reason = 'weak evidence only (kept): ' + ev.slice(0, 3).map(e => e.kind + ' ← ' + e.from).join('; '); }
  else {
    const by = toolRefs(f);
    if (NO_LOADER.has(ext(f))) { cls = 'source'; reason = 'no runtime loader for ' + ext(f) + (by.length ? '; read by ' + by.slice(0, 3).join(', ') : ' (upload archive / raw source)'); }
    else if (by.length) { cls = 'source'; reason = 'read only by build tools / tests: ' + by.slice(0, 3).join(', '); }
    else { cls = 'unused'; reason = 'not named by the game, a model, the build tools or tests, and never requested in the traces'; }
  }
  return { file: f, bytes: size(f), class: cls, reason, traced: traced.has(f.normalize('NFC')) ? [...traced.get(f.normalize('NFC'))].length : 0 };
});
const byClass = c => rows.filter(r => r.class === c);
const ship = rows.filter(r => r.class === 'runtime' || r.class === 'uncertain');
function inventoryRows() {
  const dependencies = new Map(), callers = new Map();
  for (const [asset, uses] of evidence) for (const use of uses) {
    if (!STRONG.has(use.kind) || !fileByNfc.has(use.from.normalize('NFC'))) continue;
    if (!dependencies.has(use.from)) dependencies.set(use.from, new Set());
    if (!callers.has(asset)) callers.set(asset, new Set());
    dependencies.get(use.from).add(asset);
    callers.get(asset).add(use.from);
  }
  return rows.map(row => ({
    path: row.file, classification: row.class, dependencies: [...(dependencies.get(row.file) || [])],
    usedBy: [...(callers.get(row.file) || [])], areas: [...(traced.get(row.file.normalize('NFC')) || [])]
  }));
}
if (INVENTORY) {
  fs.writeFileSync(INVENTORY, JSON.stringify(inventoryRows()));
  process.exit(0);
}

// ---- build the release folder ----
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const r of ship) { const d = path.join(OUT, r.file); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(ROOT, r.file), d); }
execFileSync(process.env.PYTHON || 'python3', [path.join(ROOT, 'tools', 'prepare-hero.py'), '--assets-dir', path.join(OUT, 'assets')], { stdio: 'inherit' });
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
const generated = GENERATED.map(f => ({ file: f, bytes: fs.existsSync(path.join(OUT, f)) ? fs.statSync(path.join(OUT, f)).size : -1 }));

// ---- verification: missing dependencies ----
const releaseSet = new Set();
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else releaseSet.add(path.relative(OUT, p).split(path.sep).join('/')); } })(OUT);
const releaseNfc = new Set([...releaseSet].map(f => f.normalize('NFC')));
const missing = [];
for (const r of rows) if (r.class === 'runtime' && !releaseNfc.has(r.file.normalize('NFC'))) missing.push({ file: r.file, why: 'runtime file not copied' });
for (const r of ship) { const d = path.join(OUT, r.file); if (!fs.existsSync(d) || fs.statSync(d).size !== r.bytes) missing.push({ file: r.file, why: 'copy differs from the repository file' }); }
for (const g of generated) if (g.bytes < 0) missing.push({ file: g.file, why: 'build output not generated' });
for (const [p, s] of traced) if (fileByNfc.has(p) && !releaseNfc.has(p) && !GENERATED.includes(p)) missing.push({ file: p, why: 'requested at run time by ' + [...s].slice(0, 3).join(', ') });
for (const [f, ev] of evidence) for (const e of ev) if (e.kind === 'missing-model-uri') missing.push({ file: f, why: 'model ' + e.from + ' points to a file absent from the repository (pre-existing)', preexisting: true });
// literal paths in the shipped code that exist in the repository must exist in the release
const LIT = /['"`]((?:assets|data|vendor|vfx|ارضيات وسقوف)\/[^'"`\n]+?\.(?:glb|gltf|ktx2|webp|png|jpe?g|json|bin|wasm|js|css))['"`]/g;
for (const f of releaseSet) if (TEXT.has(path.extname(f).toLowerCase()) && fs.statSync(path.join(OUT, f)).size < 8e6) {
  const t = fs.readFileSync(path.join(OUT, f), 'utf8');
  for (const m of t.matchAll(LIT)) { let p = m[1]; try { p = decodeURIComponent(p); } catch (e) {} p = p.split('?')[0].normalize('NFC');
    if (fileByNfc.has(p) && !releaseNfc.has(p) && !SOURCE_KNOWN[fileByNfc.get(p)] && !missing.some(m => m.file === p)) missing.push({ file: p, why: 'literal path in ' + f }); }
}

// ---- reports ----
fs.mkdirSync(REPORT, { recursive: true });
const sum = a => a.reduce((s, r) => s + r.bytes, 0);
const MB = b => +(b / 1e6).toFixed(1);
const releaseBytes = [...releaseSet].reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
const pagesBundle = rows.filter(r => !/^(\.git|\.github|docs|evidence|tests|tools)\//.test(r.file) && !(!r.file.includes('/') && r.file.endsWith('.md')))
  .reduce((s, r) => s + r.bytes, 0);   // what the current Pages staging copies (before its own short exclude list)
let repoGit = null; try { repoGit = +execFileSync('du', ['-sb', path.join(ROOT, '.git')]).toString().split('\t')[0]; } catch (e) {}
const summary = {
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT }).toString().trim(),
  traces: TRACES.map(t => path.relative(ROOT, t)), tracedPaths: traced.size,
  repository: { gitDirMB: repoGit && MB(repoGit), trackedFiles: files.length, trackedMB: MB(sum(rows)) },
  release: { files: releaseSet.size, MB: MB(releaseBytes), reductionVsTrackedPct: +(100 * (1 - releaseBytes / sum(rows))).toFixed(1) },
  classes: Object.fromEntries(['runtime', 'uncertain', 'development', 'source', 'unused'].map(c => [c, { files: byClass(c).length, MB: MB(sum(byClass(c))) }])),
  generated, missing: missing.filter(m => !m.preexisting), preexisting: missing.filter(m => m.preexisting),
  pagesLimit: { limitMB: 1000, verifyCapMB: 950, fits: releaseBytes <= 950e6 }
};
fs.writeFileSync(path.join(REPORT, 'summary.json'), JSON.stringify(summary, null, 1));
fs.writeFileSync(path.join(REPORT, 'classification.json'), JSON.stringify(rows.map(r => ({ ...r, MB: MB(r.bytes) })), null, 1));
fs.writeFileSync(path.join(REPORT, 'runtime-dependencies.json'), JSON.stringify(Object.fromEntries([...evidence].filter(([f]) => fileByNfc.has(f.normalize('NFC'))).map(([f, ev]) => [f, ev])), null, 1));
const excluded = rows.filter(r => !['runtime', 'uncertain'].includes(r.class)).sort((a, b) => b.bytes - a.bytes);
fs.writeFileSync(path.join(REPORT, 'excluded.json'), JSON.stringify(excluded.map(r => ({ file: r.file, MB: MB(r.bytes), class: r.class, reason: r.reason })), null, 1));
// per-area manifests: what each scenario of the traces loaded (paths and sizes)
const areas = {};
for (const t of TRACES) { const j = JSON.parse(fs.readFileSync(t, 'utf8')); for (const [id, s] of Object.entries(j.scenarios || {})) {
  const list = Object.entries(s.requests || {}).filter(([, st]) => st < 400).map(([p]) => p.split('?')[0].normalize('NFC')).filter(p => fileByNfc.has(p) || GENERATED.includes(p));
  const key = path.basename(t, '.json') + ':' + id;
  areas[key] = { files: list.length, MB: MB(list.reduce((s, p) => s + (fileByNfc.has(p) ? size(fileByNfc.get(p)) : 0), 0)), list: list.sort() };
} }
fs.writeFileSync(path.join(REPORT, 'area-manifests.json'), JSON.stringify(areas, null, 1));
fs.writeFileSync(path.join(OUT, 'release-manifest.json'), JSON.stringify({ commit: summary.commit, files: [...releaseSet].sort().length, MB: summary.release.MB }, null, 1));
const os = require('node:os');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'sin-asset-inventory-'));
try {
  const inventory = path.join(temporary, 'inventory.json');
  fs.writeFileSync(inventory, JSON.stringify(inventoryRows()));
  execFileSync(process.env.PYTHON || 'python3', [path.join(__dirname, 'asset-manifest.py'), OUT, '--inventory', inventory], {stdio: 'inherit'});
} finally {
  fs.rmSync(temporary, {recursive: true, force: true});
}
console.log(JSON.stringify({ ...summary, missing: summary.missing.slice(0, 20), preexisting: summary.preexisting.slice(0, 5) }, null, 1));
if (CHECK && summary.missing.length) { console.error('MISSING DEPENDENCIES: ' + summary.missing.length); process.exit(1); }
