"""Small mesh toolkit for re-dressing the Ganzir relic set (numpy only)."""
import json, struct, numpy as np
import glbio

TILE = 0.0485  # uv per metre for every tiling material in the source file


class M:
    def __init__(s, pos, nrm, uv, idx, mat, tan=None, col=None):
        s.pos = np.asarray(pos, np.float64).reshape(-1, 3)
        s.nrm = np.asarray(nrm, np.float64).reshape(-1, 3)
        s.uv = np.asarray(uv, np.float64).reshape(-1, 2) if uv is not None else None
        s.idx = np.asarray(idx, np.int64).reshape(-1, 3)
        s.mat = mat
        s.tan = None if tan is None else np.asarray(tan, np.float64).reshape(-1, 4)
        if col is not None:
            col = np.asarray(col, np.float64)
            col = col.reshape(len(s.pos), -1) if len(s.pos) else col.reshape(0, 4)
            if col.shape[1] == 3: col = np.c_[col, np.ones(len(col))]
        s.col = col

    def copy(s):
        return M(s.pos.copy(), s.nrm.copy(), None if s.uv is None else s.uv.copy(), s.idx.copy(), s.mat,
                 None if s.tan is None else s.tan.copy(), None if s.col is None else s.col.copy())

    @property
    def nv(s): return len(s.pos)

    @property
    def nt(s): return len(s.idx)

    def attrs(s):
        a = {'pos': s.pos, 'nrm': s.nrm}
        if s.uv is not None: a['uv'] = s.uv
        if s.tan is not None: a['tan'] = s.tan
        if s.col is not None: a['col'] = s.col
        return a

    def centroids(s):
        return s.pos[s.idx].mean(1)

    def face_normals(s):
        p = s.pos[s.idx]
        n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        l = np.linalg.norm(n, axis=1, keepdims=True)
        return n / np.maximum(l, 1e-12)

    def bbox(s):
        return s.pos.min(0), s.pos.max(0)


def from_prim(p):
    return M(p['POSITION'], p['NORMAL'], p.get('TEXCOORD_0'), p['indices'], p['material'],
             p.get('TANGENT'), p.get('COLOR_0'))


def subset(m, tri_mask):
    idx = m.idx[tri_mask]
    used, inv = np.unique(idx.reshape(-1), return_inverse=True)
    o = M(m.pos[used], m.nrm[used], None if m.uv is None else m.uv[used], inv.reshape(-1, 3), m.mat,
          None if m.tan is None else m.tan[used], None if m.col is None else m.col[used])
    return o


def concat(ms, mat=None):
    ms = [m for m in ms if m is not None and m.nt]
    if not ms: return None
    mat = ms[0].mat if mat is None else mat
    off = 0; P = []; N = []; U = []; T = []; C = []; I = []
    has_uv = all(m.uv is not None for m in ms)
    has_tan = all(m.tan is not None for m in ms)
    has_col = any(m.col is not None for m in ms)
    for m in ms:
        P.append(m.pos); N.append(m.nrm); I.append(m.idx + off); off += m.nv
        if has_uv: U.append(m.uv)
        if has_tan: T.append(m.tan)
        if has_col: C.append(m.col if m.col is not None else np.ones((m.nv, 4)))
    return M(np.concatenate(P), np.concatenate(N), np.concatenate(U) if has_uv else None, np.concatenate(I), mat,
             np.concatenate(T) if has_tan else None, np.concatenate(C) if has_col else None)


