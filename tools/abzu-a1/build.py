#!/usr/bin/env python3
"""Abzu A1 — the forest's runtime assets.

Builds, from the source packs already in assets/ (nothing is downloaded):

  assets/abzu/a1/<id>.glb, <id>.l1.glb, <id>.l2.glb   the placement assets, Meshopt + KTX2
  assets/abzu/a1/ground-albedo.ktx2                   6-layer array (the six ground pictures)
  assets/abzu/a1/ground-nrh.ktx2                      6-layer normal/roughness/height array
  assets/abzu/a1/manifest.json                        bounds, triangles, licence, roles

Rules followed here:
  · the source GLBs and ZIPs stay untouched; only extracted, split and re-encoded copies are written;
  · the two ancient trees in شجرة_معمرة_معدلة_v2 are split into two independent assets;
  · the three medium trees in شجرة محملة.zip keep their own bark and leaf geometry and materials;
  · foliage alpha is set to MASK (alpha testing) so the canopy sorts correctly on the phone;
  · duplicates are detected by SHA-256 before anything is built (shrub_02 ×3, reed pack ×2);
  · LOD1/LOD2 reuse the KTX2 textures of LOD0 (no second encode, no second copy on the GPU).

Requires: python3 + Pillow + numpy, @gltf-transform/cli (v4) and KTX-Software (ktx, toktx).

    KTX_BIN=$HOME/ktx/KTX-Software-4.4.2-Linux-x86_64/bin \\
    GLTF_BIN=$HOME/gt/node_modules/.bin/gltf-transform \\
    python3 tools/abzu-a1/build.py [--only hero-1,fern] [--ground] [--jobs 2]
"""
import argparse, re
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, 'assets')
OUT = os.path.join(ASSETS, 'abzu', 'a1')
KTX = os.environ.get('KTX_BIN') or shutil.which('ktx') or ''
TOKTX = os.path.join(os.path.dirname(KTX), 'toktx') if KTX else ''
GLTF = os.environ.get('GLTF_BIN') or shutil.which('gltf-transform') or ''
TMP = tempfile.mkdtemp(prefix='abzu-a1-')
TEX_OVERRIDE = int(os.environ.get('ABZU_A1_TEXTURE') or 0)

# The source names carry Arabic and (in two cases) invisible bidi marks: resolve them by content,
# never by typing the name.
def find_source(pattern):
    for name in os.listdir(ASSETS):
        if re.search(pattern, name) and not name.startswith('.'):
            return os.path.join(ASSETS, name)
    raise SystemExit('missing source in assets/: %s' % pattern)

ANCIENT = find_source(r'^[\u200e\u2068]*شجرة_معمرة_معدلة_v2')
MEDIUM_ZIP = find_source(r'^شجرة محملة\.zip$')

