#!/usr/bin/env python3
"""U2 — Returnless Road: terrain layer production from the two uploaded material sheets (only read).

  python3 tools/irkalla-u2/build-terrain-layers.py --basisu /path/to/basisu [--preview DIR]

  assets/خامات الجبال 11.PNG   3 × 2 rock tiles (black frame, rounded corners)
  assets/خامات ارضية 22.PNG    3 × 2 ground tiles (thin dark dividers)

Each tile is cut on its own (inset past the frame / divider and the rounded corners), at its native resolution
(rock 432², ground 500²), then:
  • de-lit: the broad baked shading is divided out (luminance over its heavy blur), colour kept;
  • made seamless by image quilting: an interior patch covers each wrap seam, joined by minimum-error
    boundary cuts (the join follows cracks and stone outlines, no blur, no mirrored motif);
  • NRH: normal (xy, from a band-passed luminance height), roughness (from cavities), height (A).
Outputs (assets/irkalla/u2/):
  terrain-rock-albedo.ktx2 / terrain-rock-nrh.ktx2      2D arrays, 6 layers, UASTC + mips (sRGB / linear)
  terrain-ground-albedo.ktx2 / terrain-ground-nrh.ktx2  2D arrays, 6 layers, UASTC + mips
  terrain-layers.json                                    names, roles, mean colours (linear) for distance
"""
import argparse, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
A = lambda *p: os.path.join(ROOT, 'assets', *p)
ap = argparse.ArgumentParser(); ap.add_argument('--basisu', required=True); ap.add_argument('--preview', default=None)
args = ap.parse_args()
OUT = A('irkalla', 'u2'); tmp = tempfile.mkdtemp(prefix='u2layers-')
if args.preview: os.makedirs(args.preview, exist_ok=True)

# (name, role, column box, row box, inset)
ROCK_SHEET, GROUND_SHEET = A('خامات الجبال 11.PNG'), A('خامات ارضية 22.PNG')
ROCK = [('fractured-vertical', 'sharp cliffs: vertical broken rock'), ('sedimentary-beds', 'mountain faces: layered sedimentary rock'),
        ('dark-cracked', 'prominent masses: dark cracked rock'), ('eroded', 'weathered faces: eroded rock'),
        ('sharp-fractured', 'crests and edges: sharply fractured rock'), ('rocky-soil', 'slopes and mountain feet: rocky soil')]
GROUND = [('cracked-earth', 'dry plazas'), ('compact-soil', "Sîn's road: compact dry soil"), ('rubble', 'mountain feet: rock rubble'),
          ('bedrock', 'hard ground: exposed rock'), ('sand-dust', 'hollows: sand and dust'), ('fine-gravel', 'road edges: soil and gravel')]
ROCK_COLS, ROCK_ROWS = [(23, 470), (500, 947), (977, 1424)], [(64, 513), (554, 1003)]
GROUND_COLS, GROUND_ROWS = [(0, 508), (513, 1022), (1027, 1535)], [(0, 509), (514, 1023)]

def cut(sheet, cols, rows, size, inset):
    img = Image.open(sheet).convert('RGB'); out = []
    for r in rows:
        for c in cols:
            x0, y0 = c[0] + inset, r[0] + inset
            out.append(img.crop((x0, y0, x0 + size, y0 + size)))
    return out

def delight(img):
    a = np.asarray(img).astype(np.float32) / 255
    lum = a @ np.array([0.299, 0.587, 0.114], np.float32)
    n = a.shape[0]
    blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(n / 5))).astype(np.float32) / 255
    ratio = (lum.mean() + 1e-3) / (blur + 1e-3)
    a = a * np.clip(ratio, 0.6, 1.6)[..., None] ** 0.85
    return np.clip(a, 0, 1)

def height_of(a):
    lum = a @ np.array([0.299, 0.587, 0.114], np.float32)
    im = Image.fromarray((np.clip(lum, 0, 1) * 255).astype(np.uint8))
    fine = np.asarray(im.filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32) / 255
    broad = np.asarray(im.filter(ImageFilter.GaussianBlur(22))).astype(np.float32) / 255
    return np.clip((fine - broad) * 2.4 + 0.5, 0, 1)

def min_cut(err):
    """Minimum-error vertical path through an overlap (dynamic programming, 8-connected)."""
    hgt, w = err.shape
    E = err.copy(); back = np.zeros((hgt, w), np.int32)
    for y in range(1, hgt):
        prev = E[y - 1]
        left = np.concatenate([[np.inf], prev[:-1]]); right = np.concatenate([prev[1:], [np.inf]])
        stack = np.stack([left, prev, right]); k = stack.argmin(0)
        E[y] += stack[k, np.arange(w)]; back[y] = np.arange(w) + k - 1
    path = np.zeros(hgt, np.int32); path[-1] = int(E[-1].argmin())
    for y in range(hgt - 1, 0, -1): path[y - 1] = back[y, path[y]]
    return path

