import json,math
S=json.load(open('/tmp/stance.json'));E=json.load(open('/tmp/edges.json'))
def err(a,b):
  if not a or not b: return 9
  d=lambda p,q: math.hypot(p[0]-q[0],p[2]-q[2])
  return max(d(a['l'],b['l']),d(a['r'],b['r']))
for a,kind,b in E['edges']:
  if a not in S or b not in S or not S[a]['exit'] or not S[b]['from']: print(f"  {a:9s} {kind:5s} {b:9s} n/a"); continue
  ex=S[a]['exit']; e0=err(ex,S[b]['from'])
  A=E['I'][b]; cand=[(err(ex,s),t) for t,s in S[b]['grid'] if s and t<=max(A['from'],0.5)]
  be=min(cand)
  print(f"  {a:9s} {kind:5s} {b:9s} now {e0:.2f} @from {A['from']}  best {be[0]:.2f} @t {be[1]}")
