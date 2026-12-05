"""Relic_02 throne: rebuilt at human scale with real depth.

Local units of the source mesh (x right, y up, z towards the viewer); the node scale turns
them into metres. The source throne is a stack of 'cards' (front relief + flat back + side
walls). This module:
  * scales it so the seat is a sitting height above the platform,
  * turns the two lamassu slabs into solid sculptures (front relief mirrored behind),
  * extends the seat block under the velvet drape so the seat is solid,
  * adds velvet pads on the armrests,
  * rebuilds the stepped base: a deep platform in front of the seat (the feet rest on it),
    deeper treads, back flush with the throne back,
  * lays the lower part of the drape on that platform,
  * puts the front drawings on the back and the sides (relief panels cut from the front).
"""
import numpy as np, kit
from relics import (ATLAS, CHIPPED, UNEVEN, BRONZE, BLUE, VELVET, GEM, MAGIC,
                    merge_by_mat, reskin, retile)

NODE_SCALE = 1.25          # local unit -> metres (was 2.88: a 5.5 m tall throne)
Y_BOTTOM = -0.964
Y_PLATFORM = -0.674        # top of the stepped base
Z_BACK = -0.375            # back face of the throne block
STEP_FRONT = [0.035, 0.083, 0.131, 0.179, 0.228, 0.276]
STEP_TOP = [-0.674, -0.723, -0.771, -0.819, -0.867, -0.915]
PLATFORM_FRONT = 0.70      # new front of the top step
TREAD = 0.085              # new tread depth of the lower steps
SEAT_SHIFT_FROM = -0.10    # seat block: z above this is pulled forward under the drape


def _components(prims):
    out = []
    for m in prims:
        for cm in kit.components(m):
            s = kit.subset(m, cm)
            lo, hi = s.bbox()
            out.append([s, lo, hi])
    return out


def _zmap(m, f):
    return kit.transform(m, lambda p: np.c_[p[:, 0], p[:, 1], f(p[:, 2], p)])


def _drape_back_line(drape):
    P = np.concatenate([m.pos for m in drape])
    ys = np.arange(Y_BOTTOM, -0.22, 0.01)
    zb = np.array([np.percentile(P[np.abs(P[:, 1] - y) < 0.008, 2], 2) if (np.abs(P[:, 1] - y) < 0.008).sum() > 3 else np.nan
                   for y in ys])
    ok = ~np.isnan(zb)
    return ys, np.interp(ys, ys[ok], zb[ok])


def _lay_drape(drape, ys, zb, r=0.03):
    """Bend the drape below the knee so it lies on the platform (back side on the floor)."""
    yk = Y_PLATFORM + r + 0.004
    zk = float(np.interp(yk, ys, zb))

    def f(p):
        out = p.copy()
        s = yk - p[:, 1]
        sel = s > 0
        if not sel.any(): return out
        q = p[sel]; ss = s[sel]
        d = q[:, 2] - np.interp(q[:, 1], ys, zb)
        th = np.minimum(ss / r, np.pi / 2)
        extra = np.maximum(ss - np.pi * r / 2, 0)
        cz = zk + r * (1 - np.cos(th)) + extra
        cy = yk - r * np.sin(th)
        nz, ny = np.cos(th), np.sin(th)
        out[sel, 1] = cy + ny * d
        out[sel, 2] = cz + nz * d
        return out
    return [kit.transform(m, f) for m in drape]


def _step_map(i, zb_old):
    zf, zf2 = STEP_FRONT[i], PLATFORM_FRONT + TREAD * i
    rigid = zf - 0.06

    def f(z, p):
        a = (z - zb_old) / (rigid - zb_old)
        lin = Z_BACK + a * (rigid + (zf2 - zf) - Z_BACK)
        return np.where(z >= rigid, z + (zf2 - zf), lin)
    return f


def _panel(src, region, zmin, O, U, V, N, k=1.0, zmax=None, q=10):
    zr = kit.zref_fit(src, region, zmin, q=q)
    pan = kit.cut_panel(src, region, zmin, zr, zmax=zmax)
    return kit.place(pan, (region[0], region[2]), zr, O, U, V, N, k=k)


