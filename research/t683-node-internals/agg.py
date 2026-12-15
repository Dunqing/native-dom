import json,sys,statistics as st,collections as c
d=c.defaultdict(list)
for l in open(sys.argv[1]):
    j=json.loads(l)
    for k,v in j['res']: d[(j['node'][:3],j['K'],k,j['rt'])].append(v)
ops=sorted({k[2] for k in d}, key=lambda o:["parentNode","nodeName","firstChild","isConnected","getAttribute","setAttribute","add+removeEventListener","appendChild(move)"].index(o))
rts=sys.argv[2].split(',')
filt=sys.argv[3].split(',') if len(sys.argv)>3 else ops
for node in ['v22','v24','v26']:
  for K in [1,16]:
    print(f"{node} K={K}: "+"; ".join(f"{o} "+"/".join(f"{st.median(d[(node,K,o,r)]):.0f}" for r in rts) for o in ops if o in filt))