def clip(m, n, d, return_cut=False):
    """Keep the part with dot(n,p)+d <= 0. Interpolates every attribute; shares cut vertices."""
    n = np.asarray(n, np.float64)
    sd = m.pos @ n + d
    inside = sd <= 1e-9
    tri_in = inside[m.idx]
    cnt = tri_in.sum(1)
    attrs = m.attrs()
    new = {k: [v] for k, v in attrs.items()}
    nv = m.nv
    cache = {}
    cut_verts = set()

    def edge_vert(a, b):
        nonlocal nv
        key = (a, b) if a < b else (b, a)
        if key in cache: return cache[key]
        t = sd[a] / (sd[a] - sd[b])
        for k, v in attrs.items():
            x = v[a] + (v[b] - v[a]) * t
            if k == 'nrm': x = x / max(np.linalg.norm(x), 1e-12)
            if k == 'tan':
                x = x.copy(); x[:3] /= max(np.linalg.norm(x[:3]), 1e-12); x[3] = v[a][3]
            new[k].append(x[None])
        cache[key] = nv; cut_verts.add(nv); nv += 1
        return cache[key]

    out = [m.idx[cnt == 3]]
    for ti in np.nonzero((cnt == 1) | (cnt == 2))[0]:
        tri = m.idx[ti]; fl = tri_in[ti]
        if cnt[ti] == 1:
            r = int(np.argmax(fl))
            a, b, c = tri[r], tri[(r + 1) % 3], tri[(r + 2) % 3]
            out.append(np.array([[a, edge_vert(a, b), edge_vert(a, c)]]))
        else:
            r = int(np.argmin(fl))
            c, a, b = tri[r], tri[(r + 1) % 3], tri[(r + 2) % 3]
            bc = edge_vert(b, c); ca = edge_vert(c, a)
            out.append(np.array([[a, b, bc], [a, bc, ca]]))
    for k in new: new[k] = np.concatenate(new[k])
    idx = np.concatenate(out) if out else np.zeros((0, 3), np.int64)
    # mark original vertices lying on the plane as cut vertices too
    for v in np.nonzero(np.abs(sd) <= 1e-9)[0]: cut_verts.add(int(v))
    o = M(new['pos'], new['nrm'], new.get('uv'), idx, m.mat, new.get('tan'), new.get('col'))
    o = subset(o, np.ones(o.nt, bool)) if not return_cut else o
    if return_cut:
        return o, cut_verts
    return o


def clip_box(m, lo, hi):
    """Clip to an axis aligned box (None entries = unbounded)."""
    for ax in range(3):
        e = np.zeros(3); e[ax] = 1
        if lo[ax] is not None: m = clip(m, -e, lo[ax])
        if m.nt == 0: return m
        if hi[ax] is not None: m = clip(m, e, -hi[ax])
        if m.nt == 0: return m
    return m


def boundary_edges(m):
    t = m.idx
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    es = np.sort(e, 1)
    u, inv, c = np.unique(es, axis=0, return_inverse=True, return_counts=True)
    return e[c[inv] == 1]  # oriented as in their triangle


def transform(m, f, h=1e-4):
    """Apply a (vectorised) point map; normals/tangents follow the local Jacobian."""
    o = m.copy()
    p = m.pos
    o.pos = f(p)
    J = np.zeros((m.nv, 3, 3))
    for k in range(3):
        dp = np.zeros(3); dp[k] = h
        J[:, :, k] = (f(p + dp) - f(p - dp)) / (2 * h)
    det = np.linalg.det(J)
    Jit = np.transpose(np.linalg.inv(J), (0, 2, 1))
    n = np.einsum('nij,nj->ni', Jit, m.nrm)
    o.nrm = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    if m.tan is not None:
        t = np.einsum('nij,nj->ni', J, m.tan[:, :3])
        t = t - o.nrm * np.sum(t * o.nrm, 1, keepdims=True)
        t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-12)
        o.tan = np.c_[t, m.tan[:, 3] * np.sign(det)]
    if np.median(det) < 0:
        o.idx = o.idx[:, ::-1].copy()
    return o


def affine(m, A, b=(0, 0, 0)):
    A = np.asarray(A, np.float64); b = np.asarray(b, np.float64)
    return transform(m, lambda p: p @ A.T + b)


