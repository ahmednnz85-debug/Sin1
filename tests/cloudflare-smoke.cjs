#!/usr/bin/env node
/* Smoke test of a Cloudflare Pages build served at the site root, the way Pages serves it.
   python3 tools/cloudflare/build.py cloudflare-site
   NODE_PATH=<dir with playwright> node tests/cloudflare-smoke.cjs [cloudflare-site]
   Emulates Pages: /index.html redirects (308) to /, unknown paths fall back to index.html (200), Range is honored.
   Checks: the Service Worker installs the full release, a split asset is reassembled and its SHA-256 matches
   the catalog, the game boots, and an offline reload still boots from the local store. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const {chromium} = require('playwright');
const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'cloudflare-site'));
const manifest = JSON.parse(fs.readFileSync(path.join(site, 'asset-manifest.json'), 'utf8'));
const split = manifest.assets.find(a => a.parts);
assert(split, 'the build has no split asset to exercise');
const MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.css': 'text/css', '.png': 'image/png', '.wasm': 'application/wasm'};
const requested = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname).replace(/^\//, '');
  if (rel === 'index.html') { res.writeHead(308, {Location: '/' + url.search}); return res.end(); }
  if (!rel) rel = 'index.html';
  let file = path.join(site, rel);
  if (!file.startsWith(site) || !fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(site, 'index.html');
  if (url.searchParams.has('sin-asset')) requested.push(rel);
  const size = fs.statSync(file).size, m = /^bytes=(\d+)-$/.exec(req.headers.range || '');
  const start = m ? +m[1] : 0;
  const headers = {'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes',
    'Content-Length': size - start, 'Cache-Control': 'public, max-age=0, must-revalidate'};
  if (m) headers['Content-Range'] = `bytes ${start}-${size - 1}/${size}`;
  res.writeHead(m ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file, {start}).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}/`;
  // A persistent profile: incognito contexts get a storage quota far below the ~0.9 GB release.
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sin-cf-smoke-'));
  const context = await chromium.launchPersistentContext(profile, {viewport: {width: 1280, height: 720},
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']});
  const browser = {close: async () => { await context.close(); fs.rmSync(profile, {recursive: true, force: true}); }};
  const page = context.pages()[0] || await context.newPage();
  const status = setInterval(() => page.evaluate(() => [document.getElementById('st')?.textContent,
    document.getElementById('asset-progress')?.textContent, document.documentElement.className].join(' | '))
    .then(t => console.log('  ' + t), () => {}), 15000);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  const t0 = Date.now();
  await page.goto(origin);
  const booted = () => page.waitForFunction(() => !document.documentElement.classList.contains('asset-install') &&
    navigator.serviceWorker.controller && document.querySelector('canvas'), null, {timeout: 420_000, polling: 1000});
  await booted();
  console.log(`installed and booted in ${((Date.now() - t0) / 1000).toFixed(0)} s at ${page.url()}`);
  for (const part of split.parts) assert(requested.includes(part.path), 'part not downloaded: ' + part.path);
  assert(!requested.includes(split.path), 'the unsplit file was requested');
  const check = () => page.evaluate(async p => {
    const r = await fetch(p.split('/').map(encodeURIComponent).join('/'));
    const bytes = await r.arrayBuffer();
    const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
    return {status: r.status, size: bytes.byteLength, sha256: hex, from: r.headers.get('X-Sin-Asset')};
  }, split.path);
  const got = await check();
  assert.deepEqual([got.status, got.size, got.sha256, got.from], [200, split.size, split.sha256, 'cache']);
  console.log(`split asset ${split.path}: ${split.parts.length} parts -> ${got.size} bytes, SHA-256 match`);
  await context.setOffline(true);
  server.close();
  await page.reload();
  await booted();
  const offline = await check();
  assert.equal(offline.sha256, split.sha256);
  console.log('offline reload: booted from the local store, split asset SHA-256 match');
  assert.deepEqual(errors.filter(e => !/WebGL|GPU/i.test(e)), []);
  clearInterval(status);
  await browser.close();
  console.log('cloudflare smoke: OK');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
