#!/usr/bin/env python3
"""Parity of a clean release against the approved build (tools/release/trace-areas.cjs captures of both).

python3 tools/release/compare-release.py ORIGINAL_TRACE_DIR RELEASE_TRACE_DIR [OUT_DIR] [RELEASE_SITE_DIR]

Per scenario (main menu + every area entered through the Developer Hub):
  status        ready / menu in both
  assets        the set of same-origin files requested (loading parity), and any 4xx / 5xx in the release; a file the
                original requested and the release run did not is split into 'absent from the release' (a failure)
                and 'not requested in this run' (streaming / prefetch timing; the file is in the release)
  errors        page / console errors present in the release only
  scene         object, mesh, material and texture counts and the mesh-name digest
  render        draw calls, triangles, renderer geometries / textures, memory estimate (CPU / GPU MB), load seconds
  image         screenshot difference: mean absolute difference (0-255), share of pixels off by > 24, PSNR, and the
                PSNR at 1/8 size (insensitive to the one or two pixels of camera drift of the idle hero / camera
                smoothing, which on the palace's fine patterns alone drops the full-size PSNR below 20)
Animated details (fire, dust, water, the hero's idle) differ between any two captures, so the image check reports
a small non-zero difference even for identical builds; draw calls and triangles move with what is on screen.
Writes OUT_DIR/parity.json and OUT_DIR/<scenario>.jpg (original | release | difference x4) for flagged scenarios.
"""
import json, math, os, sys
from PIL import Image, ImageChops
import numpy as np

a_dir, b_dir = sys.argv[1], sys.argv[2]
out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(b_dir, 'parity')
site = sys.argv[4] if len(sys.argv) > 4 else None
os.makedirs(out, exist_ok=True)
A = json.load(open(os.path.join(a_dir, 'trace.json')))['scenarios']
B = json.load(open(os.path.join(b_dir, 'trace.json')))['scenarios']
strip = lambda reqs: {p.split('?')[0]: s for p, s in reqs.items()}
rows, fails = [], []
for sid in A:
    if sid not in B: rows.append({'id': sid, 'missing_in_release_run': True}); fails.append(sid); continue
    a, b = A[sid], B[sid]
    ra, rb = strip(a['requests']), strip(b['requests'])
    ok_a = {p for p, s in ra.items() if s < 400}; ok_b = {p for p, s in rb.items() if s < 400}
    bad_b = sorted(p + ' ' + str(s) for p, s in rb.items() if s >= 400 and ra.get(p, 0) < 400)
    new_err = [e for e in b['errors'] if e not in a['errors']]
    sa, sb = a['snap'].get('scene', {}), b['snap'].get('scene', {})
    img = None
    pa, pb = os.path.join(a_dir, sid + '.jpg'), os.path.join(b_dir, sid + '.jpg')
    if os.path.exists(pa) and os.path.exists(pb):
        x = np.asarray(Image.open(pa).convert('RGB'), dtype=np.float32); y = np.asarray(Image.open(pb).convert('RGB'), dtype=np.float32)
        if x.shape == y.shape:
            d = np.abs(x - y); mse = float((d ** 2).mean())
            img = {'mad': round(float(d.mean()), 2), 'off24': round(float((d.max(axis=2) > 24).mean() * 100), 2), 'psnr': round(10 * math.log10(255 ** 2 / mse), 1) if mse > 0 else 99}
            sm = lambda p: np.asarray(Image.open(p).convert('RGB').resize((x.shape[1] // 8, x.shape[0] // 8), Image.BOX), dtype=np.float32)
            m8 = float(((sm(pa) - sm(pb)) ** 2).mean()); img['psnr8'] = round(10 * math.log10(255 ** 2 / m8), 1) if m8 > 0 else 99
    row = {
        'id': sid, 'status': [a['status'], b['status']],
        'assets': {'original': len(ok_a), 'release': len(ok_b), 'onlyRelease': sorted(ok_b - ok_a)[:20],
                   'absentFromRelease': sorted(p for p in ok_a - ok_b if site and not os.path.isfile(os.path.join(site, p))),
                   'notRequestedInThisRun': sorted(p for p in ok_a - ok_b if not site or os.path.isfile(os.path.join(site, p)))[:20]},
        'httpErrors': bad_b[:20], 'newErrors': new_err[:10],
        'scene': {k: [sa.get(k), sb.get(k)] for k in ('objects', 'meshes', 'visibleMeshes', 'materials', 'textures')},
        'meshDigest': [a.get('meshDigest'), b.get('meshDigest')],
        'render': {k: [a['snap'].get(k), b['snap'].get(k)] for k in ('calls', 'triangles', 'geometries', 'rendererTextures')},
        'memory': [a['snap'].get('est'), b['snap'].get('est')], 'seconds': [a['seconds'], b['seconds']], 'image': img}
    flags = []
    if b['status'] != a['status']: flags.append('status')
    if row['assets']['absentFromRelease'] or not site and ok_a - ok_b: flags.append('assets-missing')
    if bad_b: flags.append('http-errors')
    if new_err: flags.append('new-errors')
    if a.get('meshDigest') != b.get('meshDigest') and a['status'] == b['status'] == 'ready' and not (ok_a ^ ok_b): flags.append('scene-digest')
    if img and img['psnr8'] < 24 and a['status'] == b['status']: flags.append('image')
    row['flags'] = flags
    if flags:
        fails.append(sid)
        if img:
            x = Image.open(pa).convert('RGB'); y = Image.open(pb).convert('RGB')
            diff = ImageChops.difference(x, y).point(lambda v: min(255, v * 4))
            canvas = Image.new('RGB', (x.width * 3, x.height)); canvas.paste(x, (0, 0)); canvas.paste(y, (x.width, 0)); canvas.paste(diff, (x.width * 2, 0))
            canvas.save(os.path.join(out, sid + '.jpg'), quality=80)
    rows.append(row)
summary = {'scenarios': len(rows), 'flagged': fails, 'absentFromRelease': sorted({p for r in rows for p in r.get('assets', {}).get('absentFromRelease', [])}),
           'sameRequestSet': sum(1 for r in rows if 'assets' in r and not r['assets']['notRequestedInThisRun'] and not r['assets']['onlyRelease']),
           'httpErrorsInRelease': sum(len(r.get('httpErrors', [])) for r in rows), 'sceneDigestEqual': sum(1 for r in rows if r.get('meshDigest', [0, 1])[0] == r.get('meshDigest', [0, 1])[1])}
json.dump({'summary': summary, 'rows': rows}, open(os.path.join(out, 'parity.json'), 'w'), ensure_ascii=False, indent=1)
print(json.dumps(summary, ensure_ascii=False))
for r in rows:
    if r.get('flags'): print('FLAG', r['id'], r['flags'], r['status'], r.get('assets', {}).get('absentFromRelease', [])[:3], r.get('httpErrors', [])[:3], r.get('newErrors', [])[:2], r.get('image'))
sys.exit(1 if fails else 0)
