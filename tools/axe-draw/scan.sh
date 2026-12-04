[ -z "$CMD" ] && CMD="({info: ad.info(), pop: ad.pop(), rows: ad.scan(1/15)})"; export CMD; timeout 200 node run.cjs 2>&1 | python3 -c "
import sys,json
s=sys.stdin.read()
try: d=json.loads(s[s.index('{'):])
except Exception as e: print(s[:3000]); raise SystemExit
for k,v in d.items():
  if isinstance(v,list):
    for r in v: print(r)
  else: print(k,v)"
