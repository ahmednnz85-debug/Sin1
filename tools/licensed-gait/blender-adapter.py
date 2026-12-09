"""Load preprocessed BVH translations/rotations and reuse Sîn's Blender IK retarget."""
import json,runpy,sys
from pathlib import Path
from mathutils import Matrix, Quaternion, Vector
root=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(root/'tools/combat_retarget'))
import rt_core
class BvhSource:
 def __init__(self,file):
  src=json.loads(Path(file).read_text()); self.rest=self.pack(src['rest'],0); self.f0=0
  self.m=src['motion']; self.f1=len(next(iter(self.m.values()))['p'])-1
 def pack(self,frames,i):
  out={}
  for k,v in frames.items():
   x,y,z,w=v['q'][i]; p=v['p'][i]
   m=Quaternion((w,x,y,z)).to_matrix().to_4x4()
   m.translation=Vector(p)
   out[k]=m
  return out
 def sample(self,f):return self.pack(self.m,int(f))
 def remove(self):pass
rt_core.Source=BvhSource
runpy.run_path(str(root/'tools/mixamo/retarget.py'),run_name='__main__')
