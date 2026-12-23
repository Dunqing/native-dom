import json,collections
rows=json.load(open('elems.json'))
trees={}
for s in [101,102,103,104,105]:
    L=open(f'st/n{s}.txt' if False else f'st/n{s}.tree').read().split('\n')[1:]
    ids=open(f'st/n{s}.list').read().split()
    for i,l in zip(ids,L): trees[(f'n{s}',int(i))]=json.loads(l)
def anc(t,k):
    out=[]
    while k in t and t[k][0]:
        k=t[k][0]; out.append(k)
    return out
cnt=collections.Counter(); ex=collections.defaultdict(list); detail=[]
for r in rows:
    t=trees[(r['pre'],r['n'])]
    w=[e for e in r['els'] if e['worse'] and e['hm']]
    ch={e['id'] for e in r['els'] if e['hm'] and (abs(e['hm'][2])>1 or abs(e['hm'][3])>1)}
    # innermost size-changed boxes: no size-changed descendant
    has_desc=set()
    for k in ch:
        for a in anc(t,k): has_desc.add(a)
    inner=[e for e in r['els'] if e['id'] in ch and e['id'] not in has_desc and e['hm']]
    if inner:
        e=inner[0]
        d=t.get(e['id'],['','?','',''])
        par=t.get(d[0],['','?'])[1] if d[0] else 'root'
        dim=('w' if abs(e['hm'][2])>1 else '')+('h' if abs(e['hm'][3])>1 else '')
        key=(d[1],dim,'in '+par,'main_ok' if e['main_ok'] else 'main_off','head_ok' if e['head_ok'] else 'head_off')
    else:
        e=min(w,key=lambda e:int(e['id'][1:])) if w else None
        d=t.get(e['id'],['','?','','']) if e else ['','-','','']
        key=('pos-only',d[1],d[2],'main_ok' if e and e['main_ok'] else 'main_off','')
    cnt[key]+=1; ex[key].append((r['pre'],r['n'],e['id'] if e else None))
for k,v in cnt.most_common(): print(v,k,ex[k][:3])
json.dump({str(k):v for k,v in ex.items()},open('clusters.json','w'))
