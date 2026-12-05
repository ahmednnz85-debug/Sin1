/* Shared by the delivery worker and the Service Worker. CacheStorage holds the
   stored bytes; IndexedDB journals complete files, release pointers and live pins. */
(function (root) {
  'use strict';
  const CHUNK = 4 * 1024 * 1024;
  const HASH = /^[a-f0-9]{64}$/;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const resourceURL = (base, path) => new URL(path.split('/').map(encodeURIComponent).join('/'), base);
  const partsFor = asset => Math.ceil(asset.size / CHUNK);

  function validate(manifest) {
    if (manifest?.schema !== 1 || !HASH.test(manifest.revision) || typeof manifest.id !== 'string' ||
        !Array.isArray(manifest.assets)) throw new Error('Invalid asset manifest');
    const paths = new Set(), hashes = new Map();
    for (const entry of manifest.assets) {
      const {path, sha256, size, type} = entry;
      if (typeof path !== 'string' || path.includes('\\') || path.split('/').some(p => !p || p === '..' || p === '.') ||
          !HASH.test(sha256) || !Number.isSafeInteger(size) || size < 0 || typeof type !== 'string' || paths.has(path) ||
          (hashes.has(sha256) && hashes.get(sha256) !== size)) throw new Error('Invalid asset record: ' + path);
      if (entry.parts !== undefined) validParts(entry);
      paths.add(path);
      hashes.set(sha256, size);
    }
    if (!paths.has('index.html')) throw new Error('Asset manifest lacks the game entry');
    if ([...hashes.values()].reduce((n, size) => n + size, 0) !== manifest.size) throw new Error('Invalid asset manifest size');
    return manifest;
  }

  // Hosts with a per-file limit (Cloudflare Pages: 25 MiB) serve a large asset as
  // byte-exact parts. Each part except the last is a whole number of cache parts,
  // so a resumed download restarts on a part boundary; the file SHA-256 still
  // covers the reassembled bytes.
  function validParts(entry) {
    const {parts, path, size} = entry;
    const safe = p => typeof p === 'string' && !p.includes('\\') && !p.split('/').some(s => !s || s === '..' || s === '.');
    if (!Array.isArray(parts) || !parts.length || parts.some((part, i) => !safe(part?.path) || !Number.isSafeInteger(part.size) ||
        part.size <= 0 || (i < parts.length - 1 && part.size % CHUNK) || (part.sha256 !== undefined && !HASH.test(part.sha256))) ||
        parts.reduce((n, part) => n + part.size, 0) !== size) throw new Error('Invalid asset parts: ' + path);
  }

  function parseRange(header, size) {
    if (!header || !/^bytes=/i.test(header) || header.includes(',')) return null;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
    if (!match || (!match[1] && !match[2]) || !size) return false;
    const start = match[1] ? +match[1] : Math.max(0, size - +match[2]);
    const end = match[1] && match[2] ? Math.min(+match[2], size - 1) : size - 1;
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && start < size && end >= start ? {start,end} : false;
  }

  function open(scope) {
    const base = new URL(scope);
    const namespace = 'sin-delivery-v1:' + base.pathname;
    const prefix = new URL('.sin-content/', base).href;
    const key = (hash, index) => prefix + hash + '/' + index;
    let connection, cacheTask;
    const cache = () => cacheTask ||= caches.open(namespace);
    const database = () => connection ||= new Promise((resolve, reject) => {
      const request = indexedDB.open(namespace, 1);
      request.onupgradeneeded = () => {
        for (const name of ['meta','files','pins']) request.result.createObjectStore(name);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { connection = null; reject(request.error); };
    });

    async function request(store, mode, run) {
      const db = await database();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode), table = tx.objectStore(store);
        let value;
        tx.oncomplete = () => resolve(value);
        tx.onabort = tx.onerror = () => reject(tx.error || new Error('Asset journal transaction failed'));
        run(table, result => { value = result; });
      });
    }
    const get = (store, id) => request(store, 'readonly', (table, done) => {
      const q = table.get(id);
      q.onsuccess = () => done(q.result);
    });
    const put = (store, id, value) => request(store, 'readwrite', table => { table.put(value, id); });
    const del = (store, id) => request(store, 'readwrite', table => { table.delete(id); });
    const entries = store => request(store, 'readonly', (table, done) => {
      const rows = [], q = table.openCursor();
      q.onsuccess = () => {
        const cursor = q.result;
        if (!cursor) { done(rows); return; }
        rows.push([cursor.key, cursor.value]);
        cursor.continue();
      };
    });
    const edit = (store, id, fn) => request(store, 'readwrite', (table, done) => {
      const q = table.get(id);
      q.onsuccess = () => {
        const next = fn(q.result);
        if (next === undefined) table.delete(id);
        else table.put(next, id);
        done(next);
      };
    });

    async function lock(name, run) {
      const id = namespace + ':' + name;
      if (root.navigator?.locks?.request) return root.navigator.locks.request(id, () => run(async () => {}));
      const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'), lease = 'lease:' + name;
      const renew = () => edit('meta', lease, current => {
        if (current && current.until > Date.now() && current.token !== token) return current;
        return { token, until: Date.now() + 45000 };
      });
      while ((await renew()).token !== token) await pause(300);
      const timer = setInterval(() => renew().catch(() => {}), 8000);
      try {
        return await run(async () => {
          if ((await renew()).token !== token) throw new Error('Asset storage lease was lost');
        });
      } finally {
        clearInterval(timer);
        await edit('meta', lease, current => current?.token === token ? undefined : current);
      }
    }

    async function erase(asset, record) {
      const c = await cache();
      await del('files', asset.sha256);
      // A context may have been closed between writing a part and recording it.
      for (let i = 0; i <= (record?.parts || 0); i++) await c.delete(key(asset.sha256, i));
    }

    const manifest = revision => revision ? get('meta', 'catalog:' + revision) : Promise.resolve(null);
    const state = async () => (await get('meta', 'releases')) || {};
    const saveState = value => put('meta', 'releases', value);
    const saveManifest = value => put('meta', 'catalog:' + value.revision, value);

    async function snapshot() {
      const [rows, keys] = await Promise.all([entries('files'), (await cache()).keys()]);
      const files = new Map(rows), present = new Set(keys.map(k => k.url));
      const has = asset => {
        const row = files.get(asset.sha256);
        return Boolean(row?.done && row.bytes === asset.size && row.parts === partsFor(asset) &&
          Array.from({length: row.parts}, (_, i) => present.has(key(asset.sha256, i))).every(Boolean));
      };
      has.resumableBytes = asset => {
        const row = files.get(asset.sha256);
        if (!row || row.done || row.bytes !== row.parts * CHUNK) return 0;
        return Array.from({length: row.parts}, (_, i) => present.has(key(asset.sha256, i))).every(Boolean) ? row.bytes : 0;
      };
      has.cachedBytes = rows.reduce((total, [hash, row]) => {
        for (let i = 0; i < row.parts; i++) if (present.has(key(hash, i))) total += Math.min(CHUNK, row.bytes - i * CHUNK);
        return total;
      }, 0);
      return has;
    }

    async function exists(asset) {
      const info = await get('files', asset.sha256);
      if (!info?.done || info.bytes !== asset.size || info.parts !== partsFor(asset)) return false;
      const c = await cache();
      for (let i = 0; i < info.parts; i++) {
        const part = await c.match(key(asset.sha256, i));
        if (!part || Number(part.headers.get('X-Sin-Part-Bytes') || part.headers.get('Content-Length')) !== Math.min(CHUNK, asset.size - i * CHUNK)) return false;
      }
      return true;
    }

    async function verify(asset) {
      if (!await exists(asset)) return false;
      const c = await cache(), sha = new root.SinSHA256();
      for (let i = 0; i < partsFor(asset); i++) {
        const part = await c.match(key(asset.sha256, i));
        if (!part) return false;
        const bytes = new Uint8Array(await part.arrayBuffer());
        if (bytes.length !== Math.min(CHUNK, asset.size - i * CHUNK)) return false;
        sha.update(bytes);
      }
      return sha.hex() === asset.sha256;
    }

    // Reads the parts of a split asset in order, as one body.
    function partReader(asset, first, opts) {
      let index = first, current = null, received = 0, closed = false;
      return {
        async read() {
          for (;;) {
            if (closed || index >= asset.parts.length) { closed = true; return {done: true, value: undefined}; }
            const part = asset.parts[index];
            if (!current) {
              const url = resourceURL(base, part.path);
              url.searchParams.set('sin-asset', asset.sha256);
              const res = await fetch(url, opts);
              if (res.status !== 200 || !res.body) {
                await res.body?.cancel();
                throw new Error('Download unavailable (' + res.status + '): ' + part.path);
              }
              current = res.body.getReader();
              received = 0;
            }
            const result = await current.read();
            if (result.done) {
              current.releaseLock();
              current = null;
              if (received !== part.size) throw new Error('Incomplete response: ' + part.path);
              index++;
              continue;
            }
            received += result.value.length;
            if (received > part.size) throw new Error('Unexpected response length: ' + part.path);
            return result;
          }
        },
        async cancel() { closed = true; await current?.cancel().catch(() => {}); },
        releaseLock() { try { current?.releaseLock(); } catch (_) { /* already released */ } }
      };
    }

    async function download(asset, onBytes = () => {}, check = false) {
      return lock('file:' + asset.sha256, async ensureLock => {
        if (check ? await verify(asset) : await exists(asset)) return;
        const c = await cache(), hash = asset.sha256;
        let record = (await get('files', hash)) || {parts: 0, bytes: 0};
        let sha = new root.SinSHA256();
        const source = resourceURL(base, asset.path);
        source.searchParams.set('sin-asset', hash);
        let offset = record.done ? 0 : record.bytes;
        if (offset <= 0 || offset >= asset.size || offset !== record.parts * CHUNK) offset = 0;
        const split = Array.isArray(asset.parts) && asset.parts.length ? asset.parts : null;
        if (split) {
          let start = 0;
          for (const part of split) { if (start + part.size > offset) break; start += part.size; }
          offset = start;
        }
        for (let i = 0; offset && i < offset / CHUNK; i++) {
          const previous = await c.match(key(hash, i));
          const bytes = previous && new Uint8Array(await previous.arrayBuffer());
          if (bytes?.length !== CHUNK) offset = 0;
          else sha.update(bytes);
        }
        if (offset) record = { parts: offset / CHUNK, bytes: offset, done: false };
        const opts = { cache: 'no-store', credentials: 'same-origin' };
        let first = 0;
        if (split) for (let start = 0; start < offset; start += split[first++].size);
        let res = split ? null : await fetch(source, offset ? { ...opts, headers: { Range: 'bytes=' + offset + '-' } } : opts);
        if (offset && !split) {
          const expected = `bytes ${offset}-${asset.size - 1}/${asset.size}`;
          const encoding = res.headers.get('Content-Encoding');
          if (res.status !== 206 || res.headers.get('Content-Range') !== expected || (encoding && encoding !== 'identity')) {
            // Pages/CDN may ignore Range: reuse that full body if this is a 200.
            if (res.status !== 200) {
              await res.body?.cancel();
              res = await fetch(source, opts);
            }
            offset = 0;
          }
        }
        if (!split && ((offset ? res.status !== 206 : res.status !== 200) || (!res.body && asset.size !== 0))) {
          await res.body?.cancel();
          throw new Error('Download unavailable (' + res.status + '): ' + asset.path);
        }
        if (!offset) {
          if (record.parts || record.done) await erase(asset, record);
          record = { parts: 0, bytes: 0, done: false };
          sha = new root.SinSHA256();
        }
        let received = offset;
        onBytes(0, received);
        const remaining = () => asset.size - record.bytes;
        let block = new Uint8Array(Math.min(CHUNK, remaining())), used = 0;
        const flush = async () => {
          await ensureLock();
          await c.put(key(hash, record.parts), new Response(block, {headers: {'X-Sin-Part-Bytes': String(used)}}));
          record.parts++;
          record.bytes += used;
          await put('files', hash, record);
          block = new Uint8Array(Math.min(CHUNK, remaining()));
          used = 0;
        };
        const reader = split ? partReader(asset, first, opts) : res.body?.getReader();
        try {
          if (reader) for (;;) {
            const result = await reader.read();
            if (result.done) break;
            const bytes = result.value;
            if (bytes.length > remaining() - used) throw new Error('Unexpected response length: ' + asset.path);
            sha.update(bytes);
            received += bytes.length;
            onBytes(bytes.length, received);
            for (let i = 0; i < bytes.length;) {
              const count = Math.min(bytes.length - i, block.length - used);
              block.set(bytes.subarray(i, i + count), used);
              i += count;
              used += count;
              // Commit full chunks except the last block, which must pass SHA-256 first.
              if (used === block.length && remaining() > used) await flush();
            }
          }
          if (remaining() !== used) throw new Error('Incomplete response: ' + asset.path);
          if (sha.hex() !== hash) {
            await erase(asset, record);
            throw new Error('SHA-256 verification failed: ' + asset.path);
          }
          if (used) await flush();
          await ensureLock();
          await put('files', hash, { parts: record.parts, bytes: asset.size, done: true });
        } catch (error) {
          await reader?.cancel().catch(() => {});
          throw error;
        } finally { reader?.releaseLock(); }
      });
    }

    async function response(asset, rangeHeader) {
      const c = await cache();
      const range = parseRange(rangeHeader, asset.size);
      const common = { 'Content-Type': asset.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', 'ETag': '"' + asset.sha256 + '"', 'X-Sin-Asset': 'cache' };
      if (range === false) return new Response(null, {status: 416, headers: {...common, 'Content-Range': 'bytes */' + asset.size}});
      const {start, end} = range || {start: 0, end: asset.size - 1};
      const headers = {...common, 'Content-Length': String(end - start + 1)};
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${asset.size}`;
      let position = start;
      const stream = asset.size ? new ReadableStream({
        async pull(controller) {
          const index = Math.floor(position / CHUNK), part = await c.match(key(asset.sha256, index));
          if (!part) { controller.error(new Error('Stored asset part evicted')); return; }
          const blob = await part.blob(), offset = position % CHUNK;
          const next = Math.min(blob.size, offset + end - position + 1);
          if (next <= offset) { controller.error(new Error('Stored asset part truncated')); return; }
          controller.enqueue(new Uint8Array(await blob.slice(offset, next).arrayBuffer()));
          position += next - offset;
          if (position > end) controller.close();
        }
      }) : null;
      return new Response(stream, {status: range ? 206 : 200, headers});
    }

    async function collect(liveClients) {
      return lock('install', async () => {
        const installed = await state(), protectedVersions = new Set([installed.active, installed.previous, installed.staging].filter(Boolean));
        const live = new Set(liveClients);
        for (const [id, version] of await entries('pins')) {
          if (live.has(id)) protectedVersions.add(version);
          else await del('pins', id);
        }
        const used = new Set();
        for (const revision of protectedVersions) for (const asset of (await manifest(revision))?.assets || []) used.add(asset.sha256);
        for (const [id, value] of await entries('meta')) {
          if (id.startsWith('navigation:') && value.until <= Date.now()) await del('meta', id);
          if (id.startsWith('catalog:') && !protectedVersions.has(id.slice(8))) await del('meta', id);
        }
        for (const [hash] of await entries('files')) if (!used.has(hash)) await del('files', hash);
        const c = await cache();
        for (const item of await c.keys()) if (!used.has(item.url.slice(prefix.length).split('/')[0])) await c.delete(item);
      });
    }

    async function reset() {
      const c = await cache();
      for (const item of await c.keys()) await c.delete(item);
      for (const name of ['files','pins']) await request(name, 'readwrite', table => { table.clear(); });
      for (const [id] of await entries('meta')) {
        if (id === 'releases' || id.startsWith('catalog:') || id.startsWith('navigation:')) await del('meta', id);
      }
    }

    return { get, put, del, entries, state, saveState, manifest, saveManifest, snapshot, exists, verify, download, response, collect, reset, lock, base };
  }
  root.SinStore = { open, validate, parseRange, CHUNK };
  if (typeof module === 'object') module.exports = root.SinStore;
})(globalThis);
