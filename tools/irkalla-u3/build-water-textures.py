#!/usr/bin/env python3
"""U3 — Hubur River: water texture production (the uploaded packs are only read, never changed or extracted).

  python3 tools/irkalla-u3/build-water-textures.py [--preview DIR]

Inputs (assets/, read straight out of the archives; only the maps listed here are decoded):
  water-ocean-normal-map-1k-pbr.zip   normal.png  (OpenGL +Y, 1024²)         → broad, slow swell normal
  water-water-surface-1k-pbr.zip      normal.png  (OpenGL +Y, 1024²)         → fine ripple normal
  Foam001_1K-PNG.zip                  Foam001_1K-PNG_Opacity.png (1024², L)  → foam mask
  Water_Noise_1K.png.png              (1024², RGBA)                          → variation / anti-tiling noise

Outputs (assets/irkalla/u3/), channel packed, linear data (NoColorSpace in the game), lossless PNG, RGB only
(no alpha: browsers may premultiply an image's alpha on decode, which would corrupt packed data):
  water-swell.png    R,G = swell normal X,Y (OpenGL, 0.5 = flat)   B = foam mask
  water-ripple.png   R,G = ripple slope X,Y (from the height map)   B = noise (contrast-normalised)
  water.json         provenance, means, sizes

The ripple pack's normal is quantised to ~30 levels per axis, so its slopes are rebuilt from the same pack's
height map (wrap-around smoothing and differences keep the tile seamless); every other operation is per texel.
The game never loads the archives (they stay out of the Pages bundle, .github/pages/exclude.txt).
"""
import argparse, io, json, os, zipfile
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
A = lambda *p: os.path.join(ROOT, 'assets', *p)
ap = argparse.ArgumentParser(); ap.add_argument('--preview', default=None)
args = ap.parse_args()
OUT = A('irkalla', 'u3'); os.makedirs(OUT, exist_ok=True)

def from_zip(archive, member, mode):
    with zipfile.ZipFile(A(archive)) as z:
        return Image.open(io.BytesIO(z.read(member))).convert(mode)

swell = np.asarray(from_zip('water-ocean-normal-map-1k-pbr.zip', 'water-ocean-normal-map-1k-pbr/normal.png', 'RGB')).astype(np.float32) / 255
ripple = np.asarray(from_zip('water-water-surface-1k-pbr.zip', 'water-water-surface-1k-pbr/normal.png', 'RGB')).astype(np.float32) / 255
foam = np.asarray(from_zip('Foam001_1K-PNG.zip', 'Foam001_1K-PNG_Opacity.png', 'L')).astype(np.float32) / 255
noise = np.asarray(Image.open(A('Water_Noise_1K.png.png')).convert('L')).astype(np.float32) / 255
assert swell.shape[:2] == ripple.shape[:2] == foam.shape == noise.shape == (1024, 1024)

# normals: unpack, renormalise (8-bit sources), keep X / Y only (Z is rebuilt in the shader)
def xy(n):
    v = n * 2 - 1
    v /= np.linalg.norm(v, axis=2, keepdims=True) + 1e-6
    return v[..., 0], v[..., 1]
