"""CMU ASF/AMC adapter for Sîn's standard offline Blender retargeter.

Run under Blender with the same three arguments as tools/mixamo/retarget.py.
A spec with CMU sources uses {"src":"<...>/111_31.amc#1120:1416:111.asf"}.
Raw CMU source files are not redistributed in the project.
"""
import math
from pathlib import Path
import re
import runpy
import sys

from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools' / 'combat_retarget'))
import rt_core as core

FBXSource = core.Source


def rotated(channels, angles):
    q = Matrix.Identity(3)
    for ch, deg in zip(channels.lower(), angles):
        q = Matrix.Rotation(math.radians(deg), 3, ch.upper()) @ q
    return q


class CmuSource:
    map = {'root': 'Hips', 'lowerback': 'Spine', 'upperback': 'Spine1',
           'thorax': 'Spine2', 'lowerneck': 'Neck', 'head': 'Head'}
    for side, named in [('l', 'Left'), ('r', 'Right')]:
        for cmu, target in (
            ('clavicle', 'Shoulder'), ('humerus', 'Arm'), ('radius', 'ForeArm'),
            ('hand', 'Hand'), ('femur', 'UpLeg'), ('tibia', 'Leg'),
            ('foot', 'Foot'), ('toes', 'ToeBase')):
            map[side+cmu] = named+target
    to_zup = Matrix.Rotation(math.pi/2, 3, 'X')

    def __init__(self, source):
        motion, trim = source.split('#', 1)
        lo, hi, asf_file = trim.split(':', 2)
        self.first, self.last = int(lo)-1, int(hi)-1
        self.f0, self.f1 = 0, (self.last-self.first)//4
        asf = (Path(motion).parent / asf_file).read_text()
        defs, hierarchy = asf.split(':bonedata', 1)[1].split(':hierarchy', 1)
        self.bones, self.tree = {}, {}
        for block in re.findall(r'begin\s+(.+?)\s+end', defs, re.S):
            fields = dict((line.split()[0],line.split()[1:]) for line in block.splitlines() if line.strip())
            k = fields['name'][0]
            vec = Vector(list(map(float,fields['direction'])))*float(fields['length'][0])
            axis = fields['axis']; q = rotated(axis[3], list(map(float,axis[:3])))
            self.bones[k] = (vec, q, ''.join(x[1] for x in fields.get('dof', [])))
        for line in hierarchy.strip().splitlines()[1:-1]:
            name, *children = line.split()
            self.tree[name] = children
        self.frames=[]
        for line in Path(motion).read_text().splitlines():
            if line.isdigit():
                self.frames.append({})
            else:
                fields=line.split()
                if fields and fields[0] in self.bones.keys()|{'root'}:
                    self.frames[-1][fields[0]]=list(map(float,fields[1:]))
        # The analytic rest figure faces +Z in Acclaim coordinates. Place its
        # hips at the capture's neutral standing height relative to shoe soles.
        _, e, _ = self.raw({})
        standing_height = -min(e['ltoes'].y,e['rtoes'].y)
        self.rest_root = Vector((0,standing_height,0))
        self.rest = self.pack({}, Matrix.Identity(3), self.rest_root)
        a,_,ra=self.raw(self.frames[self.first]); b,_,rb=self.raw(self.frames[self.last])
        # Use the actual displacement (not the noisy per-frame heading) to
        # align a whole step to local forward without neutralizing the lean.
        direction=b['root']-a['root']
        heading=math.atan2(direction.x,direction.z)
        self.heading=Matrix.Rotation(-heading,3,'Y')
        self.horizontal_start=Vector((a['root'].x,0,a['root'].z))
        # KEEP the vertical difference for the pre-bake leg IK; the shipped
        # rotations-only clip leaves the vessel/runtime responsible for Y.
        self.height_offset=standing_height-a['root'].y
        print('CMU_SOURCE',self.first+1,self.last+1,self.f1+1,heading,list(direction))

    def raw(self, frame, root_offset=Vector((0,0,0))):
        root=frame.get('root',[0]*6)
        p={'root':Vector(root[:3])+root_offset}
        e=dict(p)
        rotations={'root':rotated('xyz',root[3:])}
        def visit(parent):
            for n in self.tree.get(parent,[]):
                off, basis, axes=self.bones[n]
                motion=rotated(axes,frame.get(n,[]))
                rotations[n]=rotations[parent] @ basis @ motion @ basis.transposed()
                p[n]=e[parent].copy()
                e[n]=p[n]+rotations[n]@off
                visit(n)
        visit('root')
        return p,e,rotations

    def pack(self, frame, heading, offset):
        p,_,rot=self.raw(frame,offset)
        basis=self.to_zup @ heading
        out={}
        for cmu,name in self.map.items():
            m=(basis @ rot[cmu]).to_4x4()
            m.translation=basis @ p[cmu]
            out['mixamorig:'+name]=m
        return out

    def sample(self, frame):
        f=min(self.last,self.first+4*round(frame))
        off=Vector((-self.horizontal_start.x,self.height_offset,-self.horizontal_start.z))
        return self.pack(self.frames[f],self.heading,off)

    def remove(self):
        return None


def source_load(src):
    return CmuSource(src) if '.amc#' in src else FBXSource(src)

core.Source=source_load
runpy.run_path(str(ROOT / 'tools' / 'mixamo' / 'retarget.py'),run_name='__main__')
