#!/usr/bin/env python3
"""A1 «مرسى الوصول» cladding: every texture is cut from the three authored sheets, nothing else.

Sources (kept untouched in assets/):
  assets/خامات ارضية مرسى.PNG   ten stone surfaces on black (paving, stairs, carved and glazed walls, cobbles, …)
  assets/نقوش ارضية مرسى.PNG    the medallion, straight bands, the pilaster panel, the curved border, two friezes
  assets/خامات الجبال 1.PNG     eight rock surfaces (lichen, dark, wet moss, ivy, blocks, carved relief, ledges, scree)

Output: assets/abzu/a1/  one JPEG sheet per map: the layers in a grid (sides ≤ 2560 px, under the 4096 px decoders
  of WebKit and ANGLE), re-packed at load as one 2D array texture per map (abzu-arrival-cladding.js)
  stone-albedo.jpg  stone-pbr.jpg    10 × 512²     tiling stone layers + the pilaster panel (2 × 5)
  band-albedo.jpg   band-pbr.jpg      8 × 1024×256 friezes and straight bands, repeating along x (1 × 8)
  rock-albedo.jpg   rock-pbr.jpg      8 × 512²     rock layers for the triplanar cliffs + the carved panel (2 × 4)
  medallion-albedo.jpg medallion-pbr.jpg  1024²    the platform's circular mosaic
  a1-cladding.json  the layer names, sizes and source rectangles (read by abzu-arrival-cladding.js and the tests)
  albedo: sRGB colour, cavity occlusion baked in (4:2:0)     pbr: R normal X, G normal Y (OpenGL, +Y up), B roughness (4:4:4)
  No alpha channel anywhere: a browser decodes the JPEGs without premultiplication, so the data maps stay exact.

Steps, all deterministic:
  1. Each tile / motif is cut inside its black gutter: the rectangles are found from the sheet (connected regions
     brighter than the gutter) and checked against the expected count; an inset drops the rounded, shaded rim.
  2. Perspective: the cobble and wet-paving photographs are rectified with a 4-point homography (their joints
     converge toward the top); the curved border is unwrapped from its fitted circle into a straight band.
  3. The sheets' broad light is flattened so a repeated tile carries no baked gradient; the wet paving's mirror
     glints are taken out of the colour (they become low roughness instead).
  4. Tiling: image-quilting self-overlap with a minimum-error cut (tools/r3-stair-textures.py); bands repeat along x
     only, on a whole number of motif periods measured by autocorrelation.
  5. Height = band-passed luminance (gold lifted above the glazed blue), normal from it, AO from cavities;
     roughness from the material read in the colour (stone, glazed lapis brick, gold leaf, wet stone).
  6. Each layer is stored flipped (array textures upload without UNPACK_FLIP_Y), so v = 1 is the top of the picture.

Usage: python3 tools/abzu-a1-textures.py [--preview <dir>]      (--preview: contact and repetition sheets)
"""
import argparse, importlib.util, json, math, os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
OUT = os.path.join(ROOT, 'assets', 'abzu', 'a1')
SRC = {
    'floor': os.path.join(ROOT, 'assets', 'خامات ارضية مرسى.PNG'),
    'motifs': os.path.join(ROOT, 'assets', 'نقوش ارضية مرسى.PNG'),
    'rock': os.path.join(ROOT, 'assets', 'خامات الجبال 1.PNG'),
}
_spec = importlib.util.spec_from_file_location('r3tex', os.path.join(ROOT, 'tools', 'r3-stair-textures.py'))
R3 = importlib.util.module_from_spec(_spec); _spec.loader.exec_module(R3)
gauss, gauss_clamped, lum, seamless, wrap_x, flatten_light = R3.gauss, R3.gauss_clamped, R3.lum, R3.seamless, R3.wrap_x, R3.flatten_light


# ---------------------------------------------------------------------------- sheets and their regions
def load(name):
    return np.asarray(Image.open(SRC[name]).convert('RGB')).astype(np.float64) / 255


