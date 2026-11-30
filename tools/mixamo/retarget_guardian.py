# Retarget Mixamo FBX clips onto the Guardian of the Covenant rig (assets/Guardian_of_the_Covenant.glb).
# usage: blender -b -P retarget_guardian.py -- <Guardian.glb> <clips.json> <out.glb>
#   clips.json: {"Mace_Combo_1H": {"src": "/path/x.fbx", "mode": "once"|"loop", "range": [f0, f1]?}, ...}
# Same method as retarget.py (Sîn): per-bone world-rotation delta from the Mixamo rest, applied on the Guardian rest
# with a swing alignment of the limb directions; pelvis travel scaled by leg length; feet IK'd onto the scaled mocap
# feet; horizontal pelvis travel removed (in place, travel reported per frame so the game carries it as `advance`).
# Both hands keep the Guardian's authored staff grip (fingers from Combat_Idle); cloth / chain / beard bones keep
# their Combat_Idle pose (the GLB's own clips drive them; a static drape is the honest fallback).
import bpy, sys, os, json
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
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
if arm.animation_data:
    for t in arm.animation_data.nla_tracks:
        t.mute = True
else:
    arm.animation_data_create()
TG = R.Target(arm)
idle = [a for a in bpy.data.actions if a.name.startswith('Combat_Idle')][0]
arm.animation_data.action = idle
sc.frame_set(0)
FINGERS = ('Index', 'Middle', 'Ring', 'Pinky', 'Thumb')
CLOTH = ('Tabard', 'Coat', 'Chain', 'Beard', 'Sleeve', 'Pauldron', 'Jaw')
KEEP = {b.name: arm.pose.bones[b.name].matrix_basis.copy() for b in arm.data.bones
        if b.name.split('_')[0] in FINGERS or b.name.split('_')[0] in CLOTH}
arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.matrix_basis.identity()
bpy.context.view_layer.update()


def mixamo_map():
    m = {'Hips': 'Pelvis', 'Spine': 'Spine_01', 'Spine1': 'Spine_02', 'Spine2': 'Chest', 'Neck': 'Neck', 'Head': 'Head'}
    for S, s in (('Left', 'L'), ('Right', 'R')):
        m.update({f'{S}Shoulder': f'Clavicle_{s}', f'{S}Arm': f'UpperArm_{s}', f'{S}ForeArm': f'Forearm_{s}', f'{S}Hand': f'Hand_{s}',
                  f'{S}UpLeg': f'Thigh_{s}', f'{S}Leg': f'Shin_{s}', f'{S}Foot': f'Foot_{s}', f'{S}ToeBase': f'Toe_{s}'})
    return {v: 'mixamorig:' + k for k, v in m.items()}


def dir_child():
    d = {}
    for s in 'LR':
        d.update({f'UpperArm_{s}': f'Forearm_{s}', f'Forearm_{s}': f'Hand_{s}', f'Hand_{s}': f'Middle_01_{s}',
                  f'Thigh_{s}': f'Shin_{s}', f'Shin_{s}': f'Foot_{s}', f'Foot_{s}': f'Toe_{s}'})
    return d


TMAP = mixamo_map()
DC = dir_child()


class Retargeter:
    def __init__(self, src, s):
        self.src, self.s = src, s
        self.A = {}
        for tb, sb in TMAP.items():
            A = Quaternion()
            c = DC.get(tb)
            if c and c in TMAP and TMAP[c] in src.rest:
                A = R.swing(TG.head[c] - TG.head[tb], src.rest[TMAP[c]].translation - src.rest[sb].translation)
            elif c == 'Middle_01_L' or c == 'Middle_01_R':
                sc_ = 'mixamorig:' + ('Left' if c.endswith('L') else 'Right') + 'HandMiddle1'
                if sc_ in src.rest:
                    A = R.swing(TG.head[c] - TG.head[tb], src.rest[sc_].translation - src.rest[sb].translation)
            self.A[tb] = A
        self.Rs0 = {sb: R.rot3(src.rest[sb]) for sb in src.rest}

    def fk(self, f, off):
        S = self.src.sample(f)
        M = {}
        hips = TMAP['Pelvis']
        for n in TG.order:
            if n in TMAP and TMAP[n] in S:
                q = R.rot3(S[TMAP[n]]) @ self.Rs0[TMAP[n]].inverted() @ self.A[n] @ R.rot3(TG.rest[n])
                pos = (TG.head['Pelvis'] + self.s * (S[hips].translation - self.src.rest[hips].translation) + off) if n == 'Pelvis' else TG.chain_mat(M, n).translation
                M[n] = Matrix.Translation(pos) @ q.to_matrix().to_4x4()
            else:
                M[n] = TG.chain_mat(M, n) @ KEEP.get(n, Matrix.Identity(4))
        return M, S

    def foot(self, S, side, off):
        sb = TMAP[f'Foot_{side}']
        return TG.head[f'Foot_{side}'] + self.s * (S[sb].translation - self.src.rest[sb].translation) + off


