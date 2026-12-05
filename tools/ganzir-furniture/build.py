"""Rebuild the Ganzir furniture relics.
usage: python3 build.py <plain.glb> <out.glb> [mesh indices, e.g. 1,4]
<plain.glb> is the source upload without Meshopt/quantization (decompress.cjs)."""
import sys, os, copy
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, glbio, kit, relics


def load(src):
    J, B = glbio.read(src)
    meshes = {}
    for p in glbio.prims(J, B):
        meshes.setdefault(p['mesh'], (p['name'], []))[1].append(kit.from_prim(p))
    return J, B, meshes


def run(src, out, only=None):
    J, B, meshes = load(src)
    nodes = copy.deepcopy(J['nodes'])
    relics.apply(meshes, nodes, J, only)
    # tiling materials repeat every 1/16 uv (KHR_texture_transform scale 16): move each primitive's
    # uvs by whole repeats into [0,1] so they quantize like the source file (uint16)
    tiled = {i for i, mt in enumerate(J['materials'])
             if (mt.get('pbrMetallicRoughness', {}).get('baseColorTexture', {}).get('extensions', {})
                 .get('KHR_texture_transform', {}).get('scale') == [16, 16])}
    bad = 0
    for k in meshes:
        for m in meshes[k][1]:
            if m is None or m.uv is None or not m.nt: continue
            if m.mat in tiled:
                m.uv = m.uv - np.floor(m.uv.min(0) * 16) / 16
            lo, hi = m.uv.min(0), m.uv.max(0)
            if (lo < -1e-6).any() or (hi > 1 + 1e-6).any():
                bad += 1; print('uv out of [0,1]:', meshes[k][0], m.mat, lo.round(3), hi.round(3))
    kit.write_glb(out, J, B, [(meshes[k][0], [m for m in meshes[k][1] if m is not None and m.nt])
                              for k in sorted(meshes)], nodes)
    return out, bad


if __name__ == '__main__':
    only = sys.argv[3].split(',') if len(sys.argv) > 3 and sys.argv[3] else None
    print(*run(sys.argv[1], sys.argv[2], only))
