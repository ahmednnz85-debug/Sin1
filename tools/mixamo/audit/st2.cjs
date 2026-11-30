const { chromium } = require('playwright'); const path = require('path'); const fs = require('fs');
const THREE_DIR = '/workspace/loco-tools/node_modules/three';
(async () => {
  const E = JSON.parse(fs.readFileSync('/tmp/edges.json', 'utf8'));
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 100, height: 100 } });
  await p.route(/cdn\.jsdelivr\.net\/npm\/three@0\.187\.0\/(.*)$/, r => r.fulfill({ path: path.join(THREE_DIR, r.request().url().replace(/^.*three@0\.187\.0\//, '').split('?')[0]), contentType: 'text/javascript' }));
  await p.goto('http://127.0.0.1:8080/tests/mixamo-preview.html?w=100&h=100&anims=Sin_Mixamo_Anims');
  await p.waitForFunction('window.__pvReady', null, { timeout: 180000 });
  const out = await p.evaluate(E => { const R = {};
    for (const [k, v] of Object.entries(E.I)) { if (!v || !v.clip) continue; const c = window.__pv.clips.find(x => x[0] === v.clip); if (!c) continue;
      const tl = []; for (let t = 0; t <= c[1]; t += 1 / 15) tl.push([+t.toFixed(3), window.__pv.stance(v.clip, t)]); R[k] = tl; }
    R.__cidle = [[0, window.__pv.stance(E.cidle, 0)]]; return R; }, E);
  fs.writeFileSync('/tmp/stance_tl.json', JSON.stringify(out)); await b.close();
})();
