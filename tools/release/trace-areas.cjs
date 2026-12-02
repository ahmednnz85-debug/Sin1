#!/usr/bin/env node
/* Release parity trace: opens the game at a base URL and records, for each scenario, every same-origin request
   (path, status), page / console errors, a scene snapshot (object, mesh, material, texture counts and a digest of
   the mesh names), renderer stats, memory estimate and a screenshot.

   node static-server.mjs &   (or any server rooted at a release folder)
   THREE_DIR=… node tools/release/trace-areas.cjs --url http://127.0.0.1:8080/index.html --out dir [--levels A,B] [--wait 6000]

   Scenarios: START (plain link, loading screen to the main menu) and every area of sin-areas.js entered directly
   through the Developer Hub (?dev=1&level=<id>). The area list comes from tools/list-areas.cjs (never written here). */
'use strict';
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const BASE = opt('url', 'http://127.0.0.1:8080/index.html'), OUT = opt('out', 'release-trace'), WAIT = +opt('wait', 6000);
const TIMEOUT = +opt('timeout', 420000), THREE_DIR = process.env.THREE_DIR;
fs.mkdirSync(OUT, { recursive: true });
const areas = () => JSON.parse(execFileSync(process.execPath, [path.join(__dirname, '..', 'list-areas.cjs')], { env: process.env, maxBuffer: 1 << 26 })).areas.map(a => a.id);
const ids = opt('levels') ? opt('levels').split(',') : ['START', ...areas()];
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const file = path.join(OUT, 'trace.json');
const res = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { base: BASE, scenarios: {} };

async function snapshot(page) {
  return page.evaluate(() => {
    const r = window.__R, i = r && r.info; let sc = null;
    try { const g = window.SinDevHub && SinDevHub.game(), h = g && g.hero(); sc = h; while (sc && sc.parent) sc = sc.parent; } catch (e) {}
    if (!sc && window.__scene) sc = window.__scene;
    const out = { objects: 0, meshes: 0, visibleMeshes: 0, materials: 0, textures: 0, names: [] };
    if (sc) {
      const mats = new Set(), tex = new Set();
      sc.traverse(o => {
        out.objects++;
        if (o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isPoints || o.isLine) {
          out.meshes++; if (o.visible) out.visibleMeshes++; out.names.push(o.name || o.type);
          for (const m of [].concat(o.material || [])) { mats.add(m.uuid); for (const k in m) if (m[k] && m[k].isTexture) tex.add(m[k].uuid); }
        }
      });
      out.materials = mats.size; out.textures = tex.size; out.names.sort();
    }
    let est = null;
    try { const e = window.SinProcessMemory && SinProcessMemory.estimate({ scene: sc, renderer: r, phase: 'trace', room: 'trace' }); if (e) est = { cpuMB: e.cpuMB, gpuMB: e.gpuMB }; } catch (e) {}
    const s = window.__sinDev;
    return { scene: out, geometries: i && i.memory.geometries, rendererTextures: i && i.memory.textures, calls: i && i.render.calls,
      triangles: i && i.render.triangles, est, ready: !!(s && s.ready), ms: s && s.ms, error: s && s.error || null };
  });
}

(async () => {
  const browser = await chromium.launch();
  for (const id of ids) {
    if (res.scenarios[id] && !opt('redo')) continue;
    const ctx = await browser.newContext({ viewport: { width: 852, height: 393 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: UA });
    const page = await ctx.newPage();
    const req = {}, errors = [];
    page.on('response', r => {
      const u = new URL(r.url()); if (!/^127\.0\.0\.1|localhost/.test(u.hostname)) return;
      const p = decodeURIComponent(u.pathname).replace(/^\//, ''); req[p] = Math.max(req[p] || 0, r.status());
    });
    page.on('requestfailed', r => { try { const u = new URL(r.url()); if (/^127\.0\.0\.1|localhost/.test(u.hostname)) errors.push('requestfailed ' + decodeURIComponent(u.pathname)); } catch (e) {} });
    page.on('pageerror', e => errors.push('pageerror ' + String(e).slice(0, 240)));
    page.on('console', m => { if (m.type() === 'error') errors.push('console ' + m.text().slice(0, 240)); });
    if (THREE_DIR) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
    const t0 = Date.now(); let status;
    try {
      if (id === 'START') {
        await page.goto(BASE, { timeout: 120000 });
        await page.waitForFunction(() => /بدء|NEW|START/i.test(document.body.innerText), null, { timeout: TIMEOUT }).catch(() => {});
        await page.waitForTimeout(WAIT); status = 'menu';
      } else {
        await page.goto(BASE + '?dev=1&level=' + encodeURIComponent(id), { timeout: 120000 });
        await page.waitForFunction(() => window.__sinDev && (window.__sinDev.ready === true || window.__sinDev.error), null, { timeout: TIMEOUT });
        await page.waitForTimeout(WAIT);
        status = await page.evaluate(() => window.__sinDev.error ? 'error' : 'ready');
      }
    } catch (e) { status = 'timeout'; }
    const snap = await snapshot(page).catch(e => ({ error: String(e).slice(0, 120) }));
    await page.screenshot({ path: path.join(OUT, id + '.jpg'), type: 'jpeg', quality: 80 }).catch(() => {});
    const names = snap.scene ? snap.scene.names : []; if (snap.scene) delete snap.scene.names;
    res.scenarios[id] = { status, seconds: Math.round((Date.now() - t0) / 1000), requests: req, errors: [...new Set(errors)].slice(0, 30), snap,
      meshDigest: crypto.createHash('sha1').update(names.join('\n')).digest('hex').slice(0, 12), meshNames: names.length };
    const bad = Object.entries(req).filter(([, s]) => s >= 400);
    console.log(id, status, res.scenarios[id].seconds + 's', 'req=' + Object.keys(req).length, 'bad=' + bad.length, bad.slice(0, 3).map(b => b.join(' ')).join(' | '));
    fs.writeFileSync(file, JSON.stringify(res, null, 1));
    await ctx.close();
  }
  await browser.close();
})();
