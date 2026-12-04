#!/usr/bin/env node
/* Real-browser integration of the production SW, worker, storage and installer UI.
   Requires Playwright: node tools/release/check-asset-delivery.cjs [chromium|webkit] */
'use strict';
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const http = require('node:http');
const {join} = require('node:path');
const playwright = require('playwright');
const {CHUNK} = require('../../asset-delivery/store.js');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const root = join(__dirname, '../..');
const shell = Buffer.from(`<!doctype html><meta charset="utf-8">
<div id="st"></div><div id="asset-progress"></div><div id="bar"><i></i></div><button id="asset-retry" hidden>Retry</button>
<button id="settings-open">Settings</button><div id="asset-settings" hidden>
<div id="asset-settings-info"></div><div id="asset-settings-status"></div><button data-asset-mode="verify">Verify</button>
<button data-asset-mode="repair">Repair</button><button data-asset-mode="reset">Reset</button></div>
<script type="module">
  import {start} from './asset-delivery/ui.mjs';
  window.__SIN_BUILD__ = 'fixture';
  if (await start()) { window.application = (await import('./game.js')).version; }
</script>`);
const worldPath = 'assets/أرض اللاعودة.glb';
const payload = (length, value) => Buffer.alloc(length, value);
const base = new Map([['index.html', shell], ['game.js', Buffer.from('export const version = 1;')],
  [worldPath, payload(CHUNK + 111_317, 61)], ['assets/shared.ktx2', Buffer.from('shared-format')],
  ['assets/shared-alias.ktx2', Buffer.from('shared-format')], ['stable.txt', Buffer.from('old stable')]]);
for (const path of ['sin-service-worker.js', 'asset-delivery/ui.mjs', 'asset-delivery/download-worker.js',
  'asset-delivery/store.js', 'asset-delivery/sha256.js']) base.set(path, readFileSync(join(root, path)));

const mime = path => /\.m?js$/.test(path) ? 'text/javascript' : path.endsWith('.html') ? 'text/html' : 'application/octet-stream';
let version, files, manifest, quota = false, cutPath, invalidPath, supportsRange = true;
const transfers = [];
function release(id, resources) {
  version = id; files = resources;
  const assets = [...files].map(([path, data]) => ({path, size: data.length, type: mime(path), sha256: sha(data)}));
  manifest = {schema: 1, id, revision: sha(JSON.stringify(assets)),
    size: [...new Map(assets.map(e => [e.sha256, e.size])).values()].reduce((a,b) => a + b, 0), assets};
}
const server = http.createServer((request, reply) => {
  const url = new URL(request.url, 'http://localhost');
  if (!url.pathname.startsWith('/Sin1/')) return reply.writeHead(404).end();
  const path = decodeURIComponent(url.pathname.slice(6)) || 'index.html';
  if (path === 'asset-manifest.json') return reply.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(manifest));
  let data = files.get(path);
  if (!data) return reply.writeHead(404).end();
  const download = url.searchParams.has('sin-asset');
  if (!download && quota && path === 'asset-delivery/download-worker.js') {
    data = Buffer.concat([Buffer.from('navigator.storage.estimate = async () => ({quota:1, usage:0});\n'), data]);
  }
  const range = supportsRange && /^bytes=(\d+)-$/.exec(request.headers.range || '');
  const offset = range ? Number(range[1]) : 0;
  if (download && path === invalidPath) data = Buffer.alloc(data.length, 93);
  if (download) {
    if (process.env.SIN_TEST_TRACE) console.log('transfer', version, path, offset, data.length);
    transfers.push({path, offset, size: data.length - offset, version, range: request.headers.range});
  }
  const headers = {'Content-Type': mime(path), 'Content-Length': data.length - offset, 'Cache-Control': 'no-store'};
  if (range) headers['Content-Range'] = `bytes ${offset}-${data.length - 1}/${data.length}`;
  reply.writeHead(range ? 206 : 200, headers);
  if (download && path === cutPath) {
    cutPath = null;
    reply.write(data.subarray(offset, CHUNK + 32768));
    setTimeout(() => reply.destroy(), 1200);
  } else reply.end(data.subarray(offset));
});

