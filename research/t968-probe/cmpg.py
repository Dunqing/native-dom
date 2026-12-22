import sys,re
# usage: cmpg.py a b [c]: per case, ids whose rects differ (None == zeros)
def load(p):
    d={}
    for l in open(p):
        f=l.rstrip('\n').split('\t')
        if len(f)<3: continue
        g={}
        for m in re.finditer(r'(\w+)=(None|Some\(\(([^)]*)\)\));',f[2]):
            v=tuple(round(float(x),3) for x in m.group(3).split(',')) if m.group(3) else (0.0,0.0,0.0,0.0)
            g[m.group(1)]=v
        d[int(f[0])]=(f[1],g)
    return d
fs=[load(p) for p in sys.argv[1:]]
names=sys.argv[1:]
for n in sorted(fs[0]):
    print(f"case {n}: "+" | ".join(f"{names[i]}:{fs[i].get(n,('?',{}))[0][:60]}" for i in range(len(fs))))
    ids=set().union(*[f.get(n,('',{}))[1].keys() for f in fs])
    for i in sorted(ids):
        vals=[f.get(n,('',{}))[1].get(i) for f in fs]
        if any(abs(a-b)>0.02 for v in vals[1:] if v and vals[0] for a,b in zip(v,vals[0])) or len(set(vals))>1 and any(v is None for v in vals):
            print("   ",i," | ".join(str(v) for v in vals))
