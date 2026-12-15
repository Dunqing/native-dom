import json,statistics as st,collections,sys
d=collections.defaultdict(list); Ks=[]
for l in open(sys.argv[1]):
  j=json.loads(l); Ks.append(j['K']) if j['K'] not in Ks else None
  for n,v in j['res']: d[(n,j['K'])].append(v)
names=[]; [names.append(n) for n,_ in d if n not in names]
print('op (median ns)'.ljust(26),*[f'K={k}'.rjust(8) for k in Ks])
for n in names: print(n.ljust(26),*[f"{st.median(d[(n,k)]):8.1f}" for k in Ks])
