// dev runner for tools/axe-throw/author.html (server on :8080). usage: CMD=<js expr on window.__ad> node run.cjs
const { chromium } = require(process.env.PW || '/workspace/loco-tools/node_modules/playwright'); const fs = require('fs'); const path = require('path');
const THREE_DIR = process.env.THREE_DIR || '/workspace/loco-tools/node_modules/three';
(async () => {
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +(process.env.W || 640), height: +(process.env.H || 640) } });
  p.on('pageerror', e => console.log('ERR', String(e).slice(0, 400))); p.on('console', m => { if (m.type() === 'error') console.log('CERR', m.text().slice(0, 300)); });
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await p.goto('http://127.0.0.1:8080/tools/axe-throw/author.html?w=' + (process.env.W || 640) + '&h=' + (process.env.H || 640) + (process.env.Q || ''));
  let dead = null; p.on('pageerror', e => dead = e);
  await p.waitForFunction('window.__adReady', null, { timeout: 120000 }).catch(e => { console.log('NOT READY', String(dead || e).slice(0, 300)); process.exit(1); });
  const out = process.env.OUT || '/workspace/axe2work/shots'; fs.mkdirSync(out, { recursive: true });
  const r = await p.evaluate(async c => { const ad = window.__ad, at = window.__at; return await eval(c); }, process.env.CMD || 'ad.info()');
  if (r && r.shots) { for (const [n, d] of r.shots) fs.writeFileSync(path.join(out, n + '.jpg'), Buffer.from(d.split(',')[1], 'base64')); delete r.shots; }
  if (r && r.b64) { fs.writeFileSync(process.env.GLB || '/workspace/axe2work/Sin_AxeIdle_Anims.glb', Buffer.from(r.b64, 'base64')); delete r.b64; }
  console.log(JSON.stringify(r, null, process.env.PRETTY ? 1 : 0));
  await b.close();
})();
