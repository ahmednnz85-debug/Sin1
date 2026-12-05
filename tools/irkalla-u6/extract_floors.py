"""U6 Judgment Dais: cut the floor/trim textures out of the uploaded sheet, one clean texture each.

python3 tools/irkalla-u6/extract_floors.py <png-out-dir>      (numpy, scipy, Pillow)

Source: assets/PhotoSlim_20261205_215937.JPG (eight swatches on black). Each swatch is found by its own
non-black footprint, cut inside its edge (no black border survives), and given what its use needs:
  floor-circle   the round platform floor; a disc, outside the stone circle is never sampled (UV inset)
  ring           the carved ring, made exactly round; outside / hole are transparent (alpha), edges feathered
  frieze         the carved band, cut to one exact repeat (lotus to lotus) so it wraps round the dais
  walk           cracked flagstones (walkways), seamless along its length
  masonry        the coursed flagstones (dais wall), seamless across
  slab           plain cracked slabs (ramp sides), seamless both ways
  medallion      the carved square seal, its own frame kept
Every colour map gets a matching normal map derived from its own relief (luminance height), so the
low-resolution sheet still catches the Arkala light. Nothing is invented: colour is the sheet's own."""
import sys, os, json
import numpy as np
from PIL import Image
import scipy.ndimage as nd

SRC = 'assets/PhotoSlim_20261205_215937.JPG'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/tmp/u6-floors'
os.makedirs(OUT, exist_ok=True)
sheet = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
luma = sheet.mean(2)
mask = nd.binary_fill_holes(nd.binary_opening(luma > 22, iterations=2))
lab, _ = nd.label(mask)
boxes = [(sl, (lab[sl] == i + 1).sum()) for i, sl in enumerate(nd.find_objects(lab))]
boxes = [sl for sl, a in boxes if a > 5000]
def find(x, y):
    for sl in boxes:
        if sl[1].start <= x < sl[1].stop and sl[0].start <= y < sl[0].stop: return sl
    raise SystemExit('swatch not found at %d,%d' % (x, y))
def cut(sl, inset):
    return sheet[sl[0].start + inset:sl[0].stop - inset, sl[1].start + inset:sl[1].stop - inset]
def resize(a, w, h):
    return np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(np.float32)
def seam(a, axis, band):
    """Seamless along one axis: blend the far edge band into the start, then drop that band."""
    n = a.shape[axis]; b = int(n * band)
    head = np.take(a, range(b), axis=axis); tail = np.take(a, range(n - b, n), axis=axis)
    t = (np.arange(b) + .5) / b; t = t * t * (3 - 2 * t)
    t = t.reshape([-1 if i == axis else 1 for i in range(a.ndim)])
    mixed = tail * (1 - t) + head * t
    return np.concatenate([mixed, np.take(a, range(b, n - b), axis=axis)], axis=axis)
def normal(rgb, strength, wrap=True):
    h = nd.gaussian_filter(rgb.mean(2) / 255.0, 1.1, mode='wrap' if wrap else 'nearest')
    gx = nd.sobel(h, 1, mode='wrap' if wrap else 'nearest'); gy = nd.sobel(h, 0, mode='wrap' if wrap else 'nearest')
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return ((n * .5 + .5) * 255).round()
def save(name, rgb, alpha=None, strength=6.0, wrap=True):
    rgb = np.clip(rgb, 0, 255)
    img = np.dstack([rgb, alpha]) if alpha is not None else rgb
    Image.fromarray(img.astype(np.uint8)).save(f'{OUT}/{name}.png')
    Image.fromarray(normal(rgb, strength, wrap).astype(np.uint8)).save(f'{OUT}/{name}-n.png')
    report[name] = list(rgb.shape[1::-1])
report = {}

# floor circle: square crop on the fitted circle; outside the circle filled from its own rim (never sampled,
# but keeps mip levels free of black)
sl = find(300, 300); disc = (lab[sl] == lab[300, 300])
cy, cx = [float(v.mean()) for v in np.nonzero(disc)]; r = float(np.sqrt(disc.sum() / np.pi))
y0, x0 = sl[0].start, sl[1].start
size = 1024; yy, xx = np.mgrid[0:size, 0:size]; u = (xx + .5) / size * 2 - 1; v = (yy + .5) / size * 2 - 1
rad = np.hypot(u, v); k = np.minimum(1, .985 / np.maximum(rad, 1e-6))        # outside: clamp onto the rim
sx = x0 + cx + u * k * r; sy = y0 + cy + v * k * r
floor = np.dstack([nd.map_coordinates(sheet[..., c], [sy, sx], order=3, mode='nearest') for c in range(3)])
save('floor-circle', floor, strength=5.0, wrap=False)
report['floor-circle-radius-px'] = r

# carved ring: made round, transparent outside and in its hole
sl = find(30, 820); crop = sheet[sl]; m = mask[sl] & (lab[sl] == lab[820, 30])
ring = nd.binary_opening(cut(sl, 0).mean(2) > 22, iterations=2) & m
ys, xs = np.nonzero(ring); cy, cx = ys.mean(), xs.mean()
ry, rx = (ys.max() - ys.min()) / 2, (xs.max() - xs.min()) / 2                  # the upload is slightly oval
size = 512; yy, xx = np.mgrid[0:size, 0:size]; u = (xx + .5) / size * 2 - 1; v = (yy + .5) / size * 2 - 1
sy, sx = cy + v * ry, cx + u * rx
col = np.dstack([nd.map_coordinates(crop[..., c], [sy, sx], order=3, mode='nearest') for c in range(3)])
inside = nd.map_coordinates(ring.astype(np.float32), [sy, sx], order=1)
rad = np.hypot(u, v); radial = rad[inside > .5]
inner = np.percentile(radial, .5); outer = min(.995, np.percentile(radial, 99.5))
sm = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))
alpha = sm(inner + .004, inner + .02, rad) * (1 - sm(outer - .02, outer - .004, rad))
# fill transparent texels with the ring's own colour so filtering never pulls black in
fill = nd.distance_transform_edt(alpha < .5, return_distances=False, return_indices=True)
col = col[fill[0], fill[1]]
save('ring', col, alpha * 255, strength=6.0, wrap=False)
report['ring-radii'] = [float(inner), float(outer)]

# frieze: one full repeat (lotus to lotus) between its two borders, wrap-blended at the cut
sl = find(800, 670); band = cut(sl, 2)
L = band.mean(2); cols = L.mean(0)
lotus = [i for i in range(len(cols)) if cols[i] == max(cols[max(0, i - 40):i + 40])]
period = 471
start = min(lotus[0], 130); rep = band[:, start:start + period + 12]
rep = seam(rep, 1, 12 / rep.shape[1])
save('frieze', resize(rep, 512, 128), strength=6.0)
report['frieze-period-px'] = period

# cracked flagstones (walkways): seamless along the length; masonry: seamless across
walk = cut(find(1200, 300), 4); save('walk', resize(seam(walk, 0, .12), 512, 1024), strength=5.0)
mas = cut(find(800, 300), 4); save('masonry', resize(seam(mas, 1, .12), 512, 512), strength=5.0)
slab = cut(find(570, 900), 4); save('slab', resize(seam(seam(slab, 0, .14), 1, .14), 512, 512), strength=5.0)
rub = cut(find(900, 900), 4); save('rubble', resize(seam(seam(rub, 0, .14), 1, .14), 512, 512), strength=5.0)
med = cut(find(1260, 900), 3); save('medallion', resize(med, 512, 512), strength=6.0, wrap=False)
json.dump(report, open(f'{OUT}/floors.json', 'w'), indent=1)
print(json.dumps(report))
