"""Polish Sîn's CC-BY gait poses using model-space joint constraints and a periodic seam.

Usage: python polish.py unsealed-sparse.glb Sin_Locomotion_Anims.glb
Requires NumPy and SciPy. Input is the unsealed exporter, not the old endpoint-faded build.
"""
import json, math, struct, sys
from pathlib import Path
import numpy as np
from scipy.interpolate import CubicSpline
from scipy.spatial.transform import Rotation as R
from pose_math import G, angle, unit

# Left/right shoulder clearance is deliberately asymmetric on Sîn's body armor.
# Values: mean shoulder abduction L/R; choose relaxed walk, braced strafe/back, or running elbow drive.
POSE = {
    'SinGait_Walk_F': ((15, 13), (22, 20), .71, .34, 12, 40),
    'SinGait_Walk_B': ((14, 12), (29, 28), .74, .38, 14, 52),
    'SinGait_Walk_L': ((18, 18), (32, 29), .75, .61, 17, 48),
    'SinGait_Walk_R': ((18, 18), (31, 29), .75, .61, 17, 48),
    'SinGait_Run_F':  ((22, 17), (72, 68), .89, .72, 43, 99),
}

def turn(a, b):
    a, b = unit(a), unit(b)
    cross = np.cross(a, b); n = np.linalg.norm(cross); dot = np.clip(a @ b, -1., 1.)
    return R.identity() if n < 1e-9 else R.from_rotvec(cross * math.atan2(n, dot) / n)

def shape_arms(g, payload, name):
    abduct, bend, swing, response, elbow_min, elbow_max = POSE[name]
    q_names = ['upperarm_l','lowerarm_l','upperarm_r','lowerarm_r']
    edits = {}
    for n in q_names:
        times, qs = payload[(n,'rotation')]
        edits[n] = np.empty_like(qs)
        if not np.array_equal(times, payload[('upperarm_l','rotation')][0]):
            raise ValueError(f'{name}: upper limb curves are not on a shared bake clock')
    times=payload[('upperarm_l','rotation')][0]
    for f,t in enumerate(times):
        pose = g.fk(payload, t)
        p = lambda n: pose[n][0]
        q = lambda n: pose[n][1]
        up = unit(p('neck_01') - p('pelvis'))
        left = p('upperarm_l') - p('upperarm_r')
        left = unit(left - up * (left @ up))
        forward = unit(np.cross(left, up))
        for i,sd in enumerate(('l','r')):
            upper, lower, hand = [part+'_'+sd for part in ('upperarm','lowerarm','hand')]
            outward = left if sd == 'l' else -left
            axis = unit(p(lower)-p(upper)); fore = unit(p(hand)-p(lower))
            side = math.degrees(math.asin(np.clip(axis @ outward, -1., 1.)))
            lean = math.atan2(axis @ forward, -axis @ up)
            side_follow = .24 if name == 'SinGait_Walk_F' else .38
            side = math.radians(np.clip(abduct[i] + side_follow*(side-abduct[i]), 8, abduct[i]+7))
            sagittal = lean*swing
            new_axis = math.cos(side)*(-up*math.cos(sagittal)+forward*math.sin(sagittal))+outward*math.sin(side)
            delta = turn(axis, new_axis)
            parent = q(g.nodes[g.parents[g.n[upper]]]['name'])
            new_upper = delta*q(upper)
            moved_fore = delta.apply(fore)
            original_flex = float(angle(axis, fore))
            flex = math.radians(np.clip(bend[i] + response*(original_flex-bend[i]), elbow_min, elbow_max))
            plane = moved_fore - new_axis*(new_axis @ moved_fore)
            typical = forward - new_axis*(new_axis @ forward)
            default = .80 if original_flex < 10 else .24
            plane = unit((1-default)*unit(plane)+default*unit(typical))
            wanted_fore = new_axis*math.cos(flex)+plane*math.sin(flex)
            new_lower = turn(moved_fore, wanted_fore)*delta*q(lower)
            edits[upper][f]=(parent.inv()*new_upper).as_quat()
            edits[lower][f]=(new_upper.inv()*new_lower).as_quat()
    for n,curves in edits.items():
        payload[(n,'rotation')] = (times, curves)