def regions(sheet, thr=28 / 255, min_px=2000):
    """Bounding boxes of the connected regions brighter than the black gutter (4-connected, 2 px lattice)."""
    m = sheet.max(-1) > thr
    h, w = m.shape
    seen = np.zeros_like(m)
    boxes = []
    for y0 in range(0, h, 4):
        for x0 in range(0, w, 4):
            if not m[y0, x0] or seen[y0, x0]:
                continue
            stack = [(y0, x0)]; seen[y0, x0] = True
            xs0 = xs1 = x0; ys0 = ys1 = y0; n = 0
            while stack:
                y, x = stack.pop(); n += 1
                xs0, xs1, ys0, ys1 = min(xs0, x), max(xs1, x), min(ys0, y), max(ys1, y)
                for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= yy < h and 0 <= xx < w and m[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True; stack.append((yy, xx))
            if n >= min_px:
                boxes.append((xs0, ys0, xs1 + 1, ys1 + 1))
    return boxes


def merge_touching(boxes, gap=6):
    """Join boxes split by a dark joint inside one tile (the stair-edge tile of the floor sheet)."""
    out = []
    for b in sorted(boxes, key=lambda b: (b[0], b[1])):
        for i, o in enumerate(out):
            if abs(o[0] - b[0]) < 8 and abs(o[2] - b[2]) < 8 and (b[1] - o[3] < gap and o[1] - b[3] < gap):
                out[i] = (min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])); break
        else:
            out.append(b)
    return out


def grid(boxes, rows):
    """Order boxes by row (top to bottom) then column."""
    boxes = sorted(boxes, key=lambda b: b[1])
    out, row = [], []
    for b in boxes:
        if row and b[1] > row[0][3] - 20:
            out.append(sorted(row, key=lambda q: q[0])); row = []
        row.append(b)
    out.append(sorted(row, key=lambda q: q[0]))
    assert len(out) == rows, (len(out), rows)
    return out


def crop(sheet, box, inset=0):
    x0, y0, x1, y1 = box
    return sheet[y0 + inset:y1 - inset, x0 + inset:x1 - inset].copy()


def resample(img, size, sharpen=True):
    """Lanczos resample to size (w, h); a light unsharp mask when enlarging."""
    h, w = img.shape[:2]
    im = Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8))
    im = im.resize(size, Image.LANCZOS)
    if sharpen and (size[0] > w * 1.15 or size[1] > h * 1.15):
        im = im.filter(ImageFilter.UnsharpMask(radius=1.3, percent=60, threshold=1))
    return np.asarray(im).astype(np.float64) / 255


def homography(src, dst):
    """3×3 H with H·src = dst (four point pairs)."""
    A = []
    for (x, y), (u, v) in zip(src, dst):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y, -u])
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y, -v])
    _, _, vt = np.linalg.svd(np.asarray(A, dtype=np.float64))
    return vt[-1].reshape(3, 3) / vt[-1][-1]


def warp(img, quad, size):
    """Rectify the quadrilateral `quad` (tl, tr, br, bl in pixels of img) into size (w, h), bilinear."""
    w, h = size
    H = homography([(0, 0), (w - 1, 0), (w - 1, h - 1), (0, h - 1)], quad)      # output → input
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float64)
    q = H @ np.stack([xs.ravel(), ys.ravel(), np.ones(xs.size)])
    return sample(img, q[0] / q[2], q[1] / q[2]).reshape(h, w, img.shape[2])


