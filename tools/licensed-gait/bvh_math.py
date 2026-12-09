from pathlib import Path
import re,numpy as np
from scipy.spatial.transform import Rotation as R
from scipy.signal import find_peaks,savgol_filter
import json,sys
def read(path):
 head,body=Path(path).read_text().split('MOTION',1)
 defs={}
 stack=[]; pending=None
 for ln in head.splitlines()[1:]:
  p=ln.split()
  if not p:continue
  if p[0] in ('JOINT','ROOT'): pending=p[1]
  elif p[0]=='End': pending='end'
  elif p[0]=='{':
   root=stack[-1] if stack else None
   if pending!='end':defs[pending]={'parent':root}
   stack.append(pending)
  elif p[0]=='}':stack.pop()
  elif p[0]=='OFFSET' and stack[-1]!='end':defs[stack[-1]]['off']=np.asarray(p[1:],float)
  elif p[0]=='CHANNELS':
   defs[stack[-1]]['ch']=p[2:]
 frames=np.loadtxt(body.strip().splitlines()[2:])
 return defs,frames
def sample(defs,f):
 P={};Q={};i=0
 for n,D in defs.items():
  ch=D['ch'];v=f[:,i:i+len(ch)];i+=len(ch)
  rot=[j for j,c in enumerate(ch) if c.endswith('rotation')]; tr=[j for j,c in enumerate(ch) if c.endswith('position')]; q=R.from_euler(''.join(ch[j][0] for j in rot),v[:,rot],degrees=True); off=D['off']+v[:,tr] if tr else np.tile(D['off'],(len(f),1))
  if D['parent']:
   p=D['parent']; P[n]=P[p]+Q[p].apply(off); Q[n]=Q[p]*q
  else:
   P[n]=off;Q[n]=q
 return P,Q
def pick(file,force):
 defs,f=read(file); P,Q=sample(defs,f)
 pp=P['Hips']; pos=savgol_filter(pp,31,2,axis=0); rootv=np.gradient(pos,axis=0)*.60
 body=Q['Hips'].apply([0,0,1]); body[:,1]=0; body/=np.linalg.norm(body,axis=1)[:,None]; left=np.stack((body[:,2],np.zeros(len(body)),-body[:,0]),axis=1)
 v=rootv.copy();v[:,1]=0
 forw=np.sum(v*body,axis=1); lateral=np.sum(v*left,axis=1)
 roles={'FW':(forw, lateral),'FR':(forw,lateral),'BW':(-forw,lateral),'SW_L':(lateral,forw),'SW_R':(-lateral,forw)}
 speed,cross=roles[force]
 yrs=(left[:,:2]) # no op: single estimate below
 feet=P['LeftToe']; Y=savgol_filter(feet[:,1],9,2)
 peak=find_peaks(-Y,distance=13 if force=='FR' else 23,prominence=2)[0]
 yaw=np.unwrap(np.arctan2(body[:,0],body[:,2]))
 F=np.concatenate([Q[k].as_rotvec() for k in ['LeftHip','RightHip','LeftKnee','RightKnee','LeftAnkle','RightAnkle','Chest3','LeftShoulder','RightShoulder']],axis=1)
 out=[]
 for a in peak:
  for c in peak[np.logical_and(peak>a+(27 if force=='FR' else 47),peak<a+(60 if force=='FR' else 108))]:
   # Near-identical same-foot contact. Walk 0.8–1.75s, run 0.46–1.0s.
   j=np.arange(a,c+1); median=np.median(speed[j]); r=np.median(abs(cross[j]))/max(.01,median)
   if min(a,len(f)-c)<200 or median<(.65 if force!='FR' else 2) or r>.37 or np.std(speed[j])>.5*median or np.ptp(yaw[j])>.31 or np.percentile(speed[j],10)<.50*median: continue
   if np.mean(np.linalg.norm(np.diff(pos[j][:,[0,2]],axis=0),axis=1))==0:continue
   seam=np.linalg.norm(F[a]-F[c])/3
   # Prefer repeatable full-speed stride and heel-to-toe weight without obvious turn.
   target={ 'FW':1.4,'BW':.91,'SW_L':1.02,'SW_R':1.03,'FR':4.5 }[force]
   score=seam + .4*np.std(speed[j])/median + .28*r + .16*abs(median-target)
   out.append(dict(file=str(file),kind=force,frames=[int(a),int(c)],seconds=(c-a)/60,speed=round(median,3),cross=round(r,3),seam=round(seam,3),yaw=round(float(np.mean(yaw[j]))%(2*np.pi),3),yawrange=round(np.ptp(yaw[j]),3),score=round(score,3)))
 out.sort(key=lambda d:d['score'])
 print(file,force,'speed97',round(np.percentile(speed,97),2),'chosen',out[0] if out else None,flush=True)
 return out[:7]
if __name__=='__main__':
 result=[]
 for p in sorted(Path('.').glob('*.bvh')):
  k=p.stem.split('_')[-1]
  for sub in ['SW_L','SW_R'] if k=='SW' else [k]:
   result+=pick(p,sub)
 Path('candidates.json').write_text(json.dumps(result,indent=2))
