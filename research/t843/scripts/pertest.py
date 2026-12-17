import json,sys,statistics,collections
def load(p):
    d=json.load(open(p)); out={}
    for f in d['testResults']:
        fn=f['name'].split('/src/')[-1]
        for t in f['assertionResults']:
            out[(fn,t['fullName'])]=(t['status'],t.get('duration') or 0)
    return out
a=load(sys.argv[1]); b=load(sys.argv[2])
both=[k for k in a if k in b and a[k][0]=='passed' and b[k][0]=='passed']
sa=sum(a[k][1] for k in both); sb=sum(b[k][1] for k in both)
print(f"passing both: {len(both)}  A {sa/1000:.1f}s  B {sb/1000:.1f}s  ratio B/A {sb/sa:.2f}")
r=[b[k][1]/a[k][1] for k in both if a[k][1]>20]
print(f"median per-test ratio (A>20ms, n={len(r)}): {statistics.median(r):.2f}")
pf=collections.defaultdict(lambda:[0,0,0])
for k in both: pf[k[0]][0]+=a[k][1]; pf[k[0]][1]+=b[k][1]; pf[k[0]][2]+=1
rows=sorted(pf.items(),key=lambda x:-(x[1][1]-x[1][0]))
n=int(sys.argv[3]) if len(sys.argv)>3 else 15
for fn,(x,y,c) in rows[:n]: print(f"{fn:60s} n={c:4d} A {x/1000:6.2f} B {y/1000:6.2f} +{(y-x)/1000:5.2f} x{y/max(x,1):.2f}")
