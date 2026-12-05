"""Per-relic rebuilds of the Ganzir furniture pack (mesh indices of the source file):
pillar 0 and dais 13 (dihedral symmetry from the front quarter), rings 10-12 and the gate's
violet field 5 (front mirrored behind), gate 4 and altar 14 (front mirrored behind, relief panels
cut from the front placed on the sides), brazier 2 and obelisks 6-9 (front drawing carried
round all four faces), throne 1 (throne.py)."""
import numpy as np, kit

ATLAS, CHIPPED, UNEVEN, BRONZE, BLUE, VELVET, GEM, MAGIC = range(8)


def side_profile(prims, eps=0.004, step=0.0025):
    """Half width hw(y) and front edge zs(y) of the +x side faces."""
    V = []
    for m in prims:
        if m.mat in (GEM, MAGIC): continue
        fn = m.face_normals(); sel = fn[:, 0] > 0.9
        if sel.any(): V.append(m.pos[np.unique(m.idx[sel])])
    V = np.concatenate(V)
    ys = np.arange(V[:, 1].min(), V[:, 1].max() + step, step)
    hw = np.full(len(ys), np.nan); zs = np.full(len(ys), np.nan)
    for i, y in enumerate(ys):
        s = V[np.abs(V[:, 1] - y) < eps]
        if len(s) == 0: continue
        hw[i] = s[:, 0].max()
        zs[i] = s[s[:, 0] > hw[i] - 0.01, 2].max()
    ok = ~np.isnan(hw)
    hw = np.interp(ys, ys[ok], hw[ok]); zs = np.interp(ys, ys[ok], zs[ok])
    return ys, hw, zs


def shear_z(prims, ys, dz):
    f = lambda p: np.c_[p[:, 0], p[:, 1], p[:, 2] + np.interp(p[:, 1], ys, dz)]
    return [kit.transform(m, f) for m in prims]


def retile(m, scale):
    """Re-project tiling uvs (world metres) after a deformation."""
    if m.mat in (ATLAS, GEM, MAGIC) or m.uv is None: return m
    n = m.nrm; p = m.pos * scale
    ax = np.argmax(np.abs(n), 1)
    u = np.where(ax == 0, -p[:, 2] * np.sign(n[:, 0]), np.where(ax == 2, p[:, 0] * np.sign(n[:, 2]), p[:, 0]))
    v = np.where(ax == 1, p[:, 2] * np.sign(n[:, 1]), p[:, 1])
    m.uv = np.c_[u, -v] * kit.TILE
    return kit.compute_tangents(m)


def reskin(m, mask, scale, mat):
    """Faces `mask` of m as a new mesh in a tiling material, projected along each face's own axis
    (for surfaces the front projection only streaks). Returns (rest, reskinned)."""
    if not mask.any(): return m, None
    fn = m.face_normals()
    s = kit.subset(m, mask)
    k = s.idx.reshape(-1)
    f = np.repeat(fn[mask], 3, axis=0)
    w = kit.M(s.pos[k], s.nrm[k], None, np.arange(len(k)).reshape(-1, 3), mat, None,
              None if s.col is None else s.col[k])
    p = w.pos * scale; ax = np.argmax(np.abs(f), 1)
    u = np.where(ax == 0, -p[:, 2] * np.sign(f[:, 0]), p[:, 0])
    v = np.where(ax == 0, p[:, 1], np.where(ax == 1, p[:, 2] * np.sign(f[:, 1]), p[:, 1]))
    w.uv = np.c_[u, -v] * kit.TILE
    return kit.subset(m, ~mask), kit.compute_tangents(w)


def side_skin(prims, scale, sel, mat=BRONZE, thr=0.35):
    """Re-skin the steep walls of the front relief (where the front projection streaks)
    with a tiling material projected along the wall's own axis."""
    out = []
    for m in prims:
        if m.mat != ATLAS:
            out.append(m); continue
        fn = m.face_normals(); c = m.pos[m.idx].mean(1)
        rest, sk = reskin(m, (np.abs(fn[:, 2]) < thr) & sel(c), scale, mat)
        out += [rest] + ([sk] if sk is not None else [])
    return out


def obelisk(prims, scale):
    ys, hw, zs = side_profile(prims)
    prims = shear_z(prims, ys, hw - zs)
    return [x for x in (kit.c4(m) for m in prims) if x is not None]


def brazier(prims, scale, ytop=0.205, yblend=0.24):
    ys, hw, zs = side_profile([kit.clip(m, (0, 1, 0), -ytop) for m in prims])
    ys = np.r_[ys, yblend, 2.0]; dz = np.r_[hw - zs, 0.0, 0.0]
    prims = shear_z(prims, ys, dz)
    return [x for x in (kit.d4(m) for m in prims) if x is not None]


def pillar(prims):
    return [x for x in (kit.d4(m) for m in prims) if x is not None]


def dais(prims):
    lo = np.min([m.pos.min(0) for m in prims], 0); hi = np.max([m.pos.max(0) for m in prims], 0)
    k = (hi[0] - lo[0]) / (hi[2] - lo[2]); cz = (hi[2] + lo[2]) / 2
    prims = [kit.affine(m, np.diag([1, 1, k]), (0, 0, -cz * k)) for m in prims]
    return [x for x in (kit.d4(m) for m in prims) if x is not None]


def ring(prims):
    lo = np.min([m.pos.min(0) for m in prims], 0); hi = np.max([m.pos.max(0) for m in prims], 0)
    zm = (hi[2] + lo[2]) / 2
    return [x for x in (kit.front_back(m, zm) for m in prims) if x is not None and x.nt]


