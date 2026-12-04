#!/usr/bin/env python3
"""Copy the playable site into DEST, leaving out the paths listed in .github/pages/exclude.txt."""
import argparse, fnmatch, json, pathlib, shutil, subprocess, sys, tempfile
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('destination', type=pathlib.Path)
parser.add_argument('--linked-assets', action='store_true', help='link source assets for a local preview only')
args = parser.parse_args()
src, dest = pathlib.Path('.').resolve(), args.destination.resolve()
if dest == src or src.is_relative_to(dest) or (dest.exists() and any(dest.iterdir())):
    sys.exit('Stage into an empty, independent directory')
inventory = tempfile.TemporaryDirectory()
index = pathlib.Path(inventory.name) / 'inventory.json'
subprocess.run(['node', 'tools/release/build-release.cjs', '--inventory', str(index)], cwd=src, check=True)
tracked = json.loads(index.read_text())

rules = [l.strip() for l in (src / '.github/pages/exclude.txt').read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')]
def excluded(rel):
    for r in rules:
        pat = r.strip('/')
        if r.endswith('/'):                       # directory, anchored at the repository root
            if rel == pat or rel.startswith(pat + '/'): return True
        elif '*' in pat:                          # glob: "/*.md" top-level files only; "/assets/*.zip" in that folder
            if rel.count('/') == pat.count('/') and fnmatch.fnmatch(rel, pat): return True
        elif rel == pat:                          # one exact file
            return True
    return False
n = size = 0
for row in sorted(tracked, key=lambda row: row['path']):
    rel = row['path']
    if excluded(rel):
        continue
    f = src / rel
    out = dest / rel
    out.parent.mkdir(parents=True, exist_ok=True)
    if args.linked_assets and rel.startswith('assets/'):
        out.symlink_to(f)
    else:
        shutil.copy2(f, out)
    n += 1
    size += f.stat().st_size
# guard: an excluded asset must not be named by anything the site ships (the game would request a missing file)
names = {f.stem for f in (src / 'assets').rglob('*') if f.is_file() and excluded(f.relative_to(src).as_posix())
         and f.parent.name != 'lod' and not f.is_relative_to(src / 'assets/vfx')}
# VFX source filenames remain in atlas provenance, and the nested README is documentation.
# Rebuilt into the bundle by prepare-hero below; the axe source is only named in comments (the game loads Sin_hero_runtime.glb)
names -= {'Sin_Final_Enhanced', 'Sin_Final_Animation_Data', 'Sin_combat_FINAL3_axe', 'grass', 'قصر غانزير'}
# "grass" is also a terrain channel in several districts. The filename is the actual source reference.
names.update({'grass.glb', 'قصر غانزير.glb'}) # Ganzir is also a UI label
used = [(n, t.relative_to(dest).as_posix()) for t in dest.rglob('*') if t.suffix in ('.js', '.html', '.json', '.mjs', '.css')
        for n in names if n in t.read_text(encoding='utf-8', errors='ignore')]
if used: sys.exit('excluded assets referenced by the site: ' + ', '.join('%s (in %s)' % u for u in used))
subprocess.run([sys.executable, str(src / 'tools/prepare-hero.py'),
                '--assets-dir', str(dest / 'assets')], check=True)
(dest / '.nojekyll').touch()
subprocess.run([sys.executable, str(src / 'tools/release/asset-manifest.py'), str(dest), '--inventory', str(index)], check=True)
inventory.cleanup()
print(f'staged {n} files, {size/1e6:.1f} MB -> {dest}')
