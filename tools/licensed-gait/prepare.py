from bvh_math import read,sample
from scipy.spatial.transform import Rotation as R
import numpy as np,json,csv
from pathlib import Path
import argparse
args=argparse.ArgumentParser(description='Prepare only the five licensed Sîn gait cycles.')
args.add_argument('source_dir',type=Path)
args=args.parse_args()
choices=json.loads(Path(__file__).with_name('selection.json').read_text())
m={'Hips':'Hips','Chest':'Spine','Chest2':'Spine1','Chest3':'Spine2','Neck':'Neck','Head':'Head'}
for side in ['Left','Right']:
 for a,b in [('Collar','Shoulder'),('Shoulder','Arm'),('Elbow','ForeArm'),('Wrist','Hand'),('Hip','UpLeg'),('Knee','Leg'),('Ankle','Foot'),('Toe','ToeBase')]:m[side+a]=side+b
def export(meta):
 path=args.source_dir/meta['file']; hold=meta['kind']=='SPRINT' or meta['kind'].startswith('HOLD_'); D,F=read(path); a,b=meta['frames']
 fps=120 if hold else 60
 assert 0 <= a < b < len(F),(path,a,b,len(F))
 actual=F[np.linspace(a,b,round((b-a)*30/fps)+1).round().astype(int)]
 P,Q=sample(D,actual)
 P0,Q0=sample(D,np.zeros((1,F.shape[1])))
 srcmap={k:k for k in m.values()} if hold else m
 # BVH styles are +Z forward in Y-up; HOLD is +Y forward in Z-up. Blender sin model is -Y forward, +Z up.
 basis=R.from_euler('Z',np.pi) if hold else R.from_euler('X',np.pi/2)
 shift=basis.apply(P['Hips'][-1]-P['Hips'][0]); req={'FW':0,'BW':np.pi,'SW_L':np.pi/2,'SW_R':-np.pi/2,'SPRINT':0,'HOLD_L':np.pi/2,'HOLD_R':-np.pi/2}[meta['kind']]
 yaw=req-np.arctan2(shift[0],-shift[1]); heading=R.from_euler('Z',yaw)
 rot=heading*basis
 srcToe=['LeftToeBase','RightToeBase'] if hold else ['LeftToe','RightToe']
 rawFloor=np.percentile(np.min([rot.apply(P[k])[:,2] for k in srcToe],axis=0),7)
 neutralFloor=np.min([basis.apply(P0[k])[:,2] for k in srcToe])
 # The upper retarget needs the captured heading/lean, while feet need body-relative travel and comparable floor.
 moveStart=rot.apply(P['Hips'][0]); moveStart[2]=0
 def matrices(pos,quat,cv,shift):
  out={}
  for k,v in srcmap.items():
   if k not in pos:continue
   pos2=cv.apply(pos[k])-shift
   ro=(cv*quat[k]).as_quat()
   out['mixamorig:'+v]={'p':pos2.tolist(),'q':ro.tolist()}
  return out
 rest=matrices(P0,Q0,basis,np.array([0,0,neutralFloor]))
 motion=matrices(P,Q,rot,moveStart+np.array([0,0,rawFloor]))
 return dict(rest=rest,motion=motion,meta=meta,head_align_deg=np.degrees(yaw))
S={}
for out,C in choices.items():
 j=export(C)
 if out=='SinGait_Run_F':
  for key,track in j['motion'].items():
   bone=key.split(':')[-1]
   weights={'Spine':3,'Spine1':6,'Spine2':8,'Neck':4,'Head':2}
   if any(bone.endswith(s) for s in ('Shoulder','Arm','ForeArm','Hand')): angle=8
   else: angle=weights.get(bone,0)
   if angle: track['q']=(R.from_euler('X',angle,degrees=True)*R.from_quat(track['q'])).as_quat().tolist()
  j['meta']['thoraxLeanDegrees']=8
 fp=Path(out+'.source.json');fp.write_text(json.dumps(j))
 S[out]={'src':str(fp.resolve()),'mode':'loop','grip':'open','seam':'offline-periodic'}
 print(out,C)
Path('bake-spec.json').write_text(json.dumps(S,indent=2))
