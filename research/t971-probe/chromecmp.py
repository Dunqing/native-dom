import sys,glob,re,collections
# usage: chromecmp.py <mode> <prefix>...: per case, distance of head's and main's final geometry
# from Chromium 159 (sum over ids of |dx|+|dy|+|dw|+|dh| for coordinates off by more than 1px,
# missing boxes 100), and the cases where head is further than main.
def load_side(pre, side, mode):
    d={}
    for p in sorted(glob.glob(f'out/{pre}.[0-9][0-9].{side}.{mode}')):
        base=int(re.search(r'\.(\d\d)\.',p).group(1))*50
        for l in open(p):
            f=l.rstrip('\n').split('\t')
            if len(f)<3: continue
            d[base+int(f[0])]=geo(f[2])
    return d
def geo(s):
    return {k:(tuple(float(x) for x in v.split(', ')) if v else (0.,0.,0.,0.)) for k,_,v in re.findall(r'(\w+)=(None|Some\(\(([^)]*)\)\))',s)}
def load_chrome(pre):
    d={}
    for l in open(f'chrome/{pre}.chrome'):
        f=l.rstrip('\n').split('\t')
        if len(f)<3: continue
        d[int(f[0])]=geo(f[2])
    return d
def dist(a,c):
    t=0.
    for k,v in c.items():
        w=a.get(k)
        if w is None: t+=100; continue
        t+=sum(abs(x-y) for x,y in zip(v,w) if abs(x-y)>1)
    return t
mode=sys.argv[1]; tot=collections.Counter(); worse=[]
for pre in sys.argv[2:]:
    c=load_chrome(pre); h=load_side(pre,'head',mode); m=load_side(pre,'main',mode)
    for n in c:
        if n not in h or n not in m: tot['missing']+=1; continue
        dh,dm=dist(h[n],c[n]),dist(m[n],c[n])
        tot['cases']+=1; tot['head_exact']+=dh==0; tot['main_exact']+=dm==0
        if dh>dm+1: tot['head_worse']+=1; worse.append((pre,n,round(dh,1),round(dm,1)))
        elif dm>dh+1: tot['head_better']+=1
        else: tot['same']+=1
print(dict(tot))
for w in worse: print('worse',*w)