async function main() {
  const engine = process.argv[2] || 'chromium';
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port + '/Sin1/';
  const browser = await playwright[engine].launch(process.env.CHROMIUM_PATH && engine === 'chromium' ?
    {executablePath: process.env.CHROMIUM_PATH} : {});
  const milestones = [];
  try {
    const context = await browser.newContext();
    await context.addInitScript(() => { navigator.storage.persist = async () => false; });
    const events = [];
    async function pageIn(ctx = context) {
      const page = await ctx.newPage();
      page.on('pageerror', error => events.push(String(error)));
      if (process.env.SIN_TEST_TRACE) {
        page.on('requestfailed', r => console.log('failed', r.url(), r.failure()));
        page.on('response', r => { if (!r.url().includes('sin-asset=')) console.log(r.status(), r.url()); });
        page.on('console', m => console.log('console', m.text()));
      }
      return page;
    }
    const ready = (page, number) => page.waitForFunction(wanted => window.application === wanted, number, {timeout: 12_000}).catch(async error => {
      console.log(await page.evaluate(() => ({status: document.querySelector('#st')?.textContent, url: location.href,
        controlled: navigator.serviceWorker?.controller?.scriptURL})).catch(() => 'no document'));
      throw error;
    });
    async function load(number) {
      const page = await pageIn();
      await page.goto(url);
      await ready(page, number);
      return page;
    }
    function transferred(expected) {
      const recorded = transfers.splice(0);
      assert.deepEqual(recorded.map(d => d.path).sort(), expected.slice().sort());
      return recorded.reduce((n, d) => n + d.size, 0);
    }
    const bytes = [];
    release('initial', base);
    let page = await load(1);
    bytes.push({initial: transferred([...base.keys()].filter(path => !path.includes('alias')))});
    await page.evaluate(() => localStorage.setItem('sin-test-save', 'kept'));
    await page.locator('#settings-open').click();
    await page.waitForFunction(() => document.querySelector('#asset-settings-info').textContent.includes('خاضع'));
    await page.close();
    page = await load(1);
    bytes.push({warm: transferred([])});
    milestones.push('first install, reopened with persistent resources, persistence denied');

    const second = new Map(base);
    second.set('game.js', Buffer.from('export const version = 2;'));
    release('code-only', second);
    const newer = await load(2);
    bytes.push({code: transferred(['game.js'])});
    assert.match(await page.evaluate(() => fetch('./game.js').then(r => r.text())), /version = 1/);
    await page.close();
    await newer.close();

    const third = new Map(second);
    third.set(worldPath, payload(CHUNK + 111_317, 73));
    release('model-only', third);
    page = await load(2);
    bytes.push({model: transferred([worldPath])});
    await page.close();

    const fourth = new Map(third);
    fourth.set('assets/new-stage.glb', payload(2403, 7));
    release('new-stage', fourth);
    page = await load(2);
    bytes.push({newStage: transferred(['assets/new-stage.glb'])});
    milestones.push('code-only, model-only and new area updates, concurrent old-version pin');

    const range = await page.evaluate(async asset => {
      const media = await fetch('./' + asset, {headers: {Range: 'bytes=4194302-4194315'}});
      return {status: media.status, range: media.headers.get('Content-Range'), bytes: [...new Uint8Array(await media.arrayBuffer())]};
    }, worldPath);
    assert.equal(range.status, 206);
    assert.equal(range.range, 'bytes 4194302-4194315/' + (CHUNK + 111_317));
    assert.deepEqual(range.bytes, Array(14).fill(73));
    await context.setOffline(true);
    await page.reload();
    await ready(page, 2);
    bytes.push({offline: transferred([])});
    await context.setOffline(false);

    const removed = sha(fourth.get(worldPath));
    await page.evaluate(async hash => {
      const cache = await caches.open('sin-delivery-v1:/Sin1/');
      await cache.delete(new URL('./.sin-content/' + hash + '/0', location.href));
    }, removed);
    await page.reload();
    await ready(page, 2);
    bytes.push({evictionRepair: transferred([worldPath])});
    const corrupt = sha(fourth.get('stable.txt'));
    await page.evaluate(async hash => {
      const cache = await caches.open('sin-delivery-v1:/Sin1/');
      await cache.put(new URL('./.sin-content/' + hash + '/0', location.href),
        new Response('bad stable', {headers: {'Content-Length': '10'}}));
    }, corrupt);
    await page.locator('[data-asset-mode="verify"]').click();
    await page.waitForFunction(() => document.querySelector('#asset-settings-status').textContent.includes('تحتاج إلى إصلاح'));
    await page.locator('[data-asset-mode="repair"]').click();
    await page.waitForFunction(() => document.querySelector('#asset-settings-status').textContent.includes('تم إصلاح'));
    bytes.push({checksumRepair: transferred(['stable.txt'])});
    milestones.push('offline boot, cross-chunk media Range, isolated eviction and corruption repairs');

    const fifth = new Map(fourth);
    fifth.set('game.js', Buffer.from('export const version = 5;'));
    release('broken-update', fifth);
    invalidPath = 'game.js';
    await page.reload();
    await page.locator('#asset-retry').waitFor({timeout: 30_000});
    await page.locator('#asset-retry').click();
    await ready(page, 2);
    transferred(['game.js']);
    invalidPath = null;
    milestones.push('checksum failure keeps the previous release playable');

    const sixth = new Map(fourth);
    sixth.set('assets/resume.glb', payload(2 * CHUNK + 7, 89));
    release('resumable', sixth);
    cutPath = 'assets/resume.glb';
    await page.reload();
    await page.locator('#asset-retry').waitFor({timeout: 30_000});
    await page.close();
    page = await load(2);
    const attempts = transfers.splice(0).filter(entry => entry.path === 'assets/resume.glb');
    assert.deepEqual(attempts.map(a => a.offset), [0, CHUNK]);
    bytes.push({resumed: attempts[1].size});

    const seventh = new Map(fourth);
    seventh.set('assets/no-range.glb', payload(2 * CHUNK + 9, 94));
    release('no-range', seventh);
    cutPath = 'assets/no-range.glb';
    supportsRange = false;
    await page.reload();
    await page.locator('#asset-retry').waitFor({timeout: 30_000});
    await page.close();
    page = await load(2);
    const retries = transfers.splice(0).filter(entry => entry.path === 'assets/no-range.glb');
    assert.equal(retries[1].range, 'bytes=' + CHUNK + '-');
    assert.equal(retries[1].offset, 0);
    assert.equal(retries[1].size, 2 * CHUNK + 9);
    milestones.push('session closed and reopened during transfer, HTTP Range resume and fallback');

    const eighth = new Map(seventh);
    eighth.set('assets/latest.glb', Buffer.from('latest area file'));
    release('collect-older', eighth);
    await page.close();
    page = await load(2);
    transferred(['assets/latest.glb']);
    await page.waitForFunction(async older => {
      const cache = await caches.open('sin-delivery-v1:/Sin1/');
      return !await cache.match(new URL('./.sin-content/' + older + '/0', location.href));
    }, sha(sixth.get('assets/resume.glb')));
    milestones.push('obsolete content is collected after the retained previous release advances');

    await page.locator('[data-asset-mode="reset"]').click({noWaitAfter: true}).catch(() => {});
    // With a cancelled native dialog nothing is deleted or downloaded.
    assert.equal(await page.evaluate(() => localStorage.getItem('sin-test-save')), 'kept');
    assert.equal(transferred([]), 0);
    page.once('dialog', dialog => dialog.accept());
    await page.locator('[data-asset-mode="reset"]').click();
    await page.waitForLoadState('load');
    await ready(page, 2);
    assert.equal(await page.evaluate(() => localStorage.getItem('sin-test-save')), 'kept');
    await page.close();
    await context.close();
    milestones.push('settings reset requires confirmation and retains saved data');

    const fresh = await browser.newContext();
    release('quota', new Map([...base, ['assets/large.glb', payload(24 * 1024 * 1024, 106)]]));
    quota = true;
    const insufficient = await pageIn(fresh);
    await insufficient.goto(url);
    await insufficient.locator('#asset-retry').waitFor({timeout: 30_000});
    assert.match(await insufficient.locator('#st').textContent(), /مساحة التخزين غير كافية/);
    await fresh.close();
    milestones.push('insufficient space is reported before installation');
    assert.deepEqual(events, []);
    console.log(JSON.stringify({engine, milestones, bytes}, null, 2));
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
