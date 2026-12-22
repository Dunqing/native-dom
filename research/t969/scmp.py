#!/usr/bin/env python3
# scmp.py chrome side... : every-step diff vs chrome (tol .1); 'none' == zeros
import sys
def load(p):
    d={}
    for l in open(p):
        f=l.split()
        if f[1].startswith('#'): d[(f[0],'#')]=l.strip()[:200]; continue
        d[(f[0],f[1])]=(0,0,0,0) if f[2]=='none' else tuple(map(float,f[2:6]))
    return d
c=load(sys.argv[1])
for s in sys.argv[2:]:
    h=load(s); bad=[(k,c[k],h.get(k)) for k in c if h.get(k) is None or any(abs(a-b)>.1 for a,b in zip(c[k],h[k]))]
    print(s, 'diffs', len(bad), [k for k in h if k[1]=='#'])
    for b in bad[:12]: print('  ',b)
