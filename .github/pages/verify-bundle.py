#!/usr/bin/env python3
"""Fail the Pages build if a file the game loads at start is missing from the bundle."""
import json, re, sys, pathlib, subprocess
# --no-size-cap: used by the Cloudflare Pages build, which has a per-file (25 MiB) limit instead of the 1 GB Pages artifact limit.
args = [a for a in sys.argv[1:] if a != '--no-size-cap']
size_cap = '--no-size-cap' not in sys.argv[1:]
site = pathlib.Path(args[0])
html = (site / 'index.html').read_text(encoding='utf-8')
need = {'index.html', 'build.json', 'three-compat.js', 'sin-hero.js', 'sin-hud.css', 'assets/Sin_hero_runtime.glb', 'assets/Sin_Final_Animation_Data.json'}
need |= {m.split('?')[0] for m in re.findall(r'data-src="([^"]+)"', html)}
need |= {m.split('?')[0] for m in re.findall(r'<script type="module" src="([^"]+)"', html)}
need |= {m.split('?')[0] for m in re.findall(r'<link rel="stylesheet" href="([^"]+)"', html)}
hero = re.search(r"const HERO_FILE='([^']+)'", html)
if hero: need.add('assets/' + hero.group(1) + '.glb')
gait = re.search(r"const HERO_LICENSED_GAIT='([^']+)'", html)
if gait: need.update({gait.group(1), 'motion-credits.html'})
missing = sorted(p for p in need if not (site / p).is_file())
build = json.loads((site / 'build.json').read_text())
if build.get('id') and build['id'] not in html: missing.append('build id %s not stamped in index.html' % build['id'])
size = sum(f.stat().st_size for f in site.rglob('*') if f.is_file())
print('bundle files:', sum(1 for f in site.rglob('*') if f.is_file()), ' size: %.1f MB' % (size / 1e6), ' build:', build.get('id'))
print('checked:', ', '.join(sorted(need)))
if size_cap and size > 950e6: missing.append('bundle larger than the 1 GB Pages limit')
if missing:
    print('MISSING:', *missing, sep='\n  '); sys.exit(1)

subprocess.run([sys.executable, str(pathlib.Path(__file__).resolve().parents[2] / 'tools/release/asset-manifest.py'), str(site), '--verify'], check=True)
