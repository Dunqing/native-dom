import json,sys,collections
p=json.load(open(sys.argv[1]))
nodes={n['id']:n for n in p['nodes']}
dt=collections.Counter()
deltas=p['timeDeltas']; samples=p['samples']
for s,d in zip(samples,deltas[1:]+[0]):
    dt[s]+=d
selfc=collections.Counter()
for nid,t in dt.items():
    cf=nodes[nid]['callFrame']
    selfc[(cf['functionName'] or '(anon)', cf['url'].split('/')[-1], cf['lineNumber']+1)]+=t
tot=sum(selfc.values())
for k,v in selfc.most_common(int(sys.argv[2]) if len(sys.argv)>2 else 25):
    print(f"{v/tot*100:5.1f}% {v/1000:8.1f}ms {k[0]} {k[1]}:{k[2]}")
