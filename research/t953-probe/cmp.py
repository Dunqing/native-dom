import sys
def load(p):
    d={}
    for l in open(p):
        f=l.split()
        if f[1] in('#ms',): continue
        if f[1]=='#panic': d[(int(f[0]),'#panic')]=l[:200]; continue
        d[(int(f[0]),f[1])]=None if f[2]=='none' else tuple(float(x) for x in f[2:])
    return d
c,b,h=(load(p) for p in sys.argv[1:4])
tol=float(sys.argv[4]) if len(sys.argv)>4 else 0.1
def bad(x,y): return x is None or y is None or any(abs(p-q)>tol for p,q in zip(x,y))
cases=set()
for k in sorted(c):
    if bad(c[k],h.get(k)):
        cases.add(k[0]); print(k,'chrome',c[k],'head',h.get(k),'base',b.get(k))
for k in h:
    if k[1]=='#panic': print('PANIC head',h[k])
print('head mismatches:',sorted(cases))
