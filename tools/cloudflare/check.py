#!/usr/bin/env python3
"""Verify a Cloudflare Pages build (tools/cloudflare/build.py) against the Pages Free limits and its own catalog.

Fails if any file is over 25 MiB, the deployment has 20,000 files or more, a split asset does not
reassemble to its SHA-256, any catalogued file differs from its SHA-256, or an uncatalogued file ships.
"""
import hashlib, json, pathlib, sys

MAX_FILE = 25 * 1024 * 1024
MAX_FILES = 20000
EXTRA = {'asset-manifest.json', '.nojekyll', 'release-manifest.json', '_headers'}


def sha(paths):
    h = hashlib.sha256()
    for p in paths:
        with p.open('rb') as s:
            for block in iter(lambda: s.read(MAX_FILE // 25), b''):
                h.update(block)
    return h.hexdigest()


site = pathlib.Path(sys.argv[1])
files = {p.relative_to(site).as_posix(): p for p in site.rglob('*') if p.is_file()}
problems = []
biggest = max(files.items(), key=lambda kv: kv[1].stat().st_size)
total = sum(p.stat().st_size for p in files.values())
for rel, p in files.items():
    if p.stat().st_size > MAX_FILE:
        problems.append(f'{rel} is {p.stat().st_size:,} bytes (> 25 MiB)')
if len(files) >= MAX_FILES:
    problems.append(f'{len(files)} files (limit {MAX_FILES})')
manifest = json.loads((site / 'asset-manifest.json').read_text(encoding='utf-8'))
covered = set(EXTRA)
split = 0
for a in manifest['assets']:
    if 'parts' in a:
        split += 1
        paths = [site / part['path'] for part in a['parts']]
        covered.update(part['path'] for part in a['parts'])
        if any(not p.is_file() for p in paths):
            problems.append(f"{a['path']}: missing part"); continue
        for part, p in zip(a['parts'], paths):
            if p.stat().st_size != part['size'] or sha([p]) != part['sha256']:
                problems.append(f"{part['path']}: part bytes differ from catalog")
        if sum(p.stat().st_size for p in paths) != a['size'] or sha(paths) != a['sha256']:
            problems.append(f"{a['path']}: reassembled parts do not match SHA-256")
    else:
        covered.add(a['path'])
        p = site / a['path']
        if not p.is_file() or p.stat().st_size != a['size'] or sha([p]) != a['sha256']:
            problems.append(f"{a['path']}: missing or differs from catalog")
stray = sorted(set(files) - covered)
if stray:
    problems.append('uncatalogued files: ' + ', '.join(stray[:10]))
print(f"cloudflare check: {len(files)} files, {total / 1e6:.1f} MB, largest {biggest[0]} "
      f"{biggest[1].stat().st_size / 1024 / 1024:.2f} MiB, {split} split asset(s), revision {manifest['revision'][:16]}")
if problems:
    print('FAILED:', *problems, sep='\n  ')
    sys.exit(1)
print('cloudflare check: OK (all files <= 25 MiB, < 20,000 files, SHA-256 verified)')