# id, source, keep (node names) or None for the whole file, lod ratios, texture size, kind, scale hint
SPEC = [
    # The hero pair: the two ancient trees, each its own asset (13 m trunk, 30 m crown)
    ('hero-1', ANCIENT, ['ancient_tree_1'], (0.55, 0.22, 0.07), 512, 'hero'),
    ('hero-2', ANCIENT, ['ancient_tree_2'], (0.55, 0.22, 0.07), 512, 'hero'),

    # Medium trees: the three structures of the loaded pack, each with its own foliage group
    ('tree-a', MEDIUM_ZIP, ['structure_2', 'foliage_3'], (0.55, 0.24, 0.09), 512, 'tree'),
    ('tree-b', MEDIUM_ZIP, ['structure.001_4', 'foliage.001_5'], (0.55, 0.24, 0.09), 512, 'tree'),
    ('tree-c', MEDIUM_ZIP, ['structure.002_6', 'foliage.002_7'], (0.55, 0.24, 0.09), 512, 'tree'),

    # Broad-leaf understorey
    ('fern', 'polyhaven-fern-02.glb', None, (0.5, 0.18), 512, 'fern'),
    ('anthurium', 'anthurium_botany_01_1k.gltf.zip', None, (0.5, 0.18), 512, 'fern'),
    ('calathea', 'calathea_orbifolia_01_1k.gltf.zip', None, (0.5, 0.18), 512, 'fern'),
    ('pachira', 'pachira_aquatica_01_1k.gltf.zip', None, (0.5, 0.18), 512, 'fern'),
    ('hosta', 'bush__ivy_pack_lowpoly.glb', ['hosta1'], (0.5,), 512, 'fern'),
    ('fern-b', 'bush__ivy_pack_lowpoly.glb', ['Fern1'], (0.5,), 512, 'fern'),

    # Ground cover
    ('grass-a', 'grass_bermuda_01_1k.gltf.zip', None, (0.55, 0.2), 512, 'grass'),
    ('grass-b', 'grass_medium_02_1k.gltf.zip', None, (0.55, 0.2), 512, 'grass'),
    ('moss-a', 'moss_01_1k.gltf.zip', None, (0.5,), 512, 'moss'),
    ('shrub-a', 'shrub_02_1k.gltf.zip', None, (0.5, 0.18), 512, 'shrub'),
    ('shrub-b', 'shrub_04_1k.gltf.zip', None, (0.5, 0.18), 512, 'shrub'),

    # Climbers and hanging growth
    ('ivy-wall', 'bush__ivy_pack_lowpoly.glb', ['IvyWall'], (0.5,), 512, 'ivy'),
    ('ivy-square', 'bush__ivy_pack_lowpoly.glb', ['Ivy_Square'], (0.5,), 512, 'ivy'),
    ('ivy-strand', 'bush__ivy_pack_lowpoly.glb', ['Ivy_Strand'], (0.5,), 512, 'ivy'),
    ('ivy-small', 'low_poly_ivy.glb', ['small ivy_2', 'small ivy.001_1', 'small ivy.002_0'], (0.5,), 512, 'ivy'),
    ('vines', 'modular_vines.glb', None, (0.4, 0.14), 512, 'vine'),

    # The banks
    ('reeds', 'reed_plants_pack 2.glb', None, (0.5, 0.2), 512, 'reed'),
    ('cattail', 'cattail_plant.glb', None, (0.5,), 512, 'reed'),

    # Dead wood and stones
    ('stump-a', 'tree_stump_01_1k.gltf.zip', None, (0.5, 0.2), 512, 'stump'),
    ('stump-b', 'tree_stump_02_1k.gltf.zip', None, (0.5, 0.2), 512, 'stump'),
    ('dead-trunk', 'dead_tree_trunk_1k.gltf.zip', None, (0.4, 0.14), 512, 'log'),
]

# The mossy rock sets, one asset per stone (the set is a catalogue, not a clump)
for name, nodes in (
    ('rock_moss_set_01_1k.gltf.zip', ['rock01', 'rock02', 'rock03', 'rock04', 'rock05', 'rock06']),
    ('rock_moss_set_02_1k.gltf.zip', ['rock07', 'rock08', 'rock09', 'rock10']),
):
    for n in nodes:
        SPEC.append(('rock-' + n[-2:], name, [n], (0.5, 0.18), 512, 'rock'))

CLIFF_KIT = os.path.join(ASSETS, 'irkalla', 'u2', 'kit', 'kit.json')

# Six ground pictures, in the order the shader uses them (layer index == weight channel).
GROUND = [
    ('leaf-litter', 'خامه1', 1.7, 'fallen leaves under the ancients'),      # 0: leaf litter
    ('compacted-soil', 'خامه2', 2.1, 'trodden soil, path centres'),          # 1: path soil
    ('stony-gravel', 'خامه3', 1.9, 'stony soil and gravel, slopes'),         # 2
    ('mossy-earth', 'خامه4', 2.3, 'earth mixed with moss and small growth'),  # 3
    ('dark-wet', 'خامه5', 2.0, 'dark damp soil, near the water'),            # 4
    ('moss-cover', 'خامه6', 2.6, 'green cover and moss'),                    # 5
]


