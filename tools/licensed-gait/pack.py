"""Package selected retargeted glTF gait channels, preserving target-native bone coordinates."""
import struct,json,math,sys
from pathlib import Path
f=Path(sys.argv[1]); dst=Path(sys.argv[2]); eval_only='--compare' in sys.argv
raw=f.read_bytes(); n=struct.unpack_from('<I',raw,12)[0]; d=json.loads(raw[20:20+n]); o=raw[28+n:]
views=[]; acc=[]; data=bytearray(); time_map={}; meta_cache={}
def reuse(i):
 if i in time_map:return time_map[i]
 a=d['accessors'][i].copy(); v=d['bufferViews'][a['bufferView']].copy()
 t=v.get('byteOffset',0); v['byteOffset']=len(data); data.extend(o[t:t+v['byteLength']]); data.extend(bytes(-len(data)%4))
 a['bufferView']=len(views); views.append(v); time_map[i]=len(acc);acc.append(a);return time_map[i]
def posed(i,bone,kind):
 a=d['accessors'][i].copy(); v=d['bufferViews'][a['bufferView']].copy()
 size=4 if kind=='rotation' else 3
 t=v.get('byteOffset',0)+a.get('byteOffset',0)
 rows=[struct.unpack_from('<'+'f'*size,o,t+j*4*size) for j in range(a['count'])]
 if kind=='translation':
  # Source's target parent world transform maps pelvis local +Z to model vertical.
  x,y,_=d['nodes'][bone]['translation'];rows=[(x,y,r[2]) for r in rows]
 if len(rows)>=2 and '--unsealed' not in sys.argv:
  # Close the sampled final key exactly. The retargeter already ease-matches the preceding seam.
  end_factor=-1 if kind=='rotation' and sum(a*b for a,b in zip(rows[-2],rows[0]))<0 else 1
  rows[-1]=tuple(v*end_factor for v in rows[0])
 data0=struct.pack('<'+'f'*(size*len(rows)),*(y for r in rows for y in r))
 v.update(byteOffset=len(data),byteLength=len(data0))
 data.extend(data0);a.pop('byteOffset',None);a.update(bufferView=len(views),min=[min(r[k] for r in rows) for k in range(size)],max=[max(r[k] for r in rows) for k in range(size)])
 views.append(v);acc.append(a);return len(acc)-1
result=[]
for an in d['animations']:
 if not(eval_only or an['name'].startswith('SinGait_')):continue
 src_meta=json.load(open(an['name']+'.source.json'))['meta']; channels=[]; samplers=[]
 for c in an['channels']:
  t=c['target']; bone=d['nodes'][t['node']]['name'];kind=t['path']
  if kind not in ['rotation','translation'] or (kind=='translation' and bone!='pelvis') or bone in ('root','weapon_r') or any(bone.startswith(f+'_') for f in ['thumb','index','middle','ring','pinky']):
   continue
  s=an['samplers'][c['sampler']].copy(); s['input']=reuse(s['input']);s['output']=posed(s['output'],t['node'],kind)
  channels.append(dict(target=t,sampler=len(samplers)));samplers.append(s)
 hold=src_meta['kind']=='SPRINT' or src_meta['kind'].startswith('HOLD_')
 license={'dataset':'HOLD — Robotics and AI Institute' if hold else '100STYLE — Ian Mason, Sebastian Starke, Taku Komura','source':'https://github.com/rai-opensource/hold/tree/f80b04d384d4ec8922c88deada878c88597a3cf9' if hold else 'https://doi.org/10.5281/zenodo.8127870','license':'https://creativecommons.org/licenses/by/4.0/','changes':'Cycle trim, in-place retarget, joint IK, loop seam, optional local vertical pelvis','take':Path(src_meta['file']).name,'frames':src_meta['frames'],'captureSpeed':src_meta['speed'],'thoraxLeanDegrees':src_meta.get('thoraxLeanDegrees',0)}
 result.append(dict(name=an['name'],channels=channels,samplers=samplers,extras=dict(sinGait=license)))
 d['asset']['copyright']='Source mocap CC BY 4.0; see each animation extras. Sîn model not included.'
 d['asset']['generator']='Sîn locomotion exporter'
 d['asset']['extras']={'license':'CC BY 4.0 source capture attribution in animation extras'}
d.update(accessors=acc,animations=result,bufferViews=views,buffers=[{'byteLength':len(data)}])
header=json.dumps(d,separators=(',',':')).encode();header+=b' '*(-len(header)%4)
dst.write_bytes(struct.pack('<4sII',b'glTF',2,28+len(header)+len(data))+struct.pack('<I4s',len(header),b'JSON')+header+struct.pack('<I4s',len(data),b'BIN\x00')+data)
