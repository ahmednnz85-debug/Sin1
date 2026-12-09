#!/usr/bin/env python3
"""Abzu M1 (the arrival dock): the ground's six textures and the kingdom's sky, from the uploads (kept untouched).

Sources (assets/):
  خامه1.PNG … خامه6.PNG     the six approved ground photographs (1254²): leaf litter, dirt with tufts, stony soil,
                             worn turf over soil, dark mud, grass (named so in the set: leaves, dirt, gravel, worn,
                             mud, grass)
  سماء مملكة الابزو.png      the Abzu sky: an equirectangular panorama (2:1)

Output (assets/abzu/m1/):
  ground-albedo.jpg  ground-pbr.jpg   6 × 512² layers in a 2 × 3 grid, the A1 cladding's packing (abzu-a1-textures.py):
                                      albedo sRGB; pbr R/G the normal (OpenGL), B roughness; each layer flipped
  abzu-sky.jpg                        the panorama at 2048 × 1024, remapped so its horizon is the equator (the upload
                                      draws it at 68 % down); the top rows eased to one colour so the pole does not pinch
  m1-textures.json                    the ground set (read by abzu-arrival-cladding.js); the sky: size, its sun (u, v),
                                      its horizon, zenith, haze and sun-glow colours (abzu-world.js lights and fogs by them)

Each ground layer: the sheet's broad light flattened, made seamless by image quilting (tools/r3-stair-textures.py),
calibrated to a daylight albedo (the photographs are shaded: ≈ 5 % linear), then a height from band-passed luminance
→ normal, roughness from the material (wet mud lower, grass and litter high).

Usage: python3 tools/abzu-m1-textures.py [--preview <dir>]
"""
import argparse, importlib.util, json, math, os, sys
import numpy as np
from PIL import Image, ImageFile
ImageFile.MAXBLOCK = 1 << 25                       # optimised JPEGs of a whole sheet: one buffer (libjpeg cannot suspend)

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
OUT = os.path.join(ROOT, 'assets', 'abzu', 'm1')
_a1 = importlib.util.spec_from_file_location('a1tex', os.path.join(ROOT, 'tools', 'abzu-a1-textures.py'))
A1 = importlib.util.module_from_spec(_a1); _a1.loader.exec_module(A1)

# the layers, their source, normal strength and base roughness (the order the shader's splat relies on)
# the layers: source, normal strength, base roughness, albedo (linear luminance) the layer is calibrated to. The
# photographs were taken in shade (≈ .05): soil and turf in daylight sit near .12-.18, wet mud lower. The order is the
# one the shader's splat relies on.
GROUND = [('leaves', 'خامه1.PNG', 6., .92, .13), ('dirt', 'خامه2.PNG', 5., .9, .16), ('gravel', 'خامه3.PNG', 6.5, .88, .17),
          ('worn', 'خامه4.PNG', 5.5, .93, .14), ('mud', 'خامه5.PNG', 4.5, .62, .085), ('grass', 'خامه6.PNG', 5., .95, .13)]
SKY = 'سماء مملكة الابزو.png'


def src(name):
    return np.asarray(Image.open(os.path.join(ROOT, 'assets', name)).convert('RGB'), np.float32) / 255.


def ground_layer(img, strength, rough, albedo):
    t = A1.tile_stone(img, size=512, keep=.5, overlap=96)
    lin = t ** 2.2
    t = np.clip(lin * (albedo / float((lin.reshape(-1, 3).mean(0) * [.2126, .7152, .0722]).sum())), 0, 1) ** (1 / 2.2)
    hgt = A1.height_of(t, True, fine=.9, broad=18.)
    nxy = A1.normal_xy(hgt, strength, True)
    cavity = A1.gauss(hgt, 4.) - hgt
    ao = np.clip(1 - np.maximum(cavity, 0) * 1.5, .5, 1)
    L = A1.lum(t)
    r = np.clip(rough + .06 * (1 - L / (L.max() + 1e-6)) - .05 * np.maximum(-cavity, 0), .35, 1.)
    return t * (1 - .5 * (1 - ao))[..., None], np.concatenate([nxy, r[..., None]], -1), t


SUN_YAW = 100.   # the world yaw (0 = +z, 90 = +x) the sun is turned to: the A1 axis (θ 130°) less 30°, so from the gate
                 # it sets over the sea beyond the harbour and from the quay it lights the terraces from behind the boat
HORIZON = .68     # the source's horizon row (sea and far land meet the sky): the picture is not a true equirectangular