def rot_y(deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def compute_tangents(m):
    """MikkTSpace-like per-vertex tangents from uv derivatives (vertices already split at seams)."""
    p = m.pos[m.idx]; w = m.uv[m.idx]
    e1 = p[:, 1] - p[:, 0]; e2 = p[:, 2] - p[:, 0]
    d1 = w[:, 1] - w[:, 0]; d2 = w[:, 2] - w[:, 0]
    r = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    r = np.where(np.abs(r) < 1e-14, 1e-14, r)
    sdir = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / r[:, None]
    tdir = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / r[:, None]
    T = np.zeros((m.nv, 3)); B = np.zeros((m.nv, 3))
    for k in range(3):
        np.add.at(T, m.idx[:, k], sdir); np.add.at(B, m.idx[:, k], tdir)
    n = m.nrm
    t = T - n * np.sum(T * n, 1, keepdims=True)
    bad = np.linalg.norm(t, axis=1) < 1e-10
    alt = np.cross(n, np.where(np.abs(n[:, 1:2]) < .9, [[0, 1, 0]], [[1, 0, 0]]))
    t[bad] = alt[bad]
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-12)
    wsign = np.where(np.sum(np.cross(n, t) * B, 1) < 0, -1.0, 1.0)
    m.tan = np.c_[t, wsign]
    return m


def recompute_normals(m):
    p = m.pos[m.idx]
    fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    N = np.zeros((m.nv, 3))
    for k in range(3): np.add.at(N, m.idx[:, k], fn)
    m.nrm = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    return m


def quad_strip_mesh(verts, mat, uvs=None):
    pass


def planar_quads(quads, mat, scale, uv_axes=None, col=None):
    """quads: list of 4 corner arrays (counter-clockwise seen from outside). Tiling uv in metres*TILE."""
    P = []; N = []; U = []; I = []
    for q in quads:
        q = np.asarray(q, np.float64)
        n = np.cross(q[1] - q[0], q[2] - q[0]); n /= np.linalg.norm(n)
        # box projection on the dominant axis, in world metres
        ax = int(np.argmax(np.abs(n)))
        if ax == 0: u = q[:, 2] * -np.sign(n[0]); v = q[:, 1]
        elif ax == 2: u = q[:, 0] * np.sign(n[2]); v = q[:, 1]
        else: u = q[:, 0]; v = q[:, 2] * np.sign(n[1])
        base = len(P) * 4
        P.append(q); N.append(np.repeat(n[None], 4, 0))
        U.append(np.c_[u, -v] * scale * TILE)
        I.append([[base, base + 1, base + 2], [base, base + 2, base + 3]])
    m = M(np.concatenate(P), np.concatenate(N), np.concatenate(U), np.concatenate(I), mat)
    if col is not None: m.col = np.tile(col, (m.nv, 1))
    return compute_tangents(m)


def box(lo, hi, mat, scale, faces='xXyYzZ', col=None):
    (x0, y0, z0), (x1, y1, z1) = lo, hi
    F = {
        'x': [(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)],
        'X': [(x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1)],
        'y': [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
        'Y': [(x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0)],
        'z': [(x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0)],
        'Z': [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)],
    }
    return planar_quads([F[c] for c in faces], mat, scale, col=col)


def skirt(m, verts, dirn, length, mat=None):
    """Extrude the boundary edges whose two vertices are in `verts` by `dirn*length`."""
    be = boundary_edges(m)
    vs = np.zeros(m.nv, bool); vs[list(verts)] = True
    be = be[vs[be[:, 0]] & vs[be[:, 1]]]
    if len(be) == 0: return None
    dirn = np.asarray(dirn, np.float64); dirn = dirn / np.linalg.norm(dirn)
    a, b = be[:, 0], be[:, 1]
    P = np.concatenate([m.pos[a], m.pos[b], m.pos[b] + dirn * length, m.pos[a] + dirn * length])
    k = len(be)
    fn = np.cross(m.pos[b] - m.pos[a], dirn)
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    # orient: boundary edge (a,b) runs along its own triangle, so the outward side is (b-a) x dirn ... flip
    fn = -fn
    N = np.concatenate([fn] * 4)
    U = np.concatenate([m.uv[a], m.uv[b], m.uv[b], m.uv[a]]) if m.uv is not None else None
    ar = np.arange(k)
    I = np.concatenate([np.c_[ar, ar + 3 * k, ar + 2 * k], np.c_[ar, ar + 2 * k, ar + k]])
    o = M(P, N, U, I, m.mat if mat is None else mat)
    if m.col is not None: o.col = np.concatenate([m.col[a], m.col[b], m.col[b], m.col[a]])
    # make winding agree with the normal
    fnn = o.face_normals()
    flip = np.sum(fnn * o.nrm[o.idx[:, 0]], 1) < 0
    o.idx[flip] = o.idx[flip][:, ::-1]
    return compute_tangents(o) if o.uv is not None else o


