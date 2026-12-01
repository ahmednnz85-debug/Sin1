#!/usr/bin/env python3
"""U2 — Returnless Road: texture production (the uploaded originals are only read, never changed).

  python3 tools/irkalla-u2/build-textures.py --basisu /path/to/basisu [--preview DIR]

Inputs (assets/):
  اثاث طريق اللاعودة.glb    the relic pack: its 2048 base colour and normal atlases
  سماء مملكة اركالا.PNG      the kingdom sky (equirectangular 2:1)

Outputs (assets/irkalla/):
  u2/props-basecolor.ktx2  2048², UASTC sRGB + mips (inscriptions, faces: detail-sensitive)
  u2/props-normal.ktx2     2048², UASTC linear + mips, normal-map tuned
  sky.ktx2                 2048 × 1024, ETC1S sRGB, seam-blended, poles settled  (shared by every Irkalla area)
  sky.json                 sun direction (from the brightest region), sun / horizon / zenith colours
The pack's metal-roughness map is flat (roughness ≈ 0.72, metal ≈ 0): it is replaced by constants.
The terrain layers come from the two later sheets: tools/irkalla-u2/build-terrain-layers.py.
"""
import argparse, io, json, os, struct, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
A = lambda *p: os.path.join(ROOT, 'assets', *p)
ap = argparse.ArgumentParser()
ap.add_argument('--basisu', required=True)
ap.add_argument('--preview', default=None)
args = ap.parse_args()
OUT = A('irkalla', 'u2'); os.makedirs(OUT, exist_ok=True)
PREV = args.preview
if PREV: os.makedirs(PREV, exist_ok=True)
tmp = tempfile.mkdtemp(prefix='u2tex-')

def basisu(inputs, out, *flags):
    cmd = [args.basisu, *flags, '-ktx2', '-output_file', out] + inputs
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0: sys.exit('basisu failed: ' + r.stdout[-800:] + r.stderr[-800:])
    return os.path.getsize(out)

report = {}

# ---------------------------------------------------------------- relic atlases from the GLB
b = open(A('اثاث طريق اللاعودة.glb'), 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + jl]); off = 20 + jl + 8
imgs = []
for im in j['images']:
    bv = j['bufferViews'][im['bufferView']]
    imgs.append(Image.open(io.BytesIO(b[off + bv.get('byteOffset', 0): off + bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB'))
base, normal = imgs[0], imgs[1]
fb, fn = os.path.join(tmp, 'base.png'), os.path.join(tmp, 'normal.png')
base.save(fb); normal.save(fn)
report['source'] = {'basecolor.jpg': j['bufferViews'][j['images'][0]['bufferView']]['byteLength'],
                    'normal.jpg': j['bufferViews'][j['images'][1]['bufferView']]['byteLength'],
                    'metalRoughness.jpg (dropped: flat)': j['bufferViews'][j['images'][2]['bufferView']]['byteLength']}
report['props-basecolor.ktx2'] = basisu([fb], os.path.join(OUT, 'props-basecolor.ktx2'), '-uastc', '-uastc_level', '2', '-uastc_rdo_l', '0.5', '-mipmap', '-srgb')
report['props-normal.ktx2'] = basisu([fn], os.path.join(OUT, 'props-normal.ktx2'), '-uastc', '-uastc_level', '2', '-mipmap', '-linear', '-normal_map')

# ---------------------------------------------------------------- the kingdom sky
sky = Image.open(A('سماء مملكة اركالا.PNG')).convert('RGB').resize((2048, 1024), Image.LANCZOS)
s = np.asarray(sky).astype(np.float32)
W = s.shape[1]
# wrap seam: blend the last and first 48 columns toward their shared average
k = 48
edge = (s[:, :k][:, ::-1] + s[:, W - k:]) * 0.5
for c in range(k):
    t = (c + 1) / (k + 1)
    s[:, W - k + c] = s[:, W - k + c] * (1 - t) + edge[:, k - 1 - c] * t
    s[:, k - 1 - c] = s[:, k - 1 - c] * (1 - t) + edge[:, k - 1 - c] * t
# poles: each of the top / bottom 6 % of rows converges to its row mean (no pinched swirl)
rows = int(s.shape[0] * 0.06)
for r in range(rows):
    t = 1 - r / rows
    for rr in (r, s.shape[0] - 1 - r):
        s[rr] = s[rr] * (1 - t * t) + s[rr].mean(0) * (t * t)
sky = Image.fromarray(np.clip(s, 0, 255).astype(np.uint8))
fs = os.path.join(tmp, 'sky.png'); sky.save(fs)
# ETC1S: the sky is soft (clouds, light shafts); measured 37.4 dB vs 41.4 dB for UASTC, no visible difference,
# a fifth of the download and half the GPU memory (ETC1 / BC1 4 bpp instead of ASTC / BC7 8 bpp)
report['sky.ktx2'] = basisu([fs], A('irkalla', 'sky.ktx2'), '-q', '255', '-srgb', '-y_flip')   # image top at v = 1 (equirect)
# sun: the brightest broad region (blurred luminance)
lum = np.asarray(sky.convert('L').filter(ImageFilter.GaussianBlur(18))).astype(np.float32)
v, u = np.unravel_index(np.argmax(lum), lum.shape)
sun_u, sun_v = (u + 0.5) / lum.shape[1], (v + 0.5) / lum.shape[0]
patch = s[max(0, v - 30):v + 30, max(0, u - 30):u + 30].reshape(-1, 3).mean(0) / 255
horizon = s[int(s.shape[0] * 0.47):int(s.shape[0] * 0.53)].reshape(-1, 3).mean(0) / 255
zenith = s[:int(s.shape[0] * 0.15)].reshape(-1, 3).mean(0) / 255
meta = {'sunUV': [round(sun_u, 4), round(sun_v, 4)], 'sun': patch.round(3).tolist(), 'horizon': horizon.round(3).tolist(), 'zenith': zenith.round(3).tolist(),
        'mapping': 'equirectangular, three.js EquirectangularReflectionMapping (u = atan2(dir.z, dir.x) / 2π + 0.5, v = asin(dir.y) / π + 0.5, image top = up)'}
json.dump(meta, open(A('irkalla', 'sky.json'), 'w'), indent=1)
if PREV: sky.resize((1024, 512)).save(os.path.join(PREV, 'sky-processed.jpg'), quality=88)
report['sky'] = meta
print(json.dumps(report, indent=1))
json.dump(report, open(os.path.join(OUT, 'textures.json'), 'w'), indent=1)