def _cut_window(m, x0, x1, y0):
    """Remove the window {x0<x<x1, y>y0} from m exactly."""
    a = kit.clip(m, (0, 1, 0), -y0)                       # y <= y0
    b = kit.clip(m, (0, -1, 0), y0)                       # y >= y0
    b1 = kit.clip(b, (1, 0, 0), -x0)                      # x <= x0
    b2 = kit.clip(b, (-1, 0, 0), x1)                      # x >= x1
    return kit.concat([a, b1, b2], m.mat)


def _fill_center(m, h=0.30):
    """The step risers carried the image of the drape in the middle: refill |x|<h with the
    neighbouring stretch of the same riser (the cuneiform band continues)."""
    left = kit.clip(m, (1, 0, 0), h)        # x <= -h
    right = kit.clip(m, (-1, 0, 0), h)      # x >= h
    sr = kit.clip_box(m, (h, None, None), (2 * h, None, None))
    sl = kit.clip_box(m, (-2 * h, None, None), (-h, None, None))
    mv = lambda mm, dx: kit.transform(mm, lambda p: p + np.array([dx, 0, 0]))
    return kit.concat([left, right, mv(sr, -h), mv(sl, h)], m.mat)


def throne(prims, scale_old):
    S = NODE_SCALE
    src = [m.copy() for m in prims]
    C = _components(prims)
    keep, drape, lam, crest, caps = [], [], [], [], []
    steps = {i: [] for i in range(6)}
    seat_block = []
    for c in C:
        m, lo, hi = c
        cx = (lo[0] + hi[0]) / 2
        if lo[0] >= -0.30 and hi[0] <= 0.30 and lo[1] <= -0.85 and hi[2] >= 0.30:
            drape.append(m)
        elif hi[1] <= -0.665 and lo[0] <= -0.7 and hi[0] >= 0.7:
            i = int(np.argmin([abs(hi[1] - t) for t in STEP_TOP]))
            steps[i].append(m)
        elif lo[2] >= 0.06 and lo[1] >= -0.31 and hi[1] <= 0.35 and (lo[0] >= 0.25 or hi[0] <= -0.25):
            lam.append(m)
        elif lo[1] >= 0.56 and hi[1] <= 0.72 and abs(cx) >= 0.28:
            caps.append(m)
        elif lo[1] >= 0.39 and lo[0] >= -0.335 and hi[0] <= 0.335:
            crest.append(m)
        elif lo[0] >= -0.32 and hi[0] <= 0.32 and lo[1] >= -0.67 and hi[1] <= -0.27:
            seat_block.append(m)
        else:
            keep.append(c)

    out = []
    # --- drape: back line, the seat block pulled forward under it, lower part laid on the platform
    ys, zb = _drape_back_line(drape)
    hang = (ys > Y_PLATFORM) & (ys < -0.30)
    seat_front = float(zb[hang].min()) - 0.012
    base = [m for m in seat_block if m.bbox()[1][1] <= -0.31]       # the seat block under the cushion
    out += [kit.transform(m, lambda p: p - np.array([0, 0.012, 0]))   # the cushion, just under the drape
            for m in seat_block if m.bbox()[1][1] > -0.31]
    fr = max(m.bbox()[1][2] for m in base)
    a, r0, d = SEAT_SHIFT_FROM, fr - 0.03, seat_front - fr
    r1 = r0 + d

    def fseat(z, p):
        return np.where(z >= r0, z + d, np.where(z <= a, z, a + (z - a) * (r1 - a) / (r0 - a)))
    out += [retile(_zmap(m, fseat), S) for m in base]
    for m in _lay_drape(drape, ys, zb):
        out.append(m)

    # --- steps: deep platform, deeper treads, back flush with the throne back
    for i, ms in steps.items():
        if not ms: continue
        zb_old = min(m.pos[:, 2].min() for m in ms)
        f = _step_map(i, zb_old)
        for m in ms:
            if m.mat == ATLAS: m = _fill_center(m)
            out.append(retile(_zmap(m, f), S))

    # --- lamassu: solid sculptures (relief mirrored behind its own back plane), bronze walls
    zl = min(m.pos[:, 2].min() for m in lam)
    solid = [x for x in (kit.front_back(m, zl) for m in lam) if x is not None and x.nt]
    for m in solid:
        if m.mat == ATLAS:
            fn = m.face_normals()
            rest, sk = reskin(m, np.abs(fn[:, 2]) < 0.35, S, BRONZE)
            out += [rest] + ([sk] if sk is not None else [])
        else:
            out.append(m)

    # --- crest (winged disc, crenellations, star): front mirrored onto the back
    for m in crest:
        f = kit.front_back(m, -0.225)
        if f is not None and f.nt: out.append(f)
    for m in caps:
        f = kit.front_back(m, -0.213)
        if f is not None and f.nt: out.append(f)

    # --- the rest, with the back block opened where the crest's mirrored relief now sits
    for m, lo, hi in keep:
        if m.mat == BLUE and lo[2] <= Z_BACK + 0.002 and hi[2] <= Z_BACK + 0.012 and hi[1] >= 0.6:
            m = _cut_window(m, -0.322, 0.322, 0.405)
        out.append(m)

    # --- seat top and cushion: velvet instead of streaked front projection, cut on a straight line
    res = []
    for m in out:
        lo, hi = m.bbox()
        if m.mat == ATLAS and lo[0] >= -0.30 and hi[0] <= 0.30 and hi[1] <= -0.2:
            top = kit.clip(m, (0, -1, 0), -0.305)
            bot = kit.clip(m, (0, 1, 0), 0.305)
            if top.nt:
                rest, sk = reskin(top, np.ones(top.nt, bool), S, VELVET)
                res.append(sk)
            if bot.nt: res.append(bot)
        else:
            res.append(m)
    out = res

    # --- armrest pads
    for sx in (1, -1):
        x0, x1 = sorted((sx * 0.328, sx * 0.522))
        out.append(kit.box((x0, -0.157, -0.088), (x1, -0.118, 0.152), VELVET, S))

    # --- front drawings on the back (read the right way round from behind) and sides
    back = dict(U=(-1, 0, 0), V=(0, 1, 0), N=(0, 0, -1))
    P = []
    # velvet star panel with its frame
    reg = (-0.294, 0.294, -0.20, 0.395)
    P += _panel(src, reg, -0.12, (-reg[0], reg[2], Z_BACK), **back, zmax=-0.03)
    for sx in (1, -1):
        # inscription towers
        reg = (0.305, 0.545, 0.13, 0.565) if sx > 0 else (-0.545, -0.305, 0.13, 0.565)
        P += _panel(src, reg, -0.125, (-reg[0], reg[2], Z_BACK), **back, zmax=-0.07)
        # armrest palmettes on the lower back
        reg = (0.32, 0.53, -0.62, -0.21) if sx > 0 else (-0.53, -0.32, -0.62, -0.21)
        P += _panel(src, reg, 0.14, (-reg[0], reg[2], Z_BACK), **back, zmax=0.2)
        # outer palmettes on the backs of the outer blocks
        reg = (0.585, 0.835, -0.66, -0.33) if sx > 0 else (-0.835, -0.585, -0.66, -0.33)
        P += _panel(src, reg, 0.0, (-reg[0], reg[2], -0.228), **back, zmax=0.06)
        # sides: inscription column and palmette on the block side, palmette on the outer block
        N = (sx, 0, 0); U = (0, 0, -sx); V = (0, 1, 0)
        zl = -0.15 if sx > 0 else -0.34
        reg = (0.335, 0.525, 0.13, 0.56) if sx > 0 else (-0.525, -0.335, 0.13, 0.56)
        P += _panel(src, reg, -0.125, (sx * 0.578, reg[2], zl), U, V, N, zmax=-0.07)
        reg = (0.32, 0.53, -0.62, -0.21) if sx > 0 else (-0.53, -0.32, -0.62, -0.21)
        zl = -0.15 if sx > 0 else -0.15 - 0.21 * 0.86
        P += _panel(src, reg, 0.14, (sx * 0.578, -0.255, zl), U, V, N, k=0.86, zmax=0.2)
        reg = (0.585, 0.835, -0.66, -0.33) if sx > 0 else (-0.835, -0.585, -0.66, -0.33)
        zl = 0.04 if sx > 0 else -0.21
        P += _panel(src, reg, 0.0, (sx * 0.845, -0.66, zl), U, V, N, zmax=0.06)
    out += P
    return merge_by_mat(out)


def apply(meshes, nodes, mesh_index=1):
    name, prims = meshes[mesh_index]
    node = next(n for n in nodes if n.get('mesh') == mesh_index)
    meshes[mesh_index] = (name, throne(prims, node['scale'][0]))
    node['scale'] = [NODE_SCALE] * 3
    node['translation'] = [node['translation'][0], -Y_BOTTOM * NODE_SCALE, node['translation'][2]]
