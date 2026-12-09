from pathlib import Path
import math,struct,json,hashlib,sys
f=Path(sys.argv[1] if len(sys.argv)>1 else 'Sin_Locomotion_Anims_v2.glb')
r=f.read_bytes()
assert r[:4]==b'glTF' and struct.unpack_from('<I',r,8)[0]==len(r)
n=struct.unpack_from('<I',r,12)[0];d=json.loads(r[20:20+n]);data=r[28+n:]
assert not d.get('meshes') and not d.get('images')
assert set(k['name'] for k in d['animations'])=={'SinGait_'+x for x in ['Walk_F','Walk_B','Walk_L','Walk_R','Run_F']}
def get(i):
 a=d['accessors'][i];v=d['bufferViews'][a['bufferView']]
 x=math.prod({'VEC4':(4,),'VEC3':(3,),'SCALAR':(1,)}[a['type']])
 return [struct.unpack_from('<'+'f'*x,data,v['byteOffset']+a.get('byteOffset',0)+k*x*4) for k in range(a['count'])]
for an in d['animations']:
 bound=[]
 for c in an['channels']:
  t=c['target']; k=d['nodes'][t['node']]['name']; s=an['samplers'][c['sampler']]
  assert not k.startswith(('index_', 'pinky_', 'middle_', 'ring_', 'thumb_')) and k not in ('weapon_r','root')
  time=get(s['input']); y=get(s['output'])
  assert time[0]==(0.,) and len(time)==len(y) and all(a<b for a,b in zip(time,time[1:]))
  assert all(math.isfinite(x) for v in y for x in v)
  if t['path']=='translation':
   assert k=='pelvis'; assert len(set(v[0] for v in y))==1 and len(set(v[1] for v in y))==1
   assert y[0]==y[-1]
  else:
   assert t['path']=='rotation'
   assert math.isclose(abs(sum(a*b for a,b in zip(y[0],y[-1]))),1.,rel_tol=1e-6)
   assert all(math.isclose(sum(x*x for x in v),1.,rel_tol=1e-5) for v in y)
  bound.append((k,time[-1][0],len(y)))
 meta=an['extras']['sinGait'];assert meta['license']=='https://creativecommons.org/licenses/by/4.0/'
 print(an['name'], len(bound),bound[0][1], meta['take'],meta['frames'])
print(len(r),hashlib.sha256(r).hexdigest())
