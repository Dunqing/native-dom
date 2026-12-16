import json, sys, statistics as st, collections
rows=[json.loads(l) for l in open(sys.argv[1])]
key=sys.argv[2]
rows=[r for r in rows if key in r['file']]
seen=set(); g=collections.defaultdict(list)
for r in rows:
    side='base' if r['name']=='native-dom' else 'head+aa'
    k=r['pid']
    if k in seen: g[side].append(r)
    else: seen.add(k)
for side,w in sorted(g.items()):
    f=lambda k: (st.median(x[k] for x in w), st.mean(x[k] for x in w))
    e=f('envMs'); rs=f('resolveMs'); im=f('importMs')
    print(f"{key} {side:8} warm={len(w):5} envMs med {e[0]:.2f} mean {e[1]:.2f} | resolve med {rs[0]:.2f} mean {rs[1]:.2f} p90 {sorted(x['resolveMs'] for x in w)[int(len(w)*.9)]:.2f} | import med {im[0]:.2f} mean {im[1]:.2f}")