def legs_ik(M, targets):
    B = TG.to_basis(M)
    for side, T in targets.items():
        foot_rot = R.rot3(M[f'Foot_{side}'])
        qp = R.rot3(M['Pelvis']) @ R.rot3(TG.rest['Pelvis']).inverted()
        R.apply_chain_ik(TG, M, f'Thigh_{side}', f'Shin_{side}', f'Foot_{side}', T, foot_rot, qp @ Vector((0, -1, 0)))
    fixed = {'Thigh_L', 'Shin_L', 'Foot_L', 'Thigh_R', 'Shin_R', 'Foot_R'}
    for n in TG.order:
        if n not in fixed:
            M[n] = TG.chain_mat(M, n) @ B[n]


def leglen(h, th, sh, ft):
    return (h[th] - h[sh]).length + (h[sh] - h[ft]).length


def key_action(name, frames_basis):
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
            if n in ('Pelvis', 'Root'): pb.keyframe_insert('location', frame=fi)
    fcs = act.fcurves if hasattr(act, 'fcurves') else [fc for l in act.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
    for fc in fcs:
        for k in fc.keyframe_points: k.interpolation = 'LINEAR'
    return act


report, built = {}, []
for name, c in spec.items():
    src = R.Source(c['src'])
    srest = {k: v.translation for k, v in src.rest.items()}
    s = leglen(TG.head, 'Thigh_L', 'Shin_L', 'Foot_L') / leglen(srest, TMAP['Thigh_L'], TMAP['Shin_L'], TMAP['Foot_L'])
    rt = Retargeter(src, s)
    f0, f1 = c.get('range', [src.f0, src.f1])
    hips = TMAP['Pelvis']
    P0 = src.sample(f0)[hips].translation.copy(); P1 = src.sample(f1)[hips].translation.copy()
    loop = c.get('mode') == 'loop'
    frames, travel, low = [], [], []
    n = int(round(f1 - f0))
    for i in range(n + 1):
        f = f0 + i
        S = src.sample(f)
        tr = (P1 - P0) * (i / n) if loop else S[hips].translation - P0
        trv = Vector((tr.x, tr.y, 0)) * s
        travel.append([round(trv.x, 4), round(trv.y, 4)])
        M, S = rt.fk(f, -trv)
        legs_ik(M, {sd: rt.foot(S, sd, -trv) for sd in 'LR'})
        low.append(round(min(M['Toe_L'].translation.z, M['Toe_R'].translation.z, M['Foot_L'].translation.z, M['Foot_R'].translation.z), 3))
        B = TG.to_basis(M)
        for k, b in KEEP.items():
            B[k] = b
        B['Root'] = Matrix.Identity(4)
        frames.append(B)
    if loop:
        for j in range(1, 5):
            w = j / 5.0
            a, b = frames[n - 5 + j], frames[0]
            out = {}
            for k in a:
                la, ra, _ = a[k].decompose(); lb, rb, _ = b[k].decompose()
                if ra.dot(rb) < 0: rb = -rb
                out[k] = Matrix.Translation(la.lerp(lb, w)) @ ra.slerp(rb, w).to_matrix().to_4x4()
            frames[n - 5 + j] = out
    built.append(key_action(name, frames))
    report[name] = dict(frames=n + 1, dur=round(n / FPS, 3), scale=round(s, 4), travel=travel[-1],
                        travel_curve=travel[::3], low=low[::3])
    print('BUILT', name, {k: v for k, v in report[name].items() if k not in ('travel_curve', 'low')})
    src.remove()

for a in list(bpy.data.actions):
    if a not in built:
        bpy.data.actions.remove(a)
for o in list(bpy.data.objects):
    if o.type != 'ARMATURE' and o.parent is None and o.name != arm.name and not any(p == arm for p in [o.parent]):
        pass
for o in list(bpy.data.objects):
    if o.type == 'MESH':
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
