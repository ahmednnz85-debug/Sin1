# Retarget Mixamo FBX clips onto Sin's rig (Sin_Final_Enhanced.glb) and save an animation-only GLB.
# usage: blender -b -P retarget.py -- <Sin.glb> <clips.json> <out.glb>
#   clips.json: {"mxa_walk_f": {"src": "/path/x.fbx", "mode": "loop"|"once", "grip": "axe"|"open", "range": [f0, f1]?}, ...}
# Method: per-bone world-rotation delta from the source rest pose, applied on Sin's rest with a swing alignment of the bone
# directions (the T-pose vs Sin's A-pose); pelvis travel scaled by leg length; both feet IK'd onto the scaled mocap foot
# positions (no slide added by the proportion change); horizontal pelvis travel removed (in place: the game re-derives
# root motion from the planted feet); right-hand fingers = Sin's authored axe grip.
import bpy, sys, os, json, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'combat_retarget'))
from mathutils import Matrix, Vector, Quaternion
import rt_core as R

args = sys.argv[sys.argv.index('--') + 1:]
GLB, SPEC, OUT = args[0], args[1], args[2]
spec = json.load(open(SPEC))
FPS = 30.0

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)
sc = bpy.context.scene
arm = bpy.data.objects['Armature']
for t in arm.animation_data.nla_tracks:
    t.mute = True
TG = R.Target(arm)
arm.animation_data.action = bpy.data.actions['Axe_CombatIdle_Armature']
sc.frame_set(0)
GRIP_R = {b.name: arm.pose.bones[b.name].matrix_basis.copy() for b in arm.data.bones
          if b.name.endswith('_r') and b.name.split('_')[0] in ('index', 'middle', 'ring', 'pinky', 'thumb')}
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.matrix_basis.identity()
bpy.context.view_layer.update()


def mixamo_map():
    m = {'Hips': 'pelvis', 'Spine': 'spine_01', 'Spine1': 'spine_02', 'Spine2': 'spine_03', 'Neck': 'neck_01', 'Head': 'head'}
    for S, s in (('Left', 'l'), ('Right', 'r')):
        m.update({f'{S}Shoulder': f'clavicle_{s}', f'{S}Arm': f'upperarm_{s}', f'{S}ForeArm': f'lowerarm_{s}', f'{S}Hand': f'hand_{s}',
                  f'{S}UpLeg': f'thigh_{s}', f'{S}Leg': f'calf_{s}', f'{S}Foot': f'foot_{s}', f'{S}ToeBase': f'ball_{s}'})
        for F, f in (('Index', 'index'), ('Middle', 'middle'), ('Ring', 'ring'), ('Pinky', 'pinky'), ('Thumb', 'thumb')):
            for i in (1, 2, 3):
                m[f'{S}Hand{F}{i}'] = f'{f}_0{i}_{s}'
    return {v: 'mixamorig:' + k for k, v in m.items()}


TMAP = mixamo_map()


class Retargeter:
    def __init__(self, src, s):
        self.src, self.s = src, s
        dc = R.dir_child()
        self.A = {}
        for tb, sb in TMAP.items():
            A = Quaternion()
            c = dc.get(tb)
            if c and c in TMAP and TMAP[c] in src.rest:
                A = R.swing(TG.head[c] - TG.head[tb], src.rest[TMAP[c]].translation - src.rest[sb].translation)
            elif tb.endswith(('_03_l', '_03_r')):
                A = self.A.get(tb.replace('_03_', '_02_'), Quaternion())
            self.A[tb] = A
        self.Rs0 = {sb: R.rot3(src.rest[sb]) for sb in src.rest}

    def fk(self, f, off):
        S = self.src.sample(f)
        M = {}
        hips = TMAP['pelvis']
        for n in TG.order:
            if n in TMAP and TMAP[n] in S:
                q = R.rot3(S[TMAP[n]]) @ self.Rs0[TMAP[n]].inverted() @ self.A[n] @ R.rot3(TG.rest[n])
                pos = (TG.head['pelvis'] + self.s * (S[hips].translation - self.src.rest[hips].translation) + off) if n == 'pelvis' else TG.chain_mat(M, n).translation
                M[n] = Matrix.Translation(pos) @ q.to_matrix().to_4x4()
            else:
                M[n] = TG.chain_mat(M, n)
        return M, S

    def foot(self, S, side, off):
        sb = TMAP[f'foot_{side}']
        return TG.head[f'foot_{side}'] + self.s * (S[sb].translation - self.src.rest[sb].translation) + off


def legs_ik(M, targets):
    B = TG.to_basis(M)
    for side, T in targets.items():
        foot_rot = R.rot3(M[f'foot_{side}'])
        qp = R.rot3(M['pelvis']) @ R.rot3(TG.rest['pelvis']).inverted()
        R.apply_chain_ik(TG, M, f'thigh_{side}', f'calf_{side}', f'foot_{side}', T, foot_rot, qp @ Vector((0, -1, 0)))
    fixed = {'thigh_l', 'calf_l', 'foot_l', 'thigh_r', 'calf_r', 'foot_r'}
    for n in TG.order:
        if n not in fixed:
            M[n] = TG.chain_mat(M, n) @ B[n]