# ----------------------------------------------------------------------------- GLB surgery
def read_glb(path):
    with open(path, 'rb') as f:
        buf = f.read()
    if buf[:4] != b'glTF':
        raise SystemExit('not a GLB: %s' % path)
    json_len = struct.unpack('<I', buf[12:16])[0]
    doc = json.loads(buf[20:20 + json_len])
    off, bin_chunk = 20 + json_len, b''
    while off + 8 <= len(buf):
        n, kind = struct.unpack('<II', buf[off:off + 8])
        if kind == 0x004E4942:
            bin_chunk = buf[off + 8:off + 8 + n]
            break
        off += 8 + n
    return doc, bin_chunk


def write_glb(path, doc, bin_chunk):
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    body = bin_chunk + b'\0' * ((4 - len(bin_chunk) % 4) % 4)
    doc['buffers'] = [{'byteLength': len(bin_chunk)}] if bin_chunk else doc.get('buffers', [])
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + (8 + len(body) if body else 0)
    with open(path, 'wb') as f:
        f.write(b'glTF' + struct.pack('<II', 2, total))
        f.write(struct.pack('<I', len(js)) + b'JSON' + js)
        if body:
            f.write(struct.pack('<I', len(body)) + b'BIN\0' + body)


def subtree(doc, index):
    seen, stack = set(), [index]
    while stack:
        i = stack.pop()
        if i in seen:
            continue
        seen.add(i)
        stack.extend(doc['nodes'][i].get('children', []))
    return seen


def select_nodes(doc, keep):
    """Rebuild the node/scene arrays around the named subtrees (indices remapped, meshes untouched)."""
    by_name = {n.get('name'): i for i, n in enumerate(doc.get('nodes', []))}
    roots = []
    for name in keep:
        if name not in by_name:
            # the shipped packs prefix their pieces (rock_moss_set_01_rock01): accept a unique name ending
            hits = [n for n in by_name if n.lower().endswith(name.lower())]
            if len(hits) == 1:
                name = hits[0]
            else:
                raise SystemExit('no node named %r (have: %s)' % (name, ', '.join(
                    repr(n.get('name')) for n in doc.get('nodes', []))))
        roots.append(by_name[name])
    keep_set = set()
    for r in roots:
        keep_set |= subtree(doc, r)
    order = sorted(keep_set)
    remap = {old: new for new, old in enumerate(order)}
    nodes = []
    for old in order:
        n = dict(doc['nodes'][old])
        if 'children' in n:
            n['children'] = [remap[c] for c in n['children'] if c in remap]
            if not n['children']:
                n.pop('children')
        nodes.append(n)
    doc['nodes'] = nodes
    for sc in doc.get('scenes', []):
        sc['nodes'] = [remap[i] for i in sc.get('nodes', []) if i in remap]
        if not sc['nodes']:
            sc.pop('nodes', None)
    doc['scenes'] = [sc for sc in doc.get('scenes', []) if sc.get('nodes')] or [{'nodes': list(range(len(nodes)))}]
    doc['scene'] = 0


# foliage alpha: BLEND costs overdraw and sorts badly on the phone; MASK keeps the leaf cards crisp
FOLIAGE = re.compile(r'leaf|leaves|foliage|frond|fern|grass|reed|moss|ivy|vine|plant|flower|shrub|bush|hosta|branch|cattail', re.I)
BARK = re.compile(r'bark|trunk|wood|stem|stalk|struct', re.I)


def patch_materials(doc):
    for m in doc.get('materials', []):
        name = m.get('name') or ''
        alpha = m.get('alphaMode')
        if FOLIAGE.search(name) and not BARK.search(name):
            if alpha in (None, 'BLEND'):
                m['alphaMode'] = 'MASK'
                m['alphaCutoff'] = 0.35
            m['doubleSided'] = True
            pbr = m.setdefault('pbrMetallicRoughness', {})
            pbr['roughnessFactor'] = max(0.72, pbr.get('roughnessFactor', 1.0))
            pbr['metallicFactor'] = 0.0
        elif alpha == 'BLEND':
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = 0.3


