import sys,re
def parse(p):
    d={}
    for l in open(p):
        parts=l.rstrip('\n').split('\t')
        if len(parts)<3: continue
        d[parts[0]]=(parts[1],dict((k,[float(x) for x in v.split(', ')]) for k,v in re.findall(r'(\w+)=Some\(\(([^)]*)\)\)',parts[2])))
    return d
c,new,old,main=[parse(p) for p in sys.argv[1:5]]
def dist(side,n):
    if n not in side: return 1e9
    t=0
    for k,v in c[n][1].items():
        hv=side[n][1].get(k)
        if hv is None: t+=1000; continue
        t+=sum(abs(a-b) for a,b in zip(v,hv) if abs(a-b)>=0.5)
    return t
match={'new':0,'old':0,'main':0}; worse=[]
for n in c:
    dn,do,dm=dist(new,n),dist(old,n),dist(main,n)
    match['new']+=dn==0; match['old']+=do==0; match['main']+=dm==0
    if dn>dm+0.01 or dn>do+0.01: worse.append((n,dn,do,dm,new[n][0][:40]))
print(len(c),'cases; exact(>=0.5px) matches',match); 
for w in worse: print('worse',w)
