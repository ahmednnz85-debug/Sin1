#!/usr/bin/env python3
"""Copy the playable site into DEST, leaving out the paths listed in .github/pages/exclude.txt."""
import fnmatch, pathlib, shutil, subprocess, sys
src, dest = pathlib.Path('.').resolve(), pathlib.Path(sys.argv[1]).resolve()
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
for f in sorted(src.rglob('*')):
    rel = f.relative_to(src).as_posix()
    if f.is_dir() or excluded(rel) or f.is_relative_to(dest): continue
    out = dest / rel; out.parent.mkdir(parents=True, exist_ok=True); shutil.copy2(f, out); n += 1; size += f.stat().st_size
# guard: an excluded asset must not be named by anything the site ships (the game would request a missing file)
names = {f.stem for f in (src / 'assets').rglob('*') if f.is_file() and excluded(f.relative_to(src).as_posix())}
# rebuilt into the bundle by prepare-hero below; the axe source is only named in comments (the game loads Sin_hero_runtime.glb)
names -= {'Sin_Final_Enhanced', 'Sin_Final_Animation_Data', 'Sin_combat_FINAL3_axe'}
used = [(n, t.relative_to(dest).as_posix()) for t in dest.rglob('*') if t.suffix in ('.js', '.html', '.json', '.mjs', '.css')
        for n in names if n in t.read_text(encoding='utf-8', errors='ignore')]
if used: sys.exit('excluded assets referenced by the site: ' + ', '.join('%s (in %s)' % u for u in used))
subprocess.run([sys.executable, str(src / 'tools/prepare-hero.py'),
                '--assets-dir', str(dest / 'assets')], check=True)
(dest / '.nojekyll').touch()
print(f'staged {n} files, {size/1e6:.1f} MB -> {dest}')