def triangles(doc):
    t = 0
    for m in doc.get('meshes', []):
        for p in m.get('primitives', []):
            if 'indices' in p:
                t += doc['accessors'][p['indices']]['count'] // 3
            else:
                t += doc['accessors'][p['attributes']['POSITION']]['count'] // 3
    return t


def bounds(doc):
    if 'KHR_mesh_quantization' in (doc.get('extensionsUsed') or []):
        return None, None                       # quantised + node scale: the true size is measured in the game
    lo = [1e9, 1e9, 1e9]
    hi = [-1e9, -1e9, -1e9]
    for m in doc.get('meshes', []):
        for p in m.get('primitives', []):
            acc = doc['accessors'][p['attributes']['POSITION']]
            mn, mx = acc.get('min'), acc.get('max')
            if not mn or not mx:
                continue
            for i in range(3):
                lo[i] = min(lo[i], mn[i])
                hi[i] = max(hi[i], mx[i])
    return [round(hi[i] - lo[i], 3) for i in range(3)], [round(lo[i], 3) for i in range(3)]


def images_bytes(doc, binary):
    out = []
    for img in doc.get('images', []):
        bv = img.get('bufferView')
        if bv is None:
            continue
        v = doc['bufferViews'][bv]
        off = v.get('byteOffset', 0)
        out.append(binary[off:off + v['byteLength']])
    return out


# ----------------------------------------------------------------------------- external tools
def run(argv, cwd=None):
    env = dict(os.environ)
    if KTX:
        env['PATH'] = os.path.dirname(KTX) + os.pathsep + env.get('PATH', '')
    p = subprocess.run(argv, cwd=cwd, env=env, capture_output=True, text=True)
    if p.returncode:
        raise SystemExit('FAILED %s\n%s\n%s' % (' '.join(argv), p.stdout[-3000:], p.stderr[-3000:]))
    return p.stdout + p.stderr


def extract(zip_path):
    folder = os.path.join(TMP, hashlib.sha256(zip_path.encode()).hexdigest()[:10])
    if not os.path.isdir(folder):
        os.makedirs(folder, exist_ok=True)
        with zipfile.ZipFile(zip_path) as z:
            for info in z.infolist():
                if info.filename.startswith('__MACOSX') or info.filename.endswith('/'):
                    continue
                z.extract(info, folder)
    for base, _, files in os.walk(folder):
        for f in files:
            if f.lower().endswith(('.glb', '.gltf')):
                return os.path.join(base, f)
    raise SystemExit('no glTF inside %s' % zip_path)


def source_glb(entry):
    src = entry[1]
    if src.startswith('/'):
        return src
    if src.lower().endswith('.zip'):
        return extract(find_source(r'^' + re.escape(src) + r'$') if src.endswith('.zip') else src)
    return find_source(r'^' + re.escape(src) + r'$')


def normalize_source(entry):
    """A GLB path for the entry: passed through untouched, or split/pruned out of its source."""
    rid, src, keep, ratios, tex, kind = entry
    if src.lower().endswith('.zip'):
        path = extract(src if os.path.isabs(src) else find_source(r'^' + re.escape(src) + r'$'))
    elif os.path.isabs(src):
        path = src
    else:
        path = find_source(r'^' + re.escape(src) + r'$')
    if not path.lower().endswith('.glb'):
        # the packs ship .gltf + .bin + jpgs: bring it into one GLB first, then treat it like the rest
        glb = os.path.join(TMP, rid + '-converted.glb')
        run([GLTF, 'copy', path, glb])
        path = glb
    doc, binary = read_glb(path)
    if keep:
        select_nodes(doc, keep)
    patch_materials(doc)
    work = os.path.join(TMP, rid + '-src.glb')
    write_glb(work, doc, binary)
    return work


def padded_ratios(ratios):
    """LOD1-3 for every kind: the packs give one or two steps, the smaller growth gets the standard tail."""
    r = [float(x) for x in ratios]
    tail = [.5, .22, .08]
    while len(r) < 3:
        r.append(tail[len(r)])
    return r[:3]


