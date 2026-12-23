import json,collections,sys
sys.argv=['x','fresh']
exec(open('/home/user/p972/cmp.py').read().split("mode = sys.argv[1]")[0])
trees={}
for s in [101,102,103,104,105]:
    L=open(f'st/n{s}.tree').read().split('\n')[1:]
    for i,l in zip(open(f'st/n{s}.list').read().split(),L): trees[(f'n{s}',int(i))]=json.loads(l)
def anc(t,k):
    out=[]
    while k in t and t[k][0]:
        k=t[k][0]; out.append(k)
    return out
res=[]; data={}
for pre in ['n101','n102','n103','n104','n105']:
    data[pre]=(load_chrome(pre),load(pre,'head','fresh')[0],load(pre,'main','fresh')[0])
for l in open('worse.count.txt'):
    pre,n,_,_=l.split(); n=int(n); c,h,m=data[pre]; c,h,m=c[n],h[n],m[n]; t=trees[(pre,n)]
    ok=lambda side,k: k in c and edist(c[k],side.get(k))==0
    reg=[k for k in c if ok(m,k) and not ok(h,k) and all(ok(m,a) for a in anc(t,k) if a in c)]
    # topmost regressions only
    top=[k for k in reg if not any(a in reg for a in anc(t,k))]
    res.append((pre,n,top,[ (k,t.get(k,['','?'])[1]) for k in top]))
n=sum(1 for r in res if r[2]); print('cases with a strict regression:',n,'of',len(res))
for r in res:
    if r[2]: print(r[0],r[1],r[3][:4])
json.dump(res,open('strict.json','w'))
