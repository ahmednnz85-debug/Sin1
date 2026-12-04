/* The Service Worker verifies bytes outside the game thread. It owns both
   installation and serving so the same storage partition is used on WebKit. */
(function (root) {
'use strict';
function unique(manifest) {
  const seen = new Set();
  return manifest.assets.filter(asset => {
    if (seen.has(asset.sha256)) return false;
    seen.add(asset.sha256);
    return true;
  });
}
async function latest(store) {
  const url = new URL('asset-manifest.json', store.base);
  url.searchParams.set('check', String(Date.now()));
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {cache: 'no-store', signal: controller.signal});
    if (!response.ok || response.headers.get('X-Sin-Offline')) return null;
    return SinStore.validate(await response.json());
  } catch (_) { return null; }
  finally { clearTimeout(deadline); }
}

function reason(error) {
  if (error?.name === 'QuotaExceededError') return 'quota';
  if (!self.navigator.onLine || error instanceof TypeError || /unavailable|incomplete|abort/i.test(error?.message || '')) return 'connection';
  return 'verification';
}

async function downloadAll(store, missing, ensure, report, recheck = false, local = () => 0) {
  const total = missing.reduce((sum, entry) => sum + entry.size, 0);
  const inFlight = new Map();
  let completed = 0, count = 0, transferred = 0, cursor = 0, failure, last = 0, previous = 0, speed = 0;
  const emit = (force = false) => {
    const now = performance.now();
    const elapsed = now - last;
    if (!force && elapsed < 250) return;
    if (!last || elapsed >= 250) {
      const instant = last ? (transferred - previous) * 1000 / elapsed : 0;
      speed = speed ? speed + (instant - speed) * Math.min(1, elapsed / 2000) : instant;
      previous = transferred;
      last = now;
    }
    const done = completed + [...inFlight.values()].reduce((sum, bytes) => sum + bytes, 0);
    report({stage: 'download', done, total, count, files: missing.length, transferred, speed});
  };
  const mobile = /iP(?:hone|ad|od)|Android/i.test(navigator.userAgent);
  const parallel = navigator.deviceMemory && navigator.deviceMemory <= 2 ? 1 : mobile ? 2 : 3;
  emit(true);
  await Promise.all(Array.from({length: Math.min(parallel, missing.length)}, async () => {
    while (!failure && cursor < missing.length) {
      const asset = missing[cursor++];
      inFlight.set(asset.sha256, local(asset));
      try {
        await ensure();
        await store.download(asset, (bytes, offset) => {
          transferred += bytes;
          inFlight.set(asset.sha256, offset);
          emit();
        }, recheck);
        inFlight.delete(asset.sha256);
        completed += asset.size; count++;
        emit(true);
      } catch (error) { failure ||= error; }
    }
  }));
  if (failure) throw failure;
  return transferred;
}

async function operation(store, mode, report) {
  report({stage: 'check'});
  return store.lock('install', async ensure => {
    let releases = await store.state(), active = await store.manifest(releases.active);
    const remote = await latest(store);
    if (mode === 'status') {
      return {active: active?.id, revision: active?.revision, available: remote?.revision !== active?.revision ? remote?.id : null,
        size: active?.size || remote?.size || 0, cached: (await store.snapshot()).cachedBytes};
    }
    if (mode === 'reset') {
      if (!remote) throw new Error('Download unavailable: update index');
      await ensure();
      await store.reset();
      releases = {}; active = null;
    }
    const target = (mode === 'verify' || mode === 'repair') ? active : remote || active || await store.manifest(releases.staging);
    if (!target) throw new Error('Download unavailable: no validated release');
    if (mode === 'verify' || mode === 'repair') {
      const entries = unique(target), invalid = [];
      let checked = 0;
      for (const asset of entries) {
        await ensure();
        if (!await store.verify(asset)) invalid.push(asset);
        checked += asset.size;
        report({stage: 'verify', done: checked, total: target.size});
      }
      const transferred = mode === 'repair' ? await downloadAll(store, invalid, ensure, report, true) : 0;
      return {active: target.id, revision: target.revision, size: target.size, cached: (await store.snapshot()).cachedBytes,
        invalid: mode === 'repair' ? 0 : invalid.length, affected: invalid.length, transferred};
    }

    const has = await store.snapshot(), entries = unique(target), missing = entries.filter(asset => !has(asset));
    const result = {active: target.id, revision: target.revision, size: target.size, cached: has.cachedBytes,
      hits: entries.length - missing.length, files: entries.length, transferred: 0, offline: !remote};
    if (!missing.length && target.revision === active?.revision) return result;

    await store.saveManifest(target);
    await store.saveState({...releases, staging: target.revision});
    try {
      // estimate() is advisory. Safari may reserve less than it reports.
      const estimate = await navigator.storage?.estimate?.().catch(() => null);
      const bytesMissing = missing.reduce((sum, entry) => sum + entry.size - has.resumableBytes(entry), 0);
      if (estimate?.quota > 0 && estimate.quota - (estimate.usage || 0) < bytesMissing &&
          Math.abs(bytesMissing - (estimate.quota - (estimate.usage || 0))) > 4 * SinStore.CHUNK) {
        throw new DOMException('Insufficient space for asset update', 'QuotaExceededError');
      }
      result.transferred = await downloadAll(store, missing, ensure, report, false, has.resumableBytes);
      report({stage: 'install'});
      const installed = await store.snapshot();
      if (entries.some(asset => !installed(asset))) throw new Error('Asset eviction during installation');
      await ensure();
      await store.saveState({active: target.revision, previous: target.revision === releases.active ? releases.previous : releases.active});
      result.cached = installed.cachedBytes;
      return result;
    } catch (error) {
      const local = await store.snapshot();
      const last = await store.manifest(releases.previous);
      const fallback = [active, last].find(release => release && unique(release).every(local));
      if (fallback) {
        return {active: fallback.id, revision: fallback.revision, size: fallback.size, cached: local.cachedBytes,
          available: target.id, deferred: reason(error), detail: error.message};
      }
      throw error;
    }
  });
}

root.SinInstall = {
  async deliver(store, mode, port) {
    if (!['install','status','verify','repair','reset'].includes(mode)) return;
    const report = payload => port.postMessage({kind: 'progress', ...payload});
    try { port.postMessage({kind: 'done', result: await operation(store, mode, report)}); }
    catch (error) { port.postMessage({kind: 'failed', code: reason(error), detail: error.message}); }
  }
};
})(globalThis);