def weld(m, eps=1e-6):
    key = [np.round(m.pos / eps)]
    key.append(np.round(m.nrm * 1e4))
    if m.uv is not None: key.append(np.round(m.uv / 1e-6))
    K = np.concatenate(key, 1).astype(np.int64)
    _, first, inv = np.unique(K, axis=0, return_index=True, return_inverse=True)
    o = M(m.pos[first], m.nrm[first], None if m.uv is None else m.uv[first], inv.reshape(-1)[m.idx], m.mat,
          None if m.tan is None else m.tan[first], None if m.col is None else m.col[first])
    # drop degenerate triangles
    t = o.idx
    ok = (t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])
    p = o.pos[t]
    area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)
    return subset(o, ok & (area > 1e-12))


# ---------------------------------------------------------------- GLB writer
def write_glb(path, src_json, src_bin, meshes, nodes, image_bytes=None):
    """meshes: list of (name, [M...]); nodes: list of node dicts (mesh index refers to `meshes`).
    Materials/textures/samplers are copied; images come from src_bin unless image_bytes[i] given."""
    j = {'asset': {'generator': 'Sin1 relic redress', 'version': '2.0'}}
    bin_parts = []; off = 0; views = []; accs = []

    def add_view(data, target=None):
        nonlocal off
        pad = (-off) % 4
        if pad: bin_parts.append(b'\0' * pad); off += pad
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target: v['target'] = target
        bin_parts.append(data); off += len(data); views.append(v)
        return len(views) - 1

    def add_acc(arr, typ, comp=5126, target=34962, minmax=False):
        arr = np.ascontiguousarray(arr)
        vi = add_view(arr.tobytes(), target)
        a = {'bufferView': vi, 'componentType': comp, 'count': int(arr.shape[0]), 'type': typ}
        if minmax:
            a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a)
        return len(accs) - 1

    images = []
    for i, im in enumerate(src_json['images']):
        data = image_bytes[i] if image_bytes and i in image_bytes else glbio.image(src_json, src_bin, i)
        vi = add_view(bytes(data))
        images.append({'name': im['name'], 'mimeType': im['mimeType'], 'bufferView': vi})
    gmeshes = []
    for name, prims in meshes:
        gp = []
        for m in prims:
            if m is None or m.nt == 0: continue
            at = {'POSITION': add_acc(m.pos.astype(np.float32), 'VEC3', minmax=True),
                  'NORMAL': add_acc(m.nrm.astype(np.float32), 'VEC3')}
            if m.tan is not None: at['TANGENT'] = add_acc(m.tan.astype(np.float32), 'VEC4')
            if m.uv is not None: at['TEXCOORD_0'] = add_acc(m.uv.astype(np.float32), 'VEC2')
            if m.col is not None:
                if m.col.shape[1] == 4 and np.allclose(m.col[:, 3], 1.0):
                    at['COLOR_0'] = add_acc(np.ascontiguousarray(m.col[:, :3]).astype(np.float32), 'VEC3')
                else:
                    at['COLOR_0'] = add_acc(m.col.astype(np.float32), 'VEC4')
            ind = add_acc(m.idx.reshape(-1).astype(np.uint32), 'SCALAR', 5125, 34963)
            gp.append({'attributes': at, 'indices': ind, 'material': int(m.mat), 'mode': 4})
        gmeshes.append({'name': name, 'primitives': gp})
    j.update({'accessors': accs, 'bufferViews': views, 'samplers': src_json['samplers'],
              'textures': src_json['textures'], 'images': images, 'materials': src_json['materials'],
              'meshes': gmeshes, 'nodes': nodes, 'scenes': src_json['scenes'], 'scene': src_json.get('scene', 0),
              'extensionsUsed': [e for e in src_json['extensionsUsed'] if e not in
                                 ('EXT_meshopt_compression', 'KHR_mesh_quantization')],
              'extensionsRequired': ['KHR_texture_basisu']})
    binb = b''.join(bin_parts); binb += b'\0' * ((-len(binb)) % 4)
    j['buffers'] = [{'byteLength': len(binb)}]
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((-len(js)) % 4)
    out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(binb))
    out += struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(binb), b'BIN\0') + binb
    open(path, 'wb').write(out)