def leglen(h):
    return (h['thigh_l'] - h['calf_l']).length + (h['calf_l'] - h['foot_l']).length


def key_action(arm, name, frames_basis):
    act = bpy.data.actions.new(name); act.use_fake_user = True
    arm.animation_data.action = act
    prevq = {}
    for fi, B in enumerate(frames_basis):
        for n, mb in B.items():
            pb = arm.pose.bones[n]; pb.rotation_mode = 'QUATERNION'
            loc, rq, _ = mb.decompose()
            if n in prevq and prevq[n].dot(rq) < 0: rq = -rq
            prevq[n] = rq
            pb.location = loc; pb.rotation_quaternion = rq; pb.scale = (1, 1, 1)
            pb.keyframe_insert('rotation_quaternion', frame=fi)
            if n in ('pelvis', 'root'): pb.keyframe_insert('location', frame=fi)
    fcs = act.fcurves if hasattr(act, 'fcurves') else [fc for l in act.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
    for fc in fcs:
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'
    return act


report = {}
built = []
for name, c in spec.items():
    src = R.Source(c['src'])
    srest = {k: v.translation for k, v in src.rest.items()}
    s = leglen(TG.head) / ((srest[TMAP['thigh_l']] - srest[TMAP['calf_l']]).length + (srest[TMAP['calf_l']] - srest[TMAP['foot_l']]).length)
    rt = Retargeter(src, s)
    f0, f1 = c.get('range', [src.f0, src.f1])
    hips = TMAP['pelvis']
    P0 = src.sample(f0)[hips].translation.copy()
    P1 = src.sample(f1)[hips].translation.copy()
    loop = c.get('mode') == 'loop'
    frames, travel, rm = [], [], []
    n = int(round(f1 - f0))
    for i in range(n + 1):
        f = f0 + i
        S = src.sample(f)
        # horizontal travel removed: linear for loops (keeps the bob/sway), full for one-shots
        if loop:
            tr = (P1 - P0) * (i / n)
        else:
            tr = S[hips].translation - P0
        trv = Vector((tr.x, tr.y, 0)) * s
        travel.append([round(trv.x, 4), round(trv.y, 4)])
        M, S = rt.fk(f, -trv)
        legs_ik(M, {sd: rt.foot(S, sd, -trv) for sd in 'lr'})
        B = TG.to_basis(M)
        if not loop:   # paired _RM clip: the same pelvis with its horizontal travel kept (the game's pelvisMotion pair)
            rm.append({'pelvis': TG.chain_mat(M, 'pelvis').inverted() @ (Matrix.Translation(trv) @ M['pelvis'])})
        if c.get('grip', 'axe') == 'axe':
            for k, b in GRIP_R.items():
                B[k] = b
        frames.append(B)
    if loop and c.get('seam') != 'offline-periodic':  # legacy seam for other callers
        for j in range(1, 5):
            w = j / 5.0
            a, b = frames[n - 5 + j], frames[0]
            out = {}
            for k in a:
                la, ra, _ = a[k].decompose(); lb, rb, _ = b[k].decompose()
                if ra.dot(rb) < 0: rb = -rb
                out[k] = Matrix.Translation(la.lerp(lb, w)) @ ra.slerp(rb, w).to_matrix().to_4x4()
            frames[n - 5 + j] = out
    act = key_action(arm, name, frames)
    built.append(act)
    if rm and Vector(travel[-1]).length > 0.02 or (rm and max(Vector(t).length for t in travel) > 0.05):
        built.append(key_action(arm, name + '_RM', rm))
    report[name] = dict(frames=n + 1, dur=round(n / FPS, 3), scale=round(s, 4), travel=travel[-1], speed=round((Vector(travel[-1]).length / (n / FPS)) if n else 0, 3))
    print('BUILT', name, report[name])
    src.remove()

# export: only the new actions, armature only
for a in list(bpy.data.actions):
    if a not in built:
        bpy.data.actions.remove(a)
for o in list(bpy.data.objects):
    if o.type != 'ARMATURE':
        bpy.data.objects.remove(o, do_unlink=True)
arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks):
    arm.animation_data.nla_tracks.remove(t)
for a in built:
    tr = arm.animation_data.nla_tracks.new(); tr.name = a.name
    tr.strips.new(a.name, 0, a)
sc.render.fps = 30
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animation_mode='NLA_TRACKS', export_anim_single_armature=True,
                          export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True, export_def_bones=False,
                          export_skins=False, export_morph=False, export_materials='NONE', export_yup=True)
json.dump(report, open(OUT.replace('.glb', '.report.json'), 'w'), indent=1)
print('DONE', len(built))
