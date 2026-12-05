'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {createHash, randomBytes} = require('node:crypto');
const SHA256 = require('../asset-delivery/sha256.js');
const {parseRange, validate, CHUNK} = require('../asset-delivery/store.js');

test('streaming SHA-256 matches Node at padding boundaries and across cache parts', () => {
  for (const size of [0, 1, 55, 56, 63, 64, 65, CHUNK + 137]) {
    const data = randomBytes(size), digest = new SHA256();
    for (let p = 0; p < data.length; p += 1531) digest.update(data.subarray(p, p + 1531));
    assert.equal(digest.hex(), createHash('sha256').update(data).digest('hex'), String(size));
  }
});

test('cached media byte ranges include partial, suffix and error responses', () => {
  assert.deepEqual(parseRange('bytes=2-4', 9), {start: 2, end: 4});
  assert.deepEqual(parseRange('bytes=-3', 9), {start: 6, end: 8});
  assert.deepEqual(parseRange('bytes=7-', 9), {start: 7, end: 8});
  assert.equal(parseRange('bytes=9-', 9), false);
  assert.equal(parseRange('bytes=-0', 9), false);
  assert.equal(parseRange('bytes=0-1,4-5', 9), null);
});

test('manifest accounts for identical bytes only once and rejects unsafe paths', () => {
  const entry = {path: 'index.html', sha256: 'a'.repeat(64), type: 'text/html', size: 4};
  const manifest = {schema: 1, id: 'test', revision: 'b'.repeat(64), size: 4,
    assets: [entry, {...entry, path: 'خامات/duplicate.html'}]};
  assert.equal(validate(manifest), manifest);
  assert.throws(() => validate({...manifest, size: 8}), /size/);
  for (const path of ['../file', 'dir/../file', '/absolute', 'dir\\file', 'index.html']) {
    assert.throws(() => validate({...manifest, assets: [entry, {...entry, path}]}), /record/);
  }
});

test('split assets (Cloudflare Pages build) must cover the file in whole store chunks', () => {
  const size = CHUNK * 6 + 5;
  const entry = {path: 'index.html', sha256: 'a'.repeat(64), type: 'text/html', size,
    parts: [{path: 'index.html.sin-part-000', size: CHUNK * 6}, {path: 'index.html.sin-part-001', size: 5}]};
  const manifest = {schema: 1, id: 'test', revision: 'b'.repeat(64), size, assets: [entry]};
  assert.equal(validate(manifest), manifest);
  const bad = parts => ({...manifest, assets: [{...entry, parts}]});
  assert.throws(() => validate(bad([{path: 'a', size: 5}])), /parts/);
  assert.throws(() => validate(bad([{path: 'a', size: 5}, {path: 'b', size: CHUNK * 6}])), /parts/);
  assert.throws(() => validate(bad([{path: '../a', size}])), /parts/);
  assert.throws(() => validate(bad([])), /parts/);
});