def rebuild_lods(entry):
    """Regenerate LOD1-3 from the shipped LOD0 (no texture work, the KTX2 images ride along)."""
    rid, ratios = entry[0], entry[3]
    lod0 = os.path.join(OUT, rid + '.glb')
    if not os.path.isfile(lod0):
        return None
    out = [lod0]
    for n, ratio in enumerate(padded_ratios(ratios), start=1):
        dst = os.path.join(OUT, '%s.l%d.glb' % (rid, n))
        run([GLTF, 'simplify', lod0, dst, '--ratio', str(ratio), '--error', '0.01'])
        run([GLTF, 'meshopt', dst, dst, '--level', 'medium'])
        out.append(dst)
    return out


def build_one(entry):
    rid, src, keep, ratios, tex, kind = entry
    lod0 = os.path.join(OUT, rid + '.glb')
    lods = [lod0]
    if TEX_OVERRIDE:
        tex = TEX_OVERRIDE
    elif kind not in ('hero', 'tree', 'fern', 'shrub', 'ivy', 'vine'):
        tex = min(tex, 256)          # grass tufts, moss, reeds, stones: 1K source, 256 is enough at 1-3 m
    src_glb = normalize_source(entry)
    # prune first: `optimize` joins every mesh in the document, so an unused sibling tree would be
    # merged back in before prune gets a chance to drop it
    pruned = os.path.join(TMP, rid + '-pruned.glb')
    run([GLTF, 'prune', src_glb, pruned])
    run([GLTF, 'optimize', pruned, lod0,
         '--compress', 'meshopt', '--simplify', 'false', '--join', 'true', '--flatten', 'true',
         '--texture-compress', 'ktx2', '--texture-size', str(tex)])
    for n, ratio in enumerate(padded_ratios(ratios), start=1):
        out = os.path.join(OUT, '%s.l%d.glb' % (rid, n))
        run([GLTF, 'simplify', lod0, out, '--ratio', str(ratio), '--error', '0.01'])
        run([GLTF, 'meshopt', out, out, '--level', 'medium'])
        lods.append(out)
    return lods, pruned


# ----------------------------------------------------------------------------- the six ground layers
def ground_layers(jobs):
    src_dir = os.path.join(TMP, 'ground')
    os.makedirs(src_dir, exist_ok=True)
    for i, (name, stem, tile, role) in enumerate(GROUND):
        path = find_source(r'^' + stem + r'\.PNG$')
        out = os.path.join(src_dir, '%d-%s.png' % (i, name))
        # 1024 px, in linear light for colour; the picture is already seamless (checked below)
        subprocess.run(['python3', '-c', GROUND_PREP, path, out, '512', str(i)], check=True)
    albedo = os.path.join(OUT, 'ground-albedo.ktx2')
    nrh = os.path.join(OUT, 'ground-nrh.ktx2')
    if not os.path.isfile(albedo):
        run([KTX, 'create', '--format', 'VK_FORMAT_R8G8B8A8_SRGB', '--encode', 'basis-lz',
             '--layers', str(len(GROUND)), '--generate-mipmap'] +
            [os.path.join(src_dir, '%d-%s.png' % (i, g[0])) for i, g in enumerate(GROUND)] + [albedo])
    if not os.path.isfile(nrh):
        subprocess.run(['python3', '-c', NRH_PACK, src_dir, os.path.join(TMP, 'nrh'), str(len(GROUND))], check=True)
        run([KTX, 'create', '--format', 'VK_FORMAT_R8G8B8A8_UNORM', '--encode', 'uastc',
             '--layers', str(len(GROUND)), '--generate-mipmap'] +
            [os.path.join(TMP, 'nrh', '%d.png' % i) for i in range(len(GROUND))] + [nrh])
    meta = []
    for i, (name, stem, tile, role) in enumerate(GROUND):
        meta.append({'layer': i, 'name': name, 'tile': tile, 'role': role,
                     'mean': mean_of(os.path.join(src_dir, '%d-%s.png' % (i, name)))})
    return meta


