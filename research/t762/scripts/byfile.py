import json,collections,sys,re
rows=json.load(open(sys.argv[1]))
cls=sys.argv[2]; pre=sys.argv[3]
rs=[r for r in rows if r['cls']==cls and r['file'].startswith(pre)]
byf=collections.defaultdict(list)
for r in rs: byf[r['file']].append(r)
for f,l in sorted(byf.items(),key=lambda kv:-len(kv[1])):
    ch=collections.Counter(str(r['chrome']) for r in l)
    msgs=collections.Counter(r['msg'][:int(sys.argv[4]) if len(sys.argv)>4 else 140] for r in l)
    print(f'{len(l):4} {f}  chrome={dict(ch)}')
    for m,n in msgs.most_common(3): print(f'       {n}x {m!r}  e.g. [{next(r["name"] for r in l if r["msg"][:140]==m[:140])[:80]}]')