def sky():
    """The panorama remapped so its horizon lies on the equator (rows above stretched over the upper hemisphere, the
    land and sea below over the lower), the pole eased to one colour; its sun (the brightest blob) and horizon colour."""
    src_im = np.asarray(Image.open(os.path.join(ROOT, 'assets', SKY)).convert('RGB').resize((2048, 1024), Image.LANCZOS), np.float32)
    H = src_im.shape[0]
    v = (np.arange(H) + .5) / H
    sv = np.where(v < .5, v / .5 * HORIZON, HORIZON + (v - .5) / .5 * (1 - HORIZON)) * H - .5
    i0 = np.clip(np.floor(sv).astype(int), 0, H - 1); i1 = np.clip(i0 + 1, 0, H - 1); f = (sv - np.floor(sv))[:, None, None]
    a = src_im[i0] * (1 - f) + src_im[i1] * f
    # the upload is not seamless: its right edge does not meet its left. The step is spread over 240 px either side
    # (each side takes half of the row's difference, smoothed down the rows), then the last 24 px are cross-faded with
    # the far side mirrored so no hard column is left.
    K, X = 240, 24
    edge = lambda cols: A1.gauss(a[:, cols].mean(1) / 255., 6.) * 255.
    d = edge(slice(-4, None)) - edge(slice(0, 4))
    ramp = (1 - np.arange(K) / K) ** 2
    a[:, :K] += d[:, None, :] * .5 * ramp[None, :, None]
    a[:, -K:] -= d[:, None, :] * .5 * ramp[::-1][None, :, None]
    w = (.5 * (1 - np.arange(X) / X))[None, :, None]
    left, right = a[:, :X].copy(), a[:, -X:][:, ::-1].copy()
    a[:, :X] = left * (1 - w) + right * w
    a[:, -X:] = (right * (1 - w) + left * w)[:, ::-1]
    top = a[:8].reshape(-1, 3).mean(0)
    n = int(H * .06)
    w = (1 - np.linspace(0, 1, n)) ** 2
    a[:n] = a[:n] * (1 - w[:, None, None]) + top * w[:, None, None]
    # the sun: the peak of the blurred brightness above the horizon (white clouds are bright too, but not a 40 px blob
    # of it); then the picture is turned about the vertical so the sun stands at SUN_YAW (a turn of an equirectangular
    # picture is a roll of its columns, so nothing is resampled). u, v as three.js reads an equirectangular map: u 0 at
    # -x, .25 at -z, .5 at +x, .75 at +z; v 1 at the top.
    L = A1.gauss(a[: H // 2].mean(-1) / 255., 12.)
    sy, sx = np.unravel_index(np.argmax(L), L.shape)
    want = (math.atan2(math.cos(math.radians(SUN_YAW)), math.sin(math.radians(SUN_YAW))) / (2 * math.pi) + .5) % 1
    shift = int(round((want - (sx + .5) / a.shape[1]) * a.shape[1]))
    a = np.roll(a, shift, axis=1)
    sun_u, sun_v = ((sx + shift + .5) / a.shape[1]) % 1, 1 - (sy + .5) / H
    Image.fromarray(np.clip(a + .5, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'abzu-sky.jpg'), quality=88, subsampling=2, optimize=True)
    band = a[int(H * .49):int(H * .51)].reshape(-1, 3)
    horizon = (np.median(band, 0) / 255).round(3).tolist()
    zenith = (a[int(H * .12):int(H * .2)].reshape(-1, 3).mean(0) / 255).round(3).tolist()
    # haze: the far land at the horizon all round (the fog colour); glow: the ring round the sun's disc (the light's hue)
    haze = (a[int(H * .47):int(H * .51)].reshape(-1, 3).mean(0) / 255).round(3).tolist()
    yy, xx = np.mgrid[0:H, 0:a.shape[1]]
    cx, cy = sun_u * a.shape[1] - .5, (1 - sun_v) * H - .5
    dx = np.minimum(np.abs(xx - cx), a.shape[1] - np.abs(xx - cx)); r = np.hypot(dx, yy - cy)
    glow = (a[(r > 12) & (r < 40)].mean(0) / 255).round(3).tolist()
    return {'file': 'abzu-sky.jpg', 'width': 2048, 'height': 1024, 'sun': [round(sun_u, 4), round(sun_v, 4)], 'horizon': horizon,
            'zenith': zenith, 'haze': haze, 'glow': glow}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--preview')
    a = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    alb, pbr, raw = [], [], {}
    for name, f, strength, rough, albedo in GROUND:
        x, d, t = ground_layer(src(f), strength, rough, albedo)
        alb.append(A1.to8(x)[::-1]); pbr.append(A1.to8(d)[::-1]); raw[name] = t
    cols, rows = 2, 3
    def sheet(tiles):
        out = np.zeros((rows * 512, cols * 512, 3), np.uint8)
        for i, t in enumerate(tiles):
            out[(i // cols) * 512:(i // cols + 1) * 512, (i % cols) * 512:(i % cols + 1) * 512] = t
        return Image.fromarray(out)
    sheet(alb).save(os.path.join(OUT, 'ground-albedo.jpg'), quality=90, subsampling=2, optimize=True)
    sheet(pbr).save(os.path.join(OUT, 'ground-pbr.jpg'), quality=94, subsampling=0, optimize=True)
    if a.preview:
        os.makedirs(a.preview, exist_ok=True)
        for k, t in raw.items():
            Image.fromarray(A1.to8(np.tile(t, (3, 3, 1)))).resize((768, 768)).save(os.path.join(a.preview, f'rep-ground-{k}.jpg'))
    manifest = {'note': 'generated by tools/abzu-m1-textures.py from the six ground photographs and the Abzu sky; do not edit',
                'sets': {'ground': {'layers': [g[0] for g in GROUND], 'width': 512, 'height': 512, 'grid': [cols, rows],
                                    'albedo': 'ground-albedo.jpg', 'pbr': 'ground-pbr.jpg',
                                    'bytes': sum(os.path.getsize(os.path.join(OUT, f)) for f in ('ground-albedo.jpg', 'ground-pbr.jpg'))}},
                'sky': sky()}
    with open(os.path.join(OUT, 'm1-textures.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('wrote', os.path.relpath(OUT, ROOT), manifest['sets']['ground']['bytes'] // 1024, 'KiB ground,',
          os.path.getsize(os.path.join(OUT, 'abzu-sky.jpg')) // 1024, 'KiB sky')


if __name__ == '__main__':
    sys.exit(main())