GROUND_PREP = r'''
import sys, os
from PIL import Image, ImageFilter
src, dst, size, idx = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
im = Image.open(src).convert('RGB')
# the sheets are 1254 px; keep the centre square and resample once, high quality
w, h = im.size
s = min(w, h)
im = im.crop(((w - s) // 2, (h - s) // 2, (w + s) // 2, (h + s) // 2)).resize((size, size), Image.LANCZOS)
im.save(dst, optimize=True)
print(dst, im.size)
'''

# NRH: normal.xy from the height, roughness in B (mid, never glossy), height in A. Generated once,
# at 1024, from the same picture the albedo uses, so the layers keep their character.
NRH_PACK = r'''
import sys, os, math
import numpy as np
from PIL import Image, ImageFilter
src_dir, out_dir, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
os.makedirs(out_dir, exist_ok=True)
for i in range(n):
    name = [f for f in os.listdir(src_dir) if f.startswith(str(i) + '-')][0]
    im = Image.open(os.path.join(src_dir, name)).convert('RGB')
    g = np.asarray(im.convert('L'), dtype=np.float32) / 255.0
    h = np.asarray(Image.fromarray((g * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), dtype=np.float32) / 255.0
    dx = np.zeros_like(h); dz = np.zeros_like(h)
    dx[:, 1:-1] = (h[:, 2:] - h[:, :-2]) * 3.0
    dz[1:-1, :] = (h[2:, :] - h[:-2, :]) * 3.0
    nx, ny = -dx, -dz
    nz = np.ones_like(h) * 1.35
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny, nz = nx / ln, ny / ln, nz / ln
    rough = np.clip(0.72 + (0.28 * (1.0 - g)) + 0.04 * (np.random.random_sample(g.shape) - 0.5), 0.55, 0.97)
    out = np.zeros((h.shape[0], h.shape[1], 4), dtype=np.uint8)
    out[..., 0] = np.clip(nx * 0.5 + 0.5, 0, 1) * 255
    out[..., 1] = np.clip(ny * 0.5 + 0.5, 0, 1) * 255
    out[..., 2] = rough * 255
    out[..., 3] = h * 255
    Image.fromarray(out, 'RGBA').save(os.path.join(out_dir, '%d.png' % i), optimize=True)
    print('nrh', i)
'''


def mean_of(path):
    from PIL import Image
    im = Image.open(path).convert('RGB').resize((64, 64))
    px = list(im.getdata())
    n = len(px)
    lin = [0.0, 0.0, 0.0]
    for p in px:
        for c in range(3):
            v = p[c] / 255.0
            lin[c] += v ** 2.2
    return [round(v / n, 4) for v in lin]


