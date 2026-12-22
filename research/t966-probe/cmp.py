import sys
# cmp.py prefix: per case, ids where incremental != fresh on v14 and main, and regressions
def load(f):
    d={}
    for l in open(f):
        p=l.split()
        if p[1].startswith('#'): continue
        d[(int(p[0]),p[1])]=' '.join(p[2:])
    return d
pre=sys.argv[1]
V=load(pre+'.v14.nv'); VF=load(pre+'.v14.fr'); M=load(pre+'.main.nv'); MF=load(pre+'.main.fr')
cases=sorted({k[0] for k in V})
for c in cases:
    keys=[k for k in V if k[0]==c]
    bv=[k[1] for k in keys if V[k]!=VF.get(k)]; bm=[k[1] for k in keys if M.get(k)!=MF.get(k)]
    reg=[k[1] for k in keys if V[k]==VF.get(k) and M.get(k)!=MF.get(k)]
    fix=[k[1] for k in keys if V[k]!=VF.get(k) and M.get(k)==MF.get(k)]
    fd=[k[1] for k in keys if VF.get(k)!=MF.get(k)]
    if bv or bm or fd: print(c,'v14bad',len(bv),'mainbad',len(bm),'REG',reg,'fixed',fix,'freshdiff',fd)
