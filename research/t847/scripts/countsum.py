import json,glob,sys,collections
calls=collections.Counter(); nat=collections.defaultdict(collections.Counter)
for f in glob.glob(sys.argv[1]+'/*.json'):
  d=json.load(open(f)); calls.update(d['calls'])
  for k,m in d['natives'].items(): nat[k].update(m)
ents=sys.argv[2:] or [k for k,_ in calls.most_common(30)]
tot=sum(sum(m.values()) for m in nat.values()); print('total native calls',tot)
for e in ents:
  m=nat.get(e,collections.Counter()); s=sum(m.values()); c=calls.get(e,0)
  print(f"{e}: calls {c}, native {s} ({s/max(c,1):.2f}/call):", ', '.join(f"{k.split('.')[-1]} {v/max(c,1):.2f}" for k,v in m.most_common(8)))
