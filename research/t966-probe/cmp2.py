import sys
# cmp2.py prefix: regressions between v14 and main, by element
#  A incremental regression: v14 incremental == v14 fresh, main incremental != main fresh
#  B full-layout change: v14 fresh != main fresh; classified against Chromium (tolerance 0.1px)
def load(f):
    d={}
    for l in open(f):
        p=l.split()
        if len(p)<2 or p[1].startswith('#'): continue
        d[(int(p[0]),p[1])]=p[2:]
    return d
def eq(a,b,t=0.1):
    if a is None or b is None or len(a)!=len(b): return a==b
    if a==['none'] or b==['none']: return a==b
    return all(abs(float(x)-float(y))<=t for x,y in zip(a,b))
pre=sys.argv[1]
V=load(pre+'.v14.nv'); VF=load(pre+'.v14.fr'); M=load(pre+'.main.nv'); MF=load(pre+'.main.fr'); C=load(pre+'.chrome')
cases=sorted({k[0] for k in V}|{k[0] for k in M})
na=nb=0
for c in cases:
    keys=sorted({k for k in V if k[0]==c}|{k for k in M if k[0]==c})
    A=[k[1] for k in keys if V.get(k)==VF.get(k) and M.get(k)!=MF.get(k)]
    B=[k[1] for k in keys if VF.get(k)!=MF.get(k)]
    if A: na+=1; print(c,'INCREMENTAL-REG',A)
    if B:
        nb+=1
        worse=[i for i in B if eq(VF.get((c,i)),C.get((c,i))) and not eq(MF.get((c,i)),C.get((c,i)))]
        better=[i for i in B if not eq(VF.get((c,i)),C.get((c,i))) and eq(MF.get((c,i)),C.get((c,i)))]
        print(c,'FULL-CHANGE',B,'worse-vs-chrome',worse,'better',better)
print('cases',len(cases),'incremental-reg',na,'full-change',nb)
# distance to Chromium over changed elements, per changed case
def dist(D,c,ids):
    s=0
    for i in ids:
        a=D.get((c,i)); b=C.get((c,i))
        if not a or not b or a==['none'] or b==['none']: s+=1000; continue
        s+=sum(abs(float(x)-float(y)) for x,y in zip(a,b))
    return s
closer={'main':0,'v14':0,'tie':0}
for c in cases:
    keys=sorted({k for k in V if k[0]==c}|{k for k in M if k[0]==c})
    B=[k[1] for k in keys if VF.get(k)!=MF.get(k)]
    if not B: continue
    dv,dm=dist(VF,c,B),dist(MF,c,B)
    w='main' if dm<dv-0.1 else 'v14' if dv<dm-0.1 else 'tie'
    closer[w]+=1
    if w!='main': print(c,'closer:',w,'v14 %.2f main %.2f'%(dv,dm),B)
print('full-change cases closer to Chromium:',closer)