def frontback(prims, zm=None):
    if zm is None:
        lo = np.min([m.pos.min(0) for m in prims], 0); hi = np.max([m.pos.max(0) for m in prims], 0)
        zm = (hi[2] + lo[2]) / 2
    return [x for x in (kit.front_back(m, zm) for m in prims) if x is not None and x.nt]


def merge_by_mat(prims):
    by = {}
    for m in prims:
        if m is None or m.nt == 0: continue
        by.setdefault(m.mat, []).append(m)
    out = []
    for mat in sorted(by):
        ms = by[mat]
        if any(x.col is not None for x in ms):
            for x in ms:
                if x.col is None: x.col = np.ones((x.nv, 4))
        if mat != GEM and any(x.tan is None for x in ms):
            for x in ms:
                if x.tan is None and x.uv is not None: kit.compute_tangents(x)
        out.append(kit.concat(ms))
    return out


def side_frame(side, x_at, y0, z_left, b):
    """Frame on a slanted side plane x = side*x_at(y). Viewer outside; U runs to the viewer's right."""
    if side > 0:
        N = np.array([1.0, -b, 0.0]); U = np.array([0, 0, -1.0]); V = np.array([b, 1.0, 0]); O = np.array([x_at(y0), y0, z_left])
    else:
        N = np.array([-1.0, -b, 0.0]); U = np.array([0, 0, 1.0]); V = np.array([-b, 1.0, 0]); O = np.array([-x_at(y0), y0, -z_left])
    return O, U, V, N / np.linalg.norm(N)


def altar(orig, scale):
    prims = frontback(orig, 0.0)
    extra = []
    b = -0.323; x_at = lambda y: 0.979 + b * (y + 0.47)
    k = 0.88
    regions = [(-0.66, -0.22, -0.30, 0.20), (0.22, 0.66, -0.30, 0.20)]
    for side in (1, -1):
        O, U, V, N = side_frame(side, x_at, -0.27, 0.387, b)
        for i, reg in enumerate(regions):
            zr = kit.zref_fit(orig, reg, 0.3)
            pan = kit.cut_panel(orig, reg, 0.3, zr)
            Oi = O + U * (i * (reg[1] - reg[0]) * k)
            extra += kit.place(pan, (reg[0], reg[2]), zr, Oi, U, V, N, k=k)
    # cuneiform frieze under the lions, on the same slanted plane
    kf = 0.98
    for side in (1, -1):
        O, U, V, N = side_frame(side, x_at, -0.445, 0.392, b)
        for i, reg in enumerate([(-0.62, -0.22, -0.425, -0.315), (0.22, 0.62, -0.425, -0.315)]):
            zr = kit.zref_fit(orig, reg, 0.3, q=20)
            pan = kit.cut_panel(orig, reg, 0.3, zr)
            extra += kit.place(pan, (reg[0], reg[2]), zr, O + U * (i * 0.40 * kf), U, V, N, k=kf)
    # figure cornice on the top slab (vertical sides at x = +-0.894)
    for side in (1, -1):
        O, U, V, N = side_frame(side, lambda y: 0.894, 0.262, 0.58, 0.0)
        for i, reg in enumerate([(-0.88, -0.30, 0.262, 0.42), (0.30, 0.88, 0.262, 0.42)]):
            zr = kit.zref_fit(orig, reg, 0.5, q=20)
            pan = kit.cut_panel(orig, reg, 0.5, zr)
            extra += kit.place(pan, (reg[0], reg[2]), zr, O + U * (i * 0.58), U, V, N, k=1.0)
    return merge_by_mat(prims + extra)


def gate(orig, scale):
    prims = frontback(orig, 0.0)
    lam = lambda c: (np.abs(c[:, 0]) > 0.53) & (c[:, 1] > -0.50) & (c[:, 1] < 0.30)
    prims = side_skin(prims, scale, lam)
    extra = []
    # procession figure from the plinth front onto each plinth side (x = +-0.985, z +-0.084)
    reg = (0.62, 0.86, -0.72, -0.48); kp = 0.68
    zr = kit.zref_fit(orig, reg, 0.08, q=15)
    pan = kit.cut_panel(orig, reg, 0.08, zr)
    for side in (1, -1):
        O, U, V, N = side_frame(side, lambda y: 0.985, -0.70, 0.0816, 0.0)
        extra += kit.place(pan, (reg[0], reg[2]), zr, O, U, V, N, k=kp)
    return merge_by_mat(prims + extra)


def apply(meshes, nodes, J, only):
    def want(i): return only is None or any(str(i).zfill(2) == o or str(i) == o for o in only)
    sc = {n['mesh']: n['scale'][0] for n in nodes if 'mesh' in n}
    if want(1):
        import importlib, throne
        importlib.reload(throne)
        throne.apply(meshes, nodes)
    if want(0): meshes[0] = (meshes[0][0], pillar(meshes[0][1]))
    if want(13): meshes[13] = (meshes[13][0], dais(meshes[13][1]))
    for mi in (10, 11, 12):
        if want(mi): meshes[mi] = (meshes[mi][0], ring(meshes[mi][1]))
    if want(4):
        meshes[4] = (meshes[4][0], gate(meshes[4][1], sc[4]))
    if want(5): meshes[5] = (meshes[5][0], frontback(meshes[5][1], 0.0))
    if want(14): meshes[14] = (meshes[14][0], altar(meshes[14][1], sc[14]))
    if want(2):
        meshes[2] = (meshes[2][0], brazier(meshes[2][1], sc[2]))
    for mi in (6, 7, 8, 9):
        if want(mi):
            name, prims = meshes[mi]
            meshes[mi] = (name, obelisk(prims, sc[mi]))
