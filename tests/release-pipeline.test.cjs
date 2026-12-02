'use strict';
// Clean release pipeline (tools/release/build-release.cjs): builds a release into a temporary folder and checks it.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');

test('the clean release builds, has no missing dependency and ships no development or source file', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sin-release-'));
  const out = path.join(tmp, 'site'), rep = path.join(tmp, 'report');
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools/release/build-release.cjs'), '--out', out, '--report', rep, '--check'], { stdio: 'pipe', maxBuffer: 1 << 26 });
    const sum = JSON.parse(fs.readFileSync(path.join(rep, 'summary.json'), 'utf8'));
    assert.equal(sum.missing.length, 0, JSON.stringify(sum.missing.slice(0, 5)));
    assert.ok(sum.pagesLimit.fits, 'release over the Pages cap: ' + sum.release.MB + ' MB');
    for (const f of ['index.html', 'build.json', 'three-compat.js', 'sin-areas.js', 'dev-hub.js', 'data/palace-colliders.json',
      'assets/Sin_hero_runtime.glb', 'assets/Sin_Final_Enhanced.glb', 'assets/Sin_Final_Animation_Data.json', 'vendor/basis/basis_transcoder.wasm'])
      assert.ok(fs.existsSync(path.join(out, f)), 'release lacks ' + f);
    for (const d of ['tests', 'tools', 'docs', 'evidence', '.github']) assert.ok(!fs.existsSync(path.join(out, d)), 'release ships ' + d + '/');
    assert.ok(!fs.readdirSync(path.join(out, 'assets')).some(f => /\.zip$/i.test(f)), 'release ships an archive');
    // Arabic names kept byte for byte
    const cls = JSON.parse(fs.readFileSync(path.join(rep, 'classification.json'), 'utf8'));
    const arabic = cls.filter(r => (r.class === 'runtime' || r.class === 'uncertain') && /[؀-ۿ]/.test(r.file));
    assert.ok(arabic.length > 10);
    for (const r of arabic) assert.equal(fs.statSync(path.join(out, r.file)).size, r.bytes, r.file);
    // every class is explained
    for (const r of cls) assert.ok(r.reason, r.file);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