def seamless(a, band):
    """Image quilting across the wrap seams. The tile is rolled by half so its edge seam runs through the middle;
    a patch from the tile's continuous interior covers that seam, joined on both sides by minimum-error boundary
    cuts (the join follows cracks and stone outlines), then rolled back. Horizontal, then vertical."""
    n = a.shape[0]; B = band; O = max(8, B // 2)
    out = a.copy()
    for axis in (1, 0):
        img = out if axis == 1 else out.transpose(1, 0, 2)
        R = np.roll(img, n // 2, 1)                       # seam at column n/2
        x0 = n // 2 - B
        # the interior strip (2B wide, away from the seam) whose borders best match the seam's two sides
        best, c0 = np.inf, B
        for c in range(B, n - 3 * B, 6):
            e = ((R[:, x0:x0 + O] - img[:, c:c + O]) ** 2).sum() + ((R[:, x0 + 2 * B - O:x0 + 2 * B] - img[:, c + 2 * B - O:c + 2 * B]) ** 2).sum()
            if e < best: best, c0 = e, c
        P = img[:, c0:c0 + 2 * B]
        res = R.copy(); res[:, x0:x0 + 2 * B] = P
        mask = np.zeros((n, 2 * B), np.float32)             # 1 = patch
        mask[:, O:2 * B - O] = 1
        for side in (0, 1):
            ov = slice(0, O) if side == 0 else slice(2 * B - O, 2 * B)
            Rv, Pv = R[:, x0:x0 + 2 * B][:, ov], P[:, ov]
            path = min_cut(((Rv - Pv) ** 2).sum(-1))
            cols = np.arange(O)[None, :]
            m = (cols >= path[:, None]) if side == 0 else (cols < path[:, None])
            # 2 px feather across the cut
            m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32) / 255
            mask[:, ov] = m
        Rw = R[:, x0:x0 + 2 * B]
        res[:, x0:x0 + 2 * B] = Rw * (1 - mask[..., None]) + P * mask[..., None]
        res = np.roll(res, -(n // 2), 1)
        out = res if axis == 1 else res.transpose(1, 0, 2)
    return out

def nrh(a, rough, strength):
    h = height_of(a)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    r = np.clip(rough + (0.5 - h) * 0.14, 0.55, 1.0)
    return np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, r, h], -1)

def basisu(files, out, *flags):
    r = subprocess.run([args.basisu, *flags, '-ktx2', '-output_file', out] + files, capture_output=True, text=True)
    if r.returncode: sys.exit('basisu: ' + r.stdout[-600:] + r.stderr[-600:])
    return os.path.getsize(out)

report = {'rock': [], 'ground': []}
for kind, sheet, cols, rows, size, inset, names, rough, strength in [
        ('rock', ROCK_SHEET, ROCK_COLS, ROCK_ROWS, 432, 8, ROCK, 0.86, 3.2),
        ('ground', GROUND_SHEET, GROUND_COLS, GROUND_ROWS, 500, 4, GROUND, 0.93, 2.4)]:
    alb_files, nrh_files = [], []
    for i, (tile, (name, role)) in enumerate(zip(cut(sheet, cols, rows, size, inset), names)):
        a = seamless(delight(tile), band=size // 12)
        f = os.path.join(tmp, '%s-alb-%d.png' % (kind, i)); Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(f); alb_files.append(f)
        g = os.path.join(tmp, '%s-nrh-%d.png' % (kind, i)); Image.fromarray((nrh(a, rough, strength) * 255 + 0.5).astype(np.uint8), 'RGBA').save(g); nrh_files.append(g)
        lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).reshape(-1, 3).mean(0)
        report[kind].append({'layer': i, 'name': name, 'role': role, 'size': size, 'meanLinear': [round(float(v), 4) for v in lin]})
        if args.preview:
            Image.fromarray((np.tile(a, (2, 2, 1)) * 255).astype(np.uint8)).save(os.path.join(args.preview, '%s-%d-%s.jpg' % (kind, i, name)), quality=90)
    report[kind + '-albedo.ktx2'] = basisu(alb_files, os.path.join(OUT, 'terrain-%s-albedo.ktx2' % kind), '-tex_array', '-uastc', '-uastc_level', '2', '-uastc_rdo_l', '0.8', '-mipmap', '-srgb')
    report[kind + '-nrh.ktx2'] = basisu(nrh_files, os.path.join(OUT, 'terrain-%s-nrh.ktx2' % kind), '-tex_array', '-uastc', '-uastc_level', '2', '-mipmap', '-linear')
json.dump(report, open(os.path.join(OUT, 'terrain-layers.json'), 'w'), indent=1, ensure_ascii=False)
print(json.dumps({k: v for k, v in report.items() if k.endswith('ktx2')}, indent=1))
