/* Mounted at the game's directory, including /Sin1/ on GitHub Pages. */
'use strict';
importScripts('asset-delivery/sha256.js', 'asset-delivery/store.js', 'asset-delivery/download-worker.js');
const store = SinStore.open(self.registration.scope);
const manifests = new Map(), pins = new Map();
const validSession = session => /^[a-f0-9]{32}$/.test(session || '');

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function catalog(revision) {
  if (!revision) return null;
  if (!manifests.has(revision)) {
    const manifest = await store.manifest(revision);
    if (!manifest) return null;
    manifests.set(revision, {manifest, assets: new Map(manifest.assets.map(asset => [asset.path, asset]))});
  }
  return manifests.get(revision);
}

async function pin(clientId, revision) {
  if (!clientId) return null;
  if (revision) {
    pins.set(clientId, revision);
    await store.put('pins', clientId, revision);
    return revision;
  }
  const stored = pins.get(clientId) || await store.get('pins', clientId);
  if (stored) pins.set(clientId, stored);
  return stored;
}

async function updateIndex(request) {
  try {
    const response = await fetch(request, {cache: 'no-store'});
    if (response.ok) return response;
  } catch (_) { /* use the last committed index without claiming it is fresh */ }
  const installed = await store.state(), entry = await catalog(installed.active);
  if (!entry) return new Response('Asset index unavailable', {status: 503});
  return new Response(JSON.stringify(entry.manifest), {headers: {'Content-Type': 'application/json', 'X-Sin-Offline': '1'}});
}

async function serveAsset(asset, request) {
  if (!await store.exists(asset)) await store.download(asset);
  const response = await store.response(asset, request.headers.get('Range'));
  if (request.method !== 'HEAD') return response;
  await response.body?.cancel();
  return new Response(null, {status: response.status, headers: response.headers});
}

async function navigate(event, url, path) {
  const installed = await store.state();
  const chosen = path === 'index.html' ? url.searchParams.get('sin-release') : await pin(event.clientId);
  const approved = [installed.active, installed.previous].filter(Boolean);
  const candidates = chosen && (path !== 'index.html' || approved.includes(chosen)) ? [chosen, ...approved.filter(v => v !== chosen)] : approved;
  for (const revision of candidates) {
    const entry = await catalog(revision);
    if (!entry) continue;
    const asset = entry.assets.get(path);
    if (!asset) continue;
    try {
      const response = await serveAsset(asset, event.request);
      await pin(event.resultingClientId, revision);
      const session = url.searchParams.get('sin-session');
      if (!event.resultingClientId && validSession(session)) {
        await store.put('meta', 'navigation:' + session, {revision, until: Date.now() + 60_000});
      }
      return response;
    } catch (_) { /* a committed previous application may still be available */ }
  }
  // Only the installation shell may start unpinned. Its bootstrap checks the
  // active catalog before loading any engine or stage code.
  return fetch(event.request);
}

self.addEventListener('fetch', event => {
  const {request} = event, url = new URL(request.url), base = store.base;
  if (!['GET','HEAD'].includes(request.method) || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  let path;
  try { path = decodeURIComponent(url.pathname.slice(base.pathname.length)); } catch (_) { return; }
  if (path === 'asset-manifest.json') {
    event.respondWith(updateIndex(request));
    return;
  }
  // Only the installer and targeted repair use this URL. The response is
  // checked against the expected digest before it is accessible to the game.
  if (/^[a-f0-9]{64}$/.test(url.searchParams.get('sin-asset') || '') && request.destination === '') return;
  if (request.mode === 'navigate' && (!path || path.endsWith('.html'))) {
    event.respondWith(navigate(event, url, path || 'index.html'));
    return;
  }
  event.respondWith((async () => {
    const revision = await pin(event.clientId), entry = await catalog(revision);
    if (!entry) return fetch(request);
    const asset = entry.assets.get(path);
    if (!asset) return new Response('Resource not in this installed release', {status: 404});
    try { return await serveAsset(asset, request); }
    catch (_) { return new Response('Installed resource unavailable', {status: 503}); }
  })());
});

self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port || !event.source?.id) return;
  if (event.data?.type === 'delivery') {
    event.waitUntil(SinInstall.deliver(store, event.data.mode, port));
    return;
  }
  const answer = async () => {
    const {type, session} = event.data || {}, id = event.source.id;
    if (type === 'version') {
      const state = await store.state();
      let revision = await pin(id);
      if (!revision && validSession(session) && new URL(event.source.url).searchParams.get('sin-session') === session) {
        const key = 'navigation:' + session, receipt = await store.get('meta', key);
        if (receipt?.until > Date.now()) revision = await pin(id, receipt.revision);
        await store.del('meta', key);
      }
      return {active: state.active, pinned: revision};
    }
    if (type === 'collect' || type === 'reset-allowed') {
      const live = (await self.clients.matchAll({type: 'window', includeUncontrolled: false})).map(client => client.id);
      if (type === 'reset-allowed') {
        const other = await Promise.all(live.filter(client => client !== id).map(client => pin(client)));
        return {allowed: other.every(revision => !revision)};
      }
      await store.collect(live);
      for (const client of pins.keys()) if (!live.includes(client)) pins.delete(client);
      manifests.clear();
      return {ok: true};
    }
    return {ok: false};
  };
  event.waitUntil(answer().then(data => port.postMessage(data), () => port.postMessage({ok: false})));
});
