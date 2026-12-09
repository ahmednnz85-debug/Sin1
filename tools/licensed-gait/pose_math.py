import numpy as np, struct, json
from scipy.spatial.transform import Rotation as R
from pathlib import Path
class G:
 def __init__(self,p):
  b=Path(p).read_bytes(); m=struct.unpack_from('<I',b,12)[0];self.d=json.loads(b[20:20+m]);self.data=bytearray(b[28+m:]);self.nodes=self.d['nodes'];self.n={a['name']:i for i,a in enumerate(self.nodes)};self.parents={c:i for i,a in enumerate(self.nodes) for c in a.get('children',[])}
  self.names={a['name']:a for a in self.d['animations']}
 def acc(self,i):
  a=self.d['accessors'][i];v=self.d['bufferViews'][a['bufferView']];n={'VEC4':4,'VEC3':3,'SCALAR':1}[a['type']]
  return np.ndarray((a['count'],n),dtype='<f4',buffer=self.data,offset=v.get('byteOffset',0)+a.get('byteOffset',0),strides=(v.get('byteStride',4*n),4))
 def props(self,name):
  a=self.names[name];s=a['samplers'];return {(self.nodes[c['target']['node']]['name'],c['target']['path']):(self.acc(s[c['sampler']]['input']).ravel().copy().astype(float),self.acc(s[c['sampler']]['output']).copy().astype(float)) for c in a['channels']}
 def fk(self,pr,t):
  from scipy.spatial.transform import Slerp
  mat={}
  def at(i):
   if i in mat:return mat[i]
   no=self.nodes[i];k=no['name']; trs=pr.get((k,'translation')); rot=pr.get((k,'rotation'))
   if trs:
    p=np.array([np.interp(t,trs[0],trs[1][:,j]) for j in range(3)])
   else:p=np.array(no.get('translation',[0,0,0]))
   if rot:q=Slerp(rot[0],R.from_quat(rot[1]))(np.clip(t,*rot[0][[0,-1]])) if len(rot[0])>1 else R.from_quat(rot[1][0])
   else:q=R.from_quat(no.get('rotation',[0,0,0,1]))
   if i in self.parents:
    pp,qq=at(self.parents[i]);p=pp+qq.apply(p);q=qq*q
   mat[i]=(p,q);return p,q
  return {n:at(i) for n,i in self.n.items()}
def unit(v):
 v=np.asarray(v);return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-10)
def angle(a,b):
 return np.degrees(np.arccos(np.clip(np.sum(unit(a)*unit(b),axis=-1),-1,1)))
def audit(g):
 for name in g.names:
  pr=g.props(name); t0=next(iter(pr.values()))[0];t=np.linspace(t0[0],t0[-1],61);out={x:[] for x in ('lateral_l','lateral_r','elbow_l','elbow_r','ball_l','ball_r')}
  for x in t:
   world=g.fk(pr,x); p=lambda n:world[n][0];side=unit(p('upperarm_l')-p('upperarm_r'));up=unit(p('neck_01')-p('pelvis'))
   for k,s in [('l',1),('r',-1)]:
    a=p('lowerarm_'+k)-p('upperarm_'+k);b=p('hand_'+k)-p('lowerarm_'+k)
    out['elbow_'+k].append(angle(a,b))
    out['lateral_'+k].append(np.degrees(np.arcsin(np.clip(unit(a)@side*s,-1,1))))
    out['ball_'+k].append(p('ball_'+k))
  print(name, 'duration',round(t[-1],4))
  for k,v in out.items():
   if k.startswith(('lat','elbow')): print(k,np.round(np.percentile(v,[5,50,95]),1),end='; ')
   else:
    v=np.array(v);inc=np.diff(v,axis=0); jump=np.linalg.norm(inc[0]-inc[-1]);normal=np.linalg.norm(np.diff(inc,axis=0),axis=-1)
    print(k,'lift',round(np.ptp(v[:,1]),3),'seam accel ratio',round(jump/max(.00001,np.percentile(normal,90)),2),'y first/max',np.round([v[0,1],v[:,1].max()],3),end='; ')
  print()
if __name__=='__main__':import sys;audit(G(sys.argv[1]))