def periodic_bridge(t, v, rotation):
    """Correct both ends with a local C1 Hermite bridge rather than pausing one end."""
    if rotation:
        v=R.from_quat(v).as_quat()
        for j in range(1,len(v)):
            if v[j] @ v[j-1] < 0: v[j]*=-1
        if v[0] @ v[-1] < 0:
            raise ValueError('unexpected full rotation; do not silently truncate a winding curve')
        seam = R.from_quat(v[0])*R.from_rotvec((R.from_quat(v[0]).inv()*R.from_quat(v[-1])).as_rotvec()*.5)
    else: seam=(v[0]+v[-1])*.5
    if len(t)<4: raise ValueError('undersampled gait')
    t=t-t[0]; duration=t[-1]; width=min(duration*.24, .15)
    if rotation: chart = (seam.inv()*R.from_quat(v)).as_rotvec()
    else: chart=v-seam
    # Endpoint tangents estimated using the actual first/last movement over two sample intervals.
    outgoing=(chart[2]-chart[0])/(t[2]-t[0])
    incoming=(chart[-1]-chart[-3])/(t[-1]-t[-3])
    shared=.5*(outgoing+incoming)
    corrected=chart.copy()
    for i,x in enumerate(t):
        if x < width:
            u=x/width; corrected[i]+=(-chart[0])*(1-3*u*u+2*u*u*u)+(shared-outgoing)*width*(u-2*u*u+u*u*u)
        if duration-x < width:
            u=(duration-x)/width; corrected[i]+=(-chart[-1])*(1-3*u*u+2*u*u*u)-(shared-incoming)*width*(u-2*u*u+u*u*u)
    if rotation:
        vals=(seam*R.from_rotvec(corrected)).as_quat()
        for k in range(1,len(vals)):
            if vals[k-1] @ vals[k] < 0: vals[k]*=-1
    else: vals=corrected+seam
    vals[-1]=vals[0]
    return t, vals

def write(src,dst):
    g=G(src); d=g.d; data=bytearray(); acc=[]; views=[]; a_out=[]
    def add(rows,kind):
        rows=np.ascontiguousarray(rows, dtype='<f4'); rows=rows.reshape((rows.shape[0],-1))
        offset=len(data); data.extend(rows.tobytes())
        views.append({'buffer':0,'byteOffset':offset,'byteLength':rows.nbytes})
        acc.append({'bufferView':len(views)-1,'componentType':5126,'count':len(rows),'type':kind,
                    'min':rows.min(axis=0).tolist(),'max':rows.max(axis=0).tolist()})
        return len(acc)-1
    for name,clip in g.names.items():
        payload=g.props(name)
        shape_arms(g,payload,name)
        chan=[]; samplers=[]; time_id=None; clock=None
        for (n,k),(t,v) in payload.items():
            if len(t)==2 and np.allclose(v[0], v[-1], atol=1e-6):
                out=add(v,'VEC4' if k=='rotation' else 'VEC3')
                tc=add(t,'SCALAR')
                chan.append({'sampler':len(samplers),'target':{'node':g.n[n],'path':k}})
                samplers.append({'input':tc,'output':out,'interpolation':'LINEAR'})
                continue
            t,v=periodic_bridge(t,v,k=='rotation')
            # A single common 120Hz baked clock keeps the derivatives nearly equal even
            # when the runtime's linear mixer samples exactly across the loop boundary.
            sample=np.linspace(0,t[-1],int(round(t[-1]*120))+1)
            if clock is None: clock=sample; time_id=add(sample,'SCALAR')
            if not np.array_equal(sample,clock): raise ValueError(f'{name}: inconsistent duration')
            values=CubicSpline(t,v,axis=0,bc_type='periodic')(sample)
            if k=='rotation': values=unit(values)
            values[-1]=values[0]
            out=add(values,'VEC4' if k=='rotation' else 'VEC3')
            chan.append({'sampler':len(samplers),'target':{'node':g.n[n],'path':k}})
            samplers.append({'input':time_id,'output':out,'interpolation':'LINEAR'})
        extras=clip['extras']
        extras['sinGait'].update({'changes':'Licensed mocap trim, in-place retarget, joint IK, anatomy-based arm envelopes and C1 periodic seam','cycles':1,'poseRevision':3})
        a_out.append(dict(name=name,channels=chan,samplers=samplers,extras=extras))
    d.update(accessors=acc,animations=a_out,bufferViews=views,buffers=[{'byteLength':len(data)}])
    hdr=json.dumps(d,separators=(',',':')).encode();hdr+=b' '*(-len(hdr)%4)
    dst.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(hdr)+len(data))+struct.pack('<I4s',len(hdr),b'JSON')+hdr+struct.pack('<I4s',len(data),b'BIN\x00')+data)
if __name__=='__main__':
    write(Path(sys.argv[1]),Path(sys.argv[2]))