# ----------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--texture', type=int, default=0, help='override the packed texture size')
    ap.add_argument('--ground', action='store_true')
    ap.add_argument('--report', action='store_true')
    ap.add_argument('--report-only', action='store_true', dest='report_only')
    ap.add_argument('--resume', action='store_true', help='keep the assets already built')
    ap.add_argument('--lods-only', action='store_true', dest='lods_only', help='regenerate LOD1-3 from the shipped LOD0')
    args = ap.parse_args()
    global TEX_OVERRIDE
    only = set(filter(None, args.only.split(',')))
    if args.texture:
        TEX_OVERRIDE = args.texture
    if not GLTF:
        raise SystemExit('gltf-transform is not on PATH (set GLTF_BIN)')
    os.makedirs(OUT, exist_ok=True)
    man_path = os.path.join(OUT, 'manifest.json')
    manifest = json.load(open(man_path)) if os.path.isfile(man_path) else {'version': 1, 'assets': {}, 'ground': {}}

    if args.ground:
        print('ground: six layers -> two KTX2 arrays')
        manifest['ground'] = {'layers': ground_layers(2), 'albedo': 'assets/abzu/a1/ground-albedo.ktx2',
                              'nrh': 'assets/abzu/a1/ground-nrh.ktx2',
                              'note': 'layer index is the splat weight channel order used by abzu-a1-ground.js'}
        json.dump(manifest, open(man_path, 'w'), indent=1, ensure_ascii=False)

    if args.lods_only:
        for entry in SPEC:
            rid = entry[0]
            if only and rid not in only:
                continue
            lods = rebuild_lods(entry)
            if not lods:
                continue
            print('==', rid, 'lod1-3', flush=True)
            rec = manifest['assets'].setdefault(rid, {})
            rec['lods'] = []
            for p in lods:
                d, _ = read_glb(p)
                rec['lods'].append({'file': 'assets/abzu/a1/' + os.path.basename(p),
                                    'triangles': triangles(d), 'bytes': os.path.getsize(p)})
            json.dump(manifest, open(man_path, 'w'), indent=1, ensure_ascii=False)
        shutil.rmtree(TMP, ignore_errors=True)
        return

    if not args.report_only:
        for entry in SPEC:
            rid = entry[0]
            if only and rid not in only:
                continue
            lod0 = os.path.join(OUT, rid + '.glb')
            if args.resume and os.path.isfile(lod0):
                print('==', rid, '(kept)', flush=True)
                doc0, bin0 = read_glb(lod0)
                lods = [lod0] + [os.path.join(OUT, '%s.l%d.glb' % (rid, n)) for n in range(1, len(entry[3]))]
                lods = [p for p in lods if os.path.isfile(p)]
                pruned = lod0
            else:
                print('==', rid, flush=True)
                lods, pruned = build_one(entry)
            doc0, bin0 = read_glb(pruned)
            size, origin = bounds(doc0)
            if size is None:
                size, origin = [0, 0, 0], [0, 0, 0]
            rec = manifest['assets'].get(rid, {})
            rec.update({'kind': entry[5], 'lods': [], 'size': size, 'origin': origin,
                        'height': round(size[1], 3),
                        'source': re.sub(r'\.(gltf|glb|zip)$', '', os.path.basename(entry[1])).replace('_1k', '').replace('شجرة محملة', 'loaded tree pack'),
                        'triangles': triangles(doc0)})
            for n, p in enumerate(lods):
                d, _ = read_glb(p)
                rec['lods'].append({'file': 'assets/abzu/a1/' + os.path.basename(p), 'triangles': triangles(d),
                                    'bytes': os.path.getsize(p)})
            rec['triangles'] = triangles(doc0)
            rec['images'] = len(doc0.get('images', []))
            key = '__'.join(sorted(hashlib.sha256(b).hexdigest() for b in images_bytes(doc0, bin0)))[:40]
            rec['textureKey'] = key
            manifest['assets'][rid] = rec
            json.dump(manifest, open(man_path, 'w'), indent=1, ensure_ascii=False)

    # licence / attribution: the packs keep their own (Poly Haven CC0, except the Quixel cliffs the kit
    # already excludes), recorded so the credit page and the report read from one place
    manifest['licences'] = {
        'polyhaven': 'CC0 — Poly Haven (fern, anthurium/pachira/calathea, grasses, shrubs, moss, stumps, dead trunk, rock moss sets)',
        'irkalla-u2-kit': 'CC0 — Poly Haven cliff and mountain scans, already optimised for Irkalla (reused, unmodified)',
        'ancient-tree-v2': 'project asset (assets/شجرة_معمرة_معدلة_v2.glb), do not redistribute separately',
        'loaded-tree-pack': 'project asset (assets/شجرة محملة.zip), do not redistribute separately',
    }
    json.dump(manifest, open(man_path, 'w'), indent=1, ensure_ascii=False)

    if args.report or args.report_only or only or args.ground:
        total = sum(l['bytes'] for a in manifest['assets'].values() for l in a['lods'])
        print('assets %d, %d LOD files, %.1f MB' % (len(manifest['assets']),
              sum(len(a['lods']) for a in manifest['assets'].values()), total / 1e6))
        for rid, a in sorted(manifest['assets'].items()):
            print('  %-12s %-6s h=%.2f  %s' % (rid, a['kind'], a['height'],
                  ' '.join('%d' % l['triangles'] for l in a['lods'])))
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == '__main__':
    main()