def components(m, eps=1e-5):
    """Connected components by welded position. Returns list of triangle masks."""
    q = np.round(m.pos / eps).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    parent = np.arange(inv.max() + 1)

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]; a = parent[a]
        return a
    t = inv[m.idx]
    for a, b, c in t:
        ra, rb, rc = find(a), find(b), find(c)
        parent[rb] = ra; parent[find(rc)] = ra
    roots = np.array([find(x) for x in t[:, 0]])
    labs, lab = np.unique(roots, return_inverse=True)
    return [lab == k for k in range(len(labs))]


# ---------------------------------------------------------------- symmetry operations
def mirror_z(m, zm):
    return transform(m, lambda p: np.c_[p[:, 0], p[:, 1], 2 * zm - p[:, 2]])


def front_back(m, zm):
    """Keep the half in front of z=zm and mirror it behind: the back shows the front drawing."""
    f = clip(m, (0, 0, -1), zm)
    if f.nt == 0: return f
    return concat([f, mirror_z(f, zm)])


def wedge(m, cx=0.0, cz=0.0):
    """Front quarter {z-cz >= |x-cx|}."""
    s = 1 / np.sqrt(2)
    m = clip(m, (s, 0, -s), s * (cz - cx))
    if m.nt == 0: return m
    return clip(m, (-s, 0, -s), s * cx + s * cz)


def _about(m, cx, cz, fn):
    return transform(m, lambda p: (lambda q: np.c_[q[:, 0] + cx, q[:, 1], q[:, 2] + cz])(fn(np.c_[p[:, 0] - cx, p[:, 1], p[:, 2] - cz])))


def c4(m, cx=0.0, cz=0.0):
    """Four rotated copies of the front quarter (square plans, consistent direction)."""
    w = wedge(m, cx, cz)
    if w.nt == 0: return None
    out = []
    for k in range(4):
        R = rot_y(90 * k)
        out.append(_about(w, cx, cz, lambda q, R=R: q @ R.T))
    return concat(out)


def d4(m, cx=0.0, cz=0.0):
    """Front quarter + mirror across the 45 deg plane, then both turned 180 deg: every seam is continuous."""
    w = wedge(m, cx, cz)
    if w.nt == 0: return None
    sw = lambda q: np.c_[q[:, 2], q[:, 1], q[:, 0]]
    r180 = lambda q: np.c_[-q[:, 0], q[:, 1], -q[:, 2]]
    a = w
    b = _about(w, cx, cz, sw)
    c = _about(w, cx, cz, r180)
    d = _about(w, cx, cz, lambda q: r180(sw(q)))
    return concat([a, b, c, d])