def sample(img, x, y):
    h, w = img.shape[:2]
    x = np.clip(x, 0, w - 1.001); y = np.clip(y, 0, h - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    a, b, c, d = img[y0, x0], img[y0, x0 + 1], img[y0 + 1, x0], img[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def period(strip, lo, hi):
    """The motif period along x (pixels) of a band, from the autocorrelation of its luminance."""
    L = lum(strip).mean(0); L = L - L.mean()
    best, arg = -1e9, lo
    for p in range(lo, hi + 1):
        c = (L[:-p] * L[p:]).mean() / (L[:-p].std() * L[p:].std() + 1e-9)
        if c > best:
            best, arg = c, p
    return arg


def phase(strip, p):
    """The x offset where the band is darkest between two motifs (a clean place to cut)."""
    L = lum(strip).mean(0)
    s = np.array([L[i::p].mean() for i in range(p)])
    s = (np.roll(s, 1) + 2 * s + np.roll(s, -1)) / 4     # circular: the phase wraps
    return int(np.argmin(s))


# ---------------------------------------------------------------------------- material maps
def height_of(img, periodic, fine=.8, broad=22., gold=0.):
    blur = gauss if periodic else gauss_clamped
    L = lum(img) ** (1 / 2.2)
    if gold:                                          # raised gilt relief reads warm; glazed lapis reads blue
        L = L + gold * np.clip(img[..., 0] - img[..., 2], 0, .7)
    band = blur(L, fine) - blur(L, broad)
    return band / (np.abs(band).max() + 1e-6)


def normal_xy(height, strength, periodic):
    if periodic:
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * .5
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * .5
    else:
        p = np.pad(height, 1, mode='edge')
        dx = (p[1:-1, 2:] - p[1:-1, :-2]) * .5
        dy = (p[2:, 1:-1] - p[:-2, 1:-1]) * .5
    n = np.stack([-dx * strength, dy * strength, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n[..., :2] * .5 + .5                       # image rows grow downward: +Y (up the picture) is −row


def materials(img):
    """Per-pixel stone / lapis glaze / gold weights read from the colour."""
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    mx, mn = img.max(-1), img.min(-1)
    sat = (mx - mn) / (mx + 1e-6)
    blue = np.clip((b - np.maximum(r, g) * .9) * 6, 0, 1) * np.clip(sat * 2, 0, 1)
    gold = np.clip((r - b - .28) * 5, 0, 1) * np.clip((sat - .45) * 4, 0, 1) * np.clip((mx - .45) * 4, 0, 1)
    return blue, gold


def pbr(img, periodic, strength, rough_stone=.82, decor=False, wet=None):
    """albedo (RGB, cavity occlusion baked in) and pbr (normal X, normal Y, roughness) arrays in 0…1.
    Metalness is not stored: the shader reads gold leaf from the colour (warm, saturated, bright)."""
    blur = gauss if periodic else gauss_clamped
    hgt = height_of(img, periodic, gold=.9 if decor else 0)
    nxy = normal_xy(hgt, strength, periodic)
    cavity = blur(hgt, 5.) - hgt
    ao = np.clip(1 - np.maximum(cavity, 0) * 1.8, .4, 1)
    L = lum(img)
    rough = np.clip(rough_stone + .10 * (1 - L / (L.max() + 1e-6)) + .06 * np.maximum(cavity, 0), .5, 1.)
    if decor:
        blue, gold = materials(img)
        rough = rough * (1 - blue) + (.34 + .08 * np.maximum(cavity, 0)) * blue     # glazed brick
        rough = rough * (1 - gold) + .38 * gold                                        # worn gold leaf
    if wet is not None:
        rough = rough * (1 - wet) + np.clip(.16 + .25 * np.maximum(cavity, 0), .1, .5) * wet
    alb = img * (1 - .6 * (1 - ao))[..., None]
    return alb, np.concatenate([nxy, rough[..., None]], -1)


def tile_stone(img, size=512, overlap=None, keep=.3, sigma=None):
    """Seamless square stone layer."""
    img = flatten_light(img, sigma or img.shape[0] / 5, periodic=False, keep=keep)
    img = seamless(img, overlap or max(18, img.shape[1] // 9))
    return resample(img, (size, size))


def tile_band(img, p, n, size=(1024, 256), keep=.55):
    """A horizontal band cut on whole periods (p px) at its darkest phase, made to repeat along x, then repeated
    so the motifs keep their drawn proportions in the size (w, h) layer."""
    ov = max(12, p // 3)
    x0 = phase(img, p)
    m = max(1, min(n, (img.shape[1] - x0 - ov) // p))
    if x0 + m * p + ov > img.shape[1]:
        x0 = max(0, img.shape[1] - m * p - ov)
    cut = img[:, x0:x0 + m * p + ov]
    cut = flatten_light(cut, max(cut.shape) / 4, periodic=False, keep=keep)
    cut = wrap_x(cut, ov)                              # m whole periods, repeating
    want = size[0] / size[1] * cut.shape[0] / p        # periods that keep the aspect
    reps = max(1, round(want / m))
    return resample(np.tile(cut, (1, reps, 1)), size)


# ---------------------------------------------------------------------------- the three sheets
def stone_layers(floor, motifs, log):
    tiles = grid(merge_touching(regions(floor)), 2)
    assert [len(r) for r in tiles] == [5, 5], [len(r) for r in tiles]
    (paving, stairs, carved, glazed, roundel), (wet, masonry, edge, cobble, ashlar) = tiles
    L = {}
    L['paving'] = tile_stone(crop(floor, paving, 8))
    L['ashlar'] = tile_stone(crop(floor, ashlar, 8))
    L['masonry'] = tile_stone(crop(floor, masonry, 8), keep=.35)
    L['carved'] = tile_stone(crop(floor, carved, 8), keep=.4)
    # cobbles and the wet paving are photographed obliquely: the joints converge toward the top
    c = crop(floor, cobble, 6); h, w = c.shape[:2]; k = .115 * w
    L['cobble'] = tile_stone(warp(c, [(k, 0), (w - 1 - k, 0), (w - 1, h - 1), (0, h - 1)], (w, int(h * 1.12))))
    c = crop(floor, wet, 6); h, w = c.shape[:2]; k = .09 * w
    wr = warp(c, [(k, 0), (w - 1 - k, 0), (w - 1, h - 1), (0, h - 1)], (w, int(h * 1.1)))
    # the mirror glints (warm sun streaks and pale sky): far above the stone's median level or drained of its
    # ochre. Their colour is rebuilt from the stone's median chroma at the median level, the fine detail kept;
    # the glint mask becomes low roughness.
    Lw = lum(wr)
    chroma = wr / np.maximum(Lw, 1e-3)[..., None]
    med = np.median(Lw)
    warm = np.clip((wr[..., 0] - wr[..., 2]) / np.maximum(wr[..., 0], 1e-3), 0, 1)
    glint = np.clip((gauss_clamped(Lw, 3.) / med - 1.12) * 2.2, 0, 1)
    glint = np.maximum(glint, np.clip((np.median(warm) - warm - .08) * 5, 0, 1))
    glint = np.clip(gauss_clamped(glint, 3.) * 1.4, 0, 1)
    base = glint < .05
    ref_chroma = np.median(chroma[base], axis=0) if base.sum() > 500 else np.median(chroma.reshape(-1, 3), axis=0)
    detail = Lw - gauss_clamped(Lw, 5.)
    rebuilt = np.clip(med * .92 + detail * .8, 0, 1)[..., None] * ref_chroma
    wr = wr * (1 - glint[..., None]) + rebuilt * glint[..., None]
    L['wet'] = tile_stone(wr, keep=.4, overlap=max(18, wr.shape[1] // 9))
    ov = max(18, wr.shape[1] // 9)
    L['_wetmask'] = resample(seamless(np.repeat(glint[..., None], 3, -1), ov), (512, 512), sharpen=False)[..., 0]
    # the stair photograph: per step a lit tread top, then the nosing and the riser in its shadow
    s = crop(floor, stairs, 6)
    prof = gauss_clamped(lum(s).mean(1)[:, None], 1.)[:, 0]
    lo_, hi_ = np.percentile(prof, 15), np.percentile(prof, 85)
    rise, fall = lo_ + (hi_ - lo_) * .55, lo_ + (hi_ - lo_) * .45
    onsets, armed = [], True                          # a step starts where the lit tread rises out of the shadow
    for i in range(1, len(prof)):
        if armed and prof[i] > rise and prof[i - 1] <= rise:
            onsets.append(i); armed = False
        elif not armed and prof[i] < lo_ + (hi_ - lo_) * .25:
            armed = True
    treads, risers = [], []
    for a, b in zip(onsets, onsets[1:]):
        seg = prof[a:b]
        end = a + int(np.argmax(seg < fall)) if (seg < fall).any() else a + (b - a) // 2
        treads.append(s[max(0, a - 2):end]); risers.append(s[end:b])
    log['stair_steps'] = len(treads)
    assert len(treads) >= 5, len(treads)

    def stack(rows, n=8):
        """n steps, one 64 px course each, joints shifted; each course made to repeat along x."""
        bands = [wrap_x(resample(rows[i % len(rows)], (544, 64), sharpen=False), 32) for i in range(n)]
        bands = [np.roll(b, (i * 157) % 512, 1) for i, b in enumerate(bands)]
        return flatten_light(np.concatenate(bands, 0), 80, periodic=True, keep=.5)
    L['tread'] = stack(treads)
    L['riser'] = stack(risers)
    L['riser'] = np.clip(L['riser'] * (.86 * lum(L['tread']).mean() / lum(L['riser']).mean()), 0, 1)   # lift the photo's shadow
    # the coping: the big dressed blocks over the stair-edge frieze, laid as courses with shifted joints
    e = crop(floor, edge, 6); eh = e.shape[0]
    block = e[int(eh * .05):int(eh * .36)]
    courses = [np.roll(wrap_x(resample(block, (544, 128), sharpen=False), 32), (i * 193) % 512, 1) for i in range(4)]
    L['coping'] = flatten_light(np.concatenate(courses, 0), 90, periodic=True, keep=.5)
    # the pilaster panel: rosette frieze, lapis field and its palmette, leaf base (the pylon has its own plinth and cap)
    pboxes = regions(motifs)
    pil = [b for b in pboxes if 180 < b[2] - b[0] < 240 and 480 < b[3] - b[1] < 560]
    assert len(pil) == 1, pil
    x0, y0, x1, y1 = pil[0]; ph = y1 - y0
    panel = motifs[y0 + int(ph * .118):y0 + int(ph * .905), x0 + 18:x1 - 18]
    L['pilaster'] = resample(panel, (512, 512))
    log['stone_sources'] = {'paving': paving, 'stairs': stairs, 'carved': carved, 'glazed': glazed, 'roundel': roundel,
                            'wet': wet, 'masonry': masonry, 'edge': edge, 'cobble': cobble, 'ashlar': ashlar, 'pilaster': pil[0]}
    return L, (glazed, edge)


def band_layers(floor, motifs, glazed_edge, log):
    glazed, edge = glazed_edge
    mb = regions(motifs)
    by = lambda f: [b for b in mb if f(b[2] - b[0], b[3] - b[1])]
    medallion = by(lambda w, h: w > 600 and h > 600)
    palm = by(lambda w, h: 165 < w < 200 and h > 650)
    narrow = by(lambda w, h: w < 80 and h > 600)
    lozenge = by(lambda w, h: 140 < w < 175 and 580 < h < 640)
    arc = by(lambda w, h: w > 600 and 150 < h < 260)
    big = by(lambda w, h: 430 < w < 520 and 130 < h < 190)
    small = by(lambda w, h: 360 < w < 440 and 80 < h < 120)
    for k, v in dict(medallion=medallion, palm=palm, narrow=narrow, lozenge=lozenge, arc=arc, big=big, small=small).items():
        assert len(v) == 1, (k, v)
    B = {}
    rot = lambda a: np.rot90(a, 1)                     # vertical strips lie along x (the band's run)
    f = crop(motifs, big[0], 2); B['frieze'] = tile_band(f, period(f, 60, 110), 5)
    f = crop(motifs, small[0], 2); B['frieze_small'] = tile_band(f, period(f, 60, 110), 4)
    e = crop(floor, edge, 6); eh = e.shape[0]
    f = e[int(eh * .37):int(eh * .97)]; B['frieze_gilt'] = tile_band(f, period(f, 70, 130), 3, keep=.6)
    g = crop(floor, glazed, 6)
    p = period(g, 40, 80)
    g4 = tile_band(g, p, max(1, int((g.shape[1] - 30) // p)), size=(256, 256), keep=.6)
    B['frieze_double'] = np.concatenate([g4] * 4, 1)
    f = rot(crop(motifs, palm[0], 3)); B['palmette'] = tile_band(f, period(f, 40, 120), 6)
    f = rot(crop(motifs, lozenge[0], 3)); B['lozenge'] = tile_band(f, period(f, 50, 120), 5)
    f = rot(crop(motifs, narrow[0], 3)); B['narrow'] = tile_band(f, period(f, 40, 110), 6)
    B['arc'] = unwrap_arc(motifs, arc[0], log)
    log['band_sources'] = dict(medallion=medallion[0], palmette=palm[0], narrow=narrow[0], lozenge=lozenge[0], arc=arc[0], frieze=big[0], frieze_small=small[0])
    return B, medallion[0]


def unwrap_arc(motifs, box, log):
    """The curved border: fit its outer and inner circles (common centre), unwrap the ring into a straight band."""
    x0, y0, x1, y1 = box
    m = motifs[y0:y1, x0:x1].max(-1) > 28 / 255
    xs, top, bot = [], [], []
    for x in range(10, m.shape[1] - 10, 3):
        col = np.nonzero(m[:, x])[0]
        if len(col) < 20:
            continue
        xs.append(x); top.append(col[0]); bot.append(col[-1])
    xs, top, bot = np.array(xs, float), np.array(top, float), np.array(bot, float)
    keep_ = (xs > xs.min() + (xs.max() - xs.min()) * .12) & (xs < xs.max() - (xs.max() - xs.min()) * .12)   # the ends are cut square
    xs, top, bot = xs[keep_], top[keep_], bot[keep_]
    # circles through (x, top) and (x, bot) with a shared centre (cx, cy) above or below: least squares on cx, cy, r1, r2
    def fit(cxs, cys):
        best = None
        for cy in cys:
            for cx in cxs:
                r1 = np.hypot(xs - cx, top - cy); r2 = np.hypot(xs - cx, bot - cy)
                err = r1.std() + r2.std()
                if best is None or err < best[0]:
                    best = (err, cx, cy, r1.mean(), r2.mean())
        return best
    best = fit(np.linspace(m.shape[1] * .3, m.shape[1] * .7, 41), np.linspace(-4000, -200, 381))
    for span in (40., 8., 2.):                          # refine around the best centre
        best = fit(np.linspace(best[1] - span, best[1] + span, 21), np.linspace(best[2] - span * 2, best[2] + span * 2, 21))
    err, cx, cy, ro, ri = best          # top edge: smaller radius when the centre is above (cy < 0)
    r_in, r_out = min(ro, ri), max(ro, ri)
    a0 = math.atan2(0 - cy, xs.min() - cx); a1 = math.atan2(0 - cy, xs.max() - cx)
    # angles of the band's ends at mid radius
    rm = (r_in + r_out) / 2
    lo = math.atan2(math.sqrt(max(rm ** 2 - (xs.min() - cx) ** 2, 1)), xs.min() - cx)
    hi = math.atan2(math.sqrt(max(rm ** 2 - (xs.max() - cx) ** 2, 1)), xs.max() - cx)
    length = int(abs(hi - lo) * rm)
    pad = 6
    W, H = length, int(r_out - r_in) - 2 * pad
    ang = np.linspace(lo, hi, W)
    rad = np.linspace(r_out - pad, r_in + pad, H)          # the band's outer edge on top
    X = cx + np.cos(ang)[None, :] * rad[:, None]
    Y = cy + np.sin(ang)[None, :] * rad[:, None]
    ring = sample(motifs[y0:y1, x0:x1], X.ravel(), Y.ravel()).reshape(H, W, 3)
    ring = ring[:, int(W * .07):int(W * .93)]
    log['arc_fit'] = dict(cx=round(cx, 1), cy=round(cy, 1), r_in=round(r_in, 1), r_out=round(r_out, 1), err=round(float(err), 2), length=W)
    p = period(ring, 50, 140)
    return tile_band(ring, p, max(1, (ring.shape[1] - p // 3) // p), keep=.6)


def medallion_layer(motifs, box):
    """The roundel: its circle fitted, centred and scaled so the stone rim ends exactly at the texture's edge circle."""
    x0, y0, x1, y1 = box
    m = motifs[y0:y1, x0:x1]
    mask = m.max(-1) > 28 / 255
    ys, xs = np.nonzero(mask)
    cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
    rx, ry = (xs.max() - xs.min()) / 2, (ys.max() - ys.min()) / 2
    S = 1024
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float64)
    u, v = (xx + .5) / S * 2 - 1, (yy + .5) / S * 2 - 1
    r = np.hypot(u, v)
    shrink = .985                                       # sample 1.5 % inside the rim: no black halo at the edge
    sx = cx + u * rx * shrink; sy = cy + v * ry * shrink
    img = sample(m, sx.ravel(), sy.ravel()).reshape(S, S, 3)
    # outside the circle: the rim stone, continued outward (mip levels never pull the black gutter in)
    rim = (r > .93) & (r < .975)
    rim_col = img[rim].mean(0)
    out = r >= .975
    img[out] = rim_col
    img = resample(img, (S, S), sharpen=True)
    return img


def rock_layers(rock, log):
    tiles = grid(regions(rock), 2)
    assert [len(r) for r in tiles] == [4, 4], [len(r) for r in tiles]
    names = ['lichen', 'dark', 'wetmoss', 'ivy', 'blocks', 'relief', 'ledges', 'scree']
    K = {}
    for name, box in zip(names, [b for row in tiles for b in row]):
        c = crop(rock, box, 12)
        if name == 'relief':
            K[name] = resample(flatten_light(c, c.shape[0] / 3, periodic=False, keep=.55), (512, 512))
        else:
            K[name] = tile_stone(c, keep=.45, overlap=max(24, c.shape[1] // 8))
    log['rock_sources'] = dict(zip(names, [b for row in tiles for b in row]))
    return K


# ---------------------------------------------------------------------------- output
STONE = ['paving', 'ashlar', 'cobble', 'wet', 'masonry', 'carved', 'tread', 'riser', 'coping', 'pilaster']
BANDS = ['frieze', 'frieze_gilt', 'frieze_double', 'frieze_small', 'palmette', 'lozenge', 'narrow', 'arc']
ROCKS = ['lichen', 'dark', 'wetmoss', 'ivy', 'blocks', 'relief', 'ledges', 'scree']
STRENGTH = {'paving': 5., 'ashlar': 5., 'cobble': 5.5, 'wet': 4., 'masonry': 6.5, 'carved': 6., 'tread': 4.5, 'riser': 4.5,
            'coping': 5., 'pilaster': 5., 'frieze': 5., 'frieze_gilt': 5., 'frieze_double': 5., 'frieze_small': 4.5,
            'palmette': 5., 'lozenge': 5., 'narrow': 4.5, 'arc': 5., 'lichen': 7., 'dark': 7., 'wetmoss': 6.5, 'ivy': 6.,
            'blocks': 7., 'relief': 6., 'ledges': 7., 'scree': 7., 'medallion': 4.}
DECOR = {'pilaster', 'frieze', 'frieze_gilt', 'frieze_double', 'frieze_small', 'palmette', 'lozenge', 'narrow', 'arc', 'medallion'}
NON_PERIODIC = {'pilaster', 'relief', 'medallion'}


def to8(a):
    return (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)


GRID_MAX = 2560                    # a sheet's side: well under the decoders' 4096 px (WebKit, ANGLE) on every device


def sheet_grid(n, w, h):
    """Columns × rows of a set's sheet: the fewest columns that keep both sides within GRID_MAX."""
    for cols in range(1, n + 1):
        rows = -(-n // cols)
        if rows * h <= GRID_MAX and cols * w <= GRID_MAX:
            return cols, rows
    raise SystemExit(f'{n} layers of {w}×{h} do not fit a {GRID_MAX} px sheet')


def write_set(name, layers, order, extra=None):
    """One JPEG sheet per map: the layers in a grid (layer k at column k % cols, row k // cols, left to right then top
    to bottom), each flipped so v = 1 is the top of its picture."""
    alb, data = [], []
    for k in order:
        periodic = k not in NON_PERIODIC and k not in BANDS          # bands repeat along x only
        a, d = pbr(layers[k], periodic, STRENGTH[k], rough_stone=.9 if name == 'rock' else .82, decor=k in DECOR,
                   wet=(extra or {}).get(k))
        alb.append(to8(a)[::-1]); data.append(to8(d)[::-1])
    h, w = alb[0].shape[:2]
    cols, rows = sheet_grid(len(order), w, h)

    def sheet(tiles):
        out = np.zeros((rows * h, cols * w, 3), np.uint8)
        for i, t in enumerate(tiles):
            out[(i // cols) * h:(i // cols + 1) * h, (i % cols) * w:(i % cols + 1) * w] = t
        return Image.fromarray(out)
    files = {'albedo': f'{name}-albedo.jpg', 'pbr': f'{name}-pbr.jpg'}
    sheet(alb).save(os.path.join(OUT, files['albedo']), quality=90, subsampling=2, optimize=True)
    sheet(data).save(os.path.join(OUT, files['pbr']), quality=94, subsampling=0, optimize=True)
    return {'layers': order, 'width': w, 'height': h, 'grid': [cols, rows], **files,
            'bytes': sum(os.path.getsize(os.path.join(OUT, f)) for f in files.values())}


def preview(path, layers, order, cols, scale=1.):
    imgs = [layers[k] for k in order]
    h, w = imgs[0].shape[:2]
    tw, th = int(w * scale), int(h * scale)
    rows = (len(imgs) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * (tw + 6), rows * (th + 6)), (255, 0, 255))
    for i, im in enumerate(imgs):
        sheet.paste(Image.fromarray(to8(im)).resize((tw, th)), ((i % cols) * (tw + 6), (i // cols) * (th + 6)))
    sheet.save(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--preview', help='write preview sheets here')
    a = ap.parse_args()
    floor, motifs, rock = load('floor'), load('motifs'), load('rock')
    log = {}
    stone, ge = stone_layers(floor, motifs, log)
    bands, mbox = band_layers(floor, motifs, ge, log)
    rocks = rock_layers(rock, log)
    med = {'medallion': medallion_layer(motifs, mbox)}
    log['medallion_source'] = mbox
    if a.preview:
        os.makedirs(a.preview, exist_ok=True)
        preview(os.path.join(a.preview, 'stone.png'), stone, STONE, 5, .5)
        preview(os.path.join(a.preview, 'bands.png'), bands, BANDS, 2, .5)
        preview(os.path.join(a.preview, 'rock.png'), rocks, ROCKS, 4, .5)
        preview(os.path.join(a.preview, 'medallion.png'), med, ['medallion'], 1, .5)
        # repetition check: a 3×3 repeat of each tiling layer
        for k in ['paving', 'ashlar', 'cobble', 'wet', 'masonry', 'tread', 'riser', 'coping', 'carved']:
            Image.fromarray(to8(np.tile(stone[k], (3, 3, 1)))).resize((768, 768)).save(os.path.join(a.preview, f'rep-{k}.png'))
        for k in ROCKS:
            Image.fromarray(to8(np.tile(rocks[k], (2, 2, 1)))).resize((512, 512)).save(os.path.join(a.preview, f'rep-rock-{k}.png'))
        for k in BANDS:
            Image.fromarray(to8(np.tile(bands[k], (1, 2, 1)))).resize((1024, 128)).save(os.path.join(a.preview, f'rep-band-{k}.png'))
    os.makedirs(OUT, exist_ok=True)
    sets = {
        'stone': write_set('stone', stone, STONE, {'wet': stone['_wetmask']}),
        'band': write_set('band', bands, BANDS),
        'rock': write_set('rock', rocks, ROCKS),
        'medallion': write_set('medallion', med, ['medallion']),
    }
    # the source sheets are not named here: they stay out of the published bundle (.github/pages/exclude.txt), and
    # stage.py refuses a published file that names an excluded asset
    manifest = {'note': 'generated by tools/abzu-a1-textures.py from the three A1 sheets; do not edit',
                'packing': {'albedo': 'RGB sRGB colour (cavity occlusion baked in), layers in a grid (layer k at column k % cols, row k // cols), each flipped',
                            'pbr': 'R normal X, G normal Y (OpenGL, +Y up), B roughness; linear'},
                'sets': sets, 'log': json.loads(json.dumps(log, default=lambda o: list(o) if isinstance(o, tuple) else str(o)))}
    with open(os.path.join(OUT, 'a1-cladding.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('wrote', os.path.relpath(OUT, ROOT), sum(s_['bytes'] for s_ in sets.values()) // 1024, 'KiB')

if __name__ == '__main__':
    sys.exit(main())