# Seamless tiling: the packs are not periodic at every border (the swell normal has a seam row, the ripple
# height jumps ~23 levels at both borders). Per axis, the map is cross-faded with its half-period roll near
# the borders: at a border the rolled copy (continuous there) is used, in the middle the original (where the
# rolled copy has its own seam). One axis at a time keeps the first axis seamless during the second.
def seamless(img, band=0.22):
    n = img.shape[0]
    t = np.abs(np.arange(n) / (n - 1) * 2 - 1)                    # 0 in the middle, 1 at the borders
    w = np.clip((t - (1 - 2 * band)) / band, 0, 1); w = w * w * (3 - 2 * w)
    shape = (1, n) + (1,) * (img.ndim - 2)
    out = img * (1 - w.reshape(shape)) + np.roll(img, n // 2, axis=1) * w.reshape(shape)
    shape = (n, 1) + (1,) * (img.ndim - 2)
    return out * (1 - w.reshape(shape)) + np.roll(out, n // 2, axis=0) * w.reshape(shape)
sx, sy = xy(swell)
sxy = seamless(np.dstack([sx, sy]))
sx, sy = sxy[..., 0], sxy[..., 1]
# ripple: the pack's own normal is quantised to ~30 levels per axis (terraces once its gain is raised), so the
# slopes are rebuilt from the same pack's height map (126 levels, the same shapes), lightly smoothed, central
# differences inside the tile; the border seam is then removed like the swell's.
# Orientation as the supplied map: x = -dH/du, y = +dH/drow (OpenGL +Y up).
h = np.asarray(from_zip('water-water-surface-1k-pbr.zip', 'water-water-surface-1k-pbr/height.png', 'L')).astype(np.float32)
def blur(img, sigma):
    r = int(3 * sigma + 1); k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    pad = np.pad(img, r, mode='reflect')
    out = sum(w * pad[:, r + s: r + s + img.shape[1]] for s, w in zip(range(-r, r + 1), k))
    return sum(w * out[r + s: r + s + img.shape[0], :] for s, w in zip(range(-r, r + 1), k))
h = blur(h, 1.3)
gy, gx = np.gradient(h)
rxy = seamless(np.dstack([-gx, gy]))
rx, ry = rxy[..., 0], rxy[..., 1]
_, ref_y = xy(ripple)
CORR = float(np.corrcoef(ry.ravel(), ref_y.ravel())[0, 1])
# gain: the 99.5th percentile of the slope fills ~0.85 of the 8-bit range; the shader sets the strength
r_mag = np.sqrt(rx * rx + ry * ry)
RIPPLE_GAIN = float(0.85 / max(np.percentile(r_mag, 99.5), 1e-6))
rx, ry = np.clip(rx * RIPPLE_GAIN, -1, 1), np.clip(ry * RIPPLE_GAIN, -1, 1)
# foam: the opacity mask, levels stretched (its mean is low: lacy foam, mostly open)
f_lo, f_hi = np.percentile(foam, 2), np.percentile(foam, 99.6)
foam = np.clip((foam - f_lo) / max(f_hi - f_lo, 1e-3), 0, 1)
# noise: normalised to a full 0–1 range around its median (variation, not a picture)
n_lo, n_hi = np.percentile(noise, 1), np.percentile(noise, 99)
noise = np.clip((noise - n_lo) / max(n_hi - n_lo, 1e-3), 0, 1)

q = lambda v: np.clip(np.round(v * 255), 0, 255).astype(np.uint8)
enc = lambda v: q(v * 0.5 + 0.5)
swell_img = np.dstack([enc(sx), enc(sy), q(foam)])
ripple_img = np.dstack([enc(rx), enc(ry), q(noise)])
report = {}
for name, img in (('water-swell.png', swell_img), ('water-ripple.png', ripple_img)):
    path = os.path.join(OUT, name)
    Image.fromarray(img, 'RGB').save(path, optimize=True, compress_level=9)
    report[name] = os.path.getsize(path)
meta = {
  'generated': 'tools/irkalla-u3/build-water-textures.py',
  'licence': 'CC0 (uploaded packs)',
  'size': 1024,
  'swell': {'channels': 'RG normal xy (OpenGL +Y), B foam mask', 'gain': 1.0},
  'ripple': {'channels': 'RG slope xy (OpenGL +Y, rebuilt from the height map) normalised, B noise',
             'correlation': round(CORR, 3)},
  'foamMean': round(float(foam.mean()), 4), 'noiseMean': round(float(noise.mean()), 4),
  'bytes': report
}
json.dump(meta, open(os.path.join(OUT, 'water.json'), 'w'), indent=1)
print(json.dumps(meta, indent=1))
if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    Image.fromarray(np.hstack([swell_img, ripple_img])).resize((1024, 512)).save(os.path.join(args.preview, 'water-maps.jpg'), quality=88)