# ---------------------------------------------------------------- relief panels
def _skirt_cut(m, region, zref, depth, tol=1e-6):
    """Close relief cut along the region border by walls going back to zref-depth."""
    x0, x1, y0, y1 = region
    be = boundary_edges(m)
    p = m.pos
    on = lambda v: (np.abs(p[v, 0] - x0) < tol) | (np.abs(p[v, 0] - x1) < tol) | (np.abs(p[v, 1] - y0) < tol) | (np.abs(p[v, 1] - y1) < tol)
    be = be[on(be[:, 0]) & on(be[:, 1])]
    if len(be) == 0: return None
    a, b = be[:, 0], be[:, 1]
    za = zref(p[a, 0], p[a, 1]) - depth; zb = zref(p[b, 0], p[b, 1]) - depth
    pa2 = p[a].copy(); pa2[:, 2] = np.minimum(za, p[a, 2]); pb2 = p[b].copy(); pb2[:, 2] = np.minimum(zb, p[b, 2])
    k = len(be)
    P = np.concatenate([p[a], p[b], pb2, pa2])
    U = np.concatenate([m.uv[a], m.uv[b], m.uv[b], m.uv[a]])
    ar = np.arange(k)
    I = np.concatenate([np.c_[ar, ar + k, ar + 2 * k], np.c_[ar, ar + 2 * k, ar + 3 * k]])
    o = M(P, np.zeros_like(P), U, I, m.mat)
    if m.col is not None: o.col = np.concatenate([m.col[a], m.col[b], m.col[b], m.col[a]])
    # outward = away from the region centre
    c = np.array([(x0 + x1) / 2, (y0 + y1) / 2])
    fn = o.face_normals()
    mid = o.pos[o.idx].mean(1)
    out = np.c_[mid[:, 0] - c[0], mid[:, 1] - c[1], np.zeros(len(mid))]
    flip = np.sum(fn * out, 1) < 0
    o.idx[flip] = o.idx[flip][:, ::-1]
    fn = o.face_normals()
    N = np.zeros((o.nv, 3))
    for j in range(3): np.add.at(N, o.idx[:, j], fn)
    o.nrm = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    return compute_tangents(o)


def cut_panel(prims, region, zmin, zref, depth=0.02, mats=None, max_back=-0.3, zmax=None):
    """Front-facing relief inside region=(x0,x1,y0,y1) with z>=zmin, with closed cut edges.
    Returns list of meshes still in source coordinates."""
    x0, x1, y0, y1 = region
    out = []
    for m in prims:
        if mats is not None and m.mat not in mats: continue
        c = clip_box(m, (x0, y0, zmin), (x1, y1, zmax))
        if c.nt == 0: continue
        c = subset(c, c.face_normals()[:, 2] > max_back)
        if c.nt == 0: continue
        out.append(c)
        if c.uv is not None:
            s = _skirt_cut(c, region, zref, depth)
            if s is not None: out.append(s)
    return out


def place(meshes, src_origin, zref, O, U, V, N, k=1.0, lift=0.004, flip_h=False):
    """Map source (x,y,z) -> O + (x-x0)*k*U + (y-y0)*k*V + ((z-zref)*k+lift)*N."""
    x0, y0 = src_origin
    O, U, V, N = (np.asarray(a, np.float64) for a in (O, U, V, N))

    def f(p):
        s = (p[:, 0] - x0) * k; t = (p[:, 1] - y0) * k
        h = (p[:, 2] - zref(p[:, 0], p[:, 1])) * k + lift
        return O + s[:, None] * U + t[:, None] * V + h[:, None] * N
    return [transform(m, f) for m in meshes]


def zref_fit(prims, region, zmin, q=10, mats=(0,)):
    """Plane z = a + b*y through the q-th percentile of the relief depth per height (the panel ground)."""
    x0, x1, y0, y1 = region
    P = np.concatenate([m.pos for m in prims if m.mat in mats])
    s = P[(P[:, 0] >= x0) & (P[:, 0] <= x1) & (P[:, 1] >= y0) & (P[:, 1] <= y1) & (P[:, 2] >= zmin)]
    bins = np.linspace(y0, y1, 12)
    Y = []; Z = []
    for a, b in zip(bins[:-1], bins[1:]):
        t = s[(s[:, 1] >= a) & (s[:, 1] < b)]
        if len(t) > 5: Y.append((a + b) / 2); Z.append(np.percentile(t[:, 2], q))
    A = np.c_[np.ones(len(Y)), Y]
    (a, b), *_ = np.linalg.lstsq(A, np.array(Z), rcond=None)
    return lambda x, y: a + b * np.asarray(y)
