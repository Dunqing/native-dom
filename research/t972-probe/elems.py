import sys, re, collections, json
sys.argv=['x','fresh']
exec(open('/home/user/p972/cmp.py').read().split("mode = sys.argv[1]")[0])
def tags(pre):
    L=[l for l in open(f'cases/{pre}.txt').read().split('\n')[1:] if l.strip()]
    out=[]
    for l in L:
        html=l.split('\t')[0]
        out.append({i:t for t,i in re.findall(r'<(\w+) id=(\w+)',html)})
    return out
rows=[]
for l in open('worse.count.txt'):
    pre,n,_,_=l.split(); n=int(n)
    if not hasattr(sys.modules[__name__],'C') : pass
for pre in ['n101','n102','n103','n104','n105']:
    c=load_chrome(pre); h,hs=load(pre,'head','fresh'); m,ms=load(pre,'main','fresh'); T=tags(pre)
    for l in open('worse.count.txt'):
        p,n,_,_=l.split(); n=int(n)
        if p!=pre: continue
        els=[]
        for k,v in c[n].items():
            dh,dm=edist(v,h[n].get(k)),edist(v,m[n].get(k))
            if (dh>0)!=(dm>0) or abs(dh-dm)>1:
                hv,mv=h[n].get(k),m[n].get(k)
                d=tuple(round(a-b,1) for a,b in zip(hv,mv)) if hv and mv else None
                els.append(dict(id=k,tag=T[n].get(k,'?'),worse=dh>dm,main_ok=dm==0,head_ok=dh==0,hm=d,
                                cm=tuple(round(a-b,1) for a,b in zip(v,mv)) if mv else None))
        rows.append(dict(pre=pre,n=n,hfail=hs[n]!='ok',mfail=ms[n]!='ok',els=els))
json.dump(rows,open('elems.json','w'))
cnt=collections.Counter()
for r in rows:
    w=[e for e in r['els'] if e['worse']]
    cnt[(len(w), r['hfail'], r['mfail'])]+=1
print(sorted(cnt.items(),key=lambda x:-x[1])[:15])
