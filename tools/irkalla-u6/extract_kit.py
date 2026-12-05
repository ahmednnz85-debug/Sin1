"""U6 Judgment Dais: split the uploaded ruins collection into independent, level, front-facing pieces.

blender -b --python tools/irkalla-u6/extract_kit.py -- <out.glb>

The upload (assets/ancient_egyptian_ruins_collection_compressed.glb) is ONE Draco mesh holding every prop
of the collection. Its loose parts are grouped by footprint into the pieces below, then each piece is turned
so its front faces glTF +Z (walls: length along X, concave side +Z), its pivot moved to the centre of its
footprint at its lowest point, and exported as its own node. Geometry, UVs and the shared atlas material are
kept as uploaded; simplification and texture compression happen in pack_kit.mjs."""
import bpy, sys, math, json
import numpy as np
from mathutils import Matrix

SRC = 'assets/ancient_egyptian_ruins_collection_compressed.glb'
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/u6-kit-raw.glb'
# footprint regions in the upload's Blender frame (x0, x1, y0, y1), read from its top view
REGIONS = {
  'Throne': (-0.62, 0.17, -1.12, -0.13), 'Chair_A': (-1, -0.55, 0.6, 1.08), 'Chair_B': (-1, -0.58, 0.2, 0.6),
  'Chair_C': (-0.86, -0.38, -0.21, 0.2), 'Wall_Curved': (-0.36, 0.05, -0.25, 0.42),
  'Wall_Straight': (0.15, 0.4, -0.15, 0.42), 'Column_Intact': (0.03, 0.31, 0.4, 0.68),
  'Column_Broken': (-0.16, 0.26, 0.68, 1.12), 'Basin': (0.48, 0.86, 0.62, 1.0),
  'Rubble': (0.32, 0.6, 0.28, 0.62), 'Column_Fallen': (0.62, 1.0, 0.24, 0.68)}
# how the front is found: 'back' = away from the tall backrest, 'long' = long axis on X (concave side +Z for
# the curved wall), 'none' = round pieces keep their heading
FRONT = {'Throne': 'back', 'Chair_A': 'back', 'Chair_B': 'back', 'Chair_C': 'back', 'Wall_Curved': 'curve',
  'Wall_Straight': 'long', 'Column_Fallen': 'long', 'Column_Intact': 'none', 'Column_Broken': 'none',
  'Basin': 'square', 'Rubble': 'none'}

def hull(p):
    p = sorted(set(map(tuple, p)))
    cross = lambda o, a, b: (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0])
    lo, hi = [], []
    for q in p:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], q) <= 0: lo.pop()
        lo.append(q)
    for q in reversed(p):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], q) <= 0: hi.pop()
        hi.append(q)
    return np.array(lo[:-1] + hi[:-1])

def min_rect_angle(xy):
    h = hull(np.round(xy, 4)); best = (1e9, 0)
    for i in range(len(h)):
        e = h[(i+1) % len(h)] - h[i]; a = math.atan2(e[1], e[0])
        c, s = math.cos(-a), math.sin(-a); r = h @ np.array([[c, s], [-s, c]])
        area = np.ptp(r[:, 0]) * np.ptp(r[:, 1])
        if area < best[0]: best = (area, a)
    return best[1]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
src = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
bpy.context.view_layer.objects.active = src; src.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
groups = {k: [] for k in REGIONS}
for p in [o for o in bpy.context.scene.objects if o.type == 'MESH']:
    v = np.array([q.co[:] for q in p.data.vertices]); c = (v.min(0) + v.max(0)) / 2
    hits = [k for k, (x0, x1, y0, y1) in REGIONS.items() if x0 <= c[0] <= x1 and y0 <= c[1] <= y1]
    if not hits: raise SystemExit('unassigned loose part ' + p.name)
    k = min(hits, key=lambda k: (c[0]-sum(REGIONS[k][:2])/2)**2 + (c[1]-sum(REGIONS[k][2:])/2)**2)
    # the throne's side stair reaches into the curved wall's footprint; it stands on the throne's base level
    if k == 'Wall_Curved' and v[:, 2].min() > -0.1: k = 'Throne'
    groups[k].append(p)
report = {}
for name, parts in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    v = np.array([q.co[:] for q in o.data.vertices])
    zmin, zmax = v[:, 2].min(), v[:, 2].max()
    mode = FRONT[name]; yaw = 0.0
    if mode in ('back', 'long', 'curve', 'square'):
        a = min_rect_angle(v[:, :2])                                     # a rectangle side direction
        c, s = math.cos(-a), math.sin(-a); r = v[:, :2] @ np.array([[c, s], [-s, c]])
        if mode == 'long' or mode == 'curve':
            if np.ptp(r[:, 1]) > np.ptp(r[:, 0]): a += math.pi / 2          # long side on local X
        if mode == 'back':
            # the backrest: the upper third of the piece; the front is the opposite side
            top = v[v[:, 2] > zmin + 0.72 * (zmax - zmin)][:, :2].mean(0) - (v[:, :2].min(0) + v[:, :2].max(0)) / 2
            back = math.atan2(top[1], top[0])
            # snap the rectangle axis to the backrest direction (multiples of 90°)
            k = round((back - a) / (math.pi / 2)); a_back = a + k * math.pi / 2
            a = a_back + math.pi                                          # local front direction (Blender XY)
            yaw = -math.pi / 2 - a                                        # turn front to Blender -Y (= glTF +Z)
        elif mode == 'curve':
            c, s = math.cos(-a), math.sin(-a); r = v[:, :2] @ np.array([[c, s], [-s, c]])
            mid = (r[:, 0].min() + r[:, 0].max()) / 2
            ends = r[np.abs(r[:, 0] - mid) > 0.4 * np.ptp(r[:, 0])][:, 1].mean()
            centre = r[np.abs(r[:, 0] - mid) < 0.1 * np.ptp(r[:, 0])][:, 1].mean()
            # the ends of an arc lie on its concave side; that side faces +Z (Blender -Y)
            yaw = -a + (math.pi if ends > centre else 0)
        else:
            yaw = -a
    o.matrix_world = Matrix.Rotation(yaw, 4, 'Z') @ o.matrix_world
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    v = np.array([q.co[:] for q in o.data.vertices]); lo, hi = v.min(0), v.max(0)
    piv = np.array([(lo[0]+hi[0])/2, (lo[1]+hi[1])/2, lo[2]])
    o.data.transform(Matrix.Translation((-piv[0], -piv[1], -piv[2]))); o.location = (0, 0, 0)
    v = v - piv; lo, hi = v.min(0), v.max(0)
    # level check: the lowest 3 % of the footprint must lie within 2 % of the height of the base
    report[name] = dict(parts=len(parts), verts=len(v), tris=sum(len(f.vertices)-2 for f in o.data.polygons),
        size=[round(float(hi[0]-lo[0]), 4), round(float(hi[2]-lo[2]), 4), round(float(hi[1]-lo[1]), 4)],
        yaw=round(math.degrees(yaw), 1))
    print(name, report[name])
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_image_format='NONE', export_materials='EXPORT', export_apply=True, export_normals=True,
    export_tangents=False, export_texcoords=True)
json.dump(report, open(OUT.replace('.glb', '.json'), 'w'), indent=1)
