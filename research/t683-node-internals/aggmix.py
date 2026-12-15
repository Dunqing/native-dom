import json,sys,statistics as st,collections as c
d=c.defaultdict(list)
for l in open(sys.argv[1]):
    j=json.loads(l); d[(j['node'][:3],j['rt'])].append(j['msPerRound'])
rts=sys.argv[2].split(',')
for n in ['v22','v24','v26']:
    base=d[(n,rts[0])]
    print(n, ' '.join(f"{r}={st.median(d[(n,r)]):.3f}" for r in rts), '| paired ratio vs prev:', ' '.join(f"{rts[i]}/{rts[i-1]}={st.median([x/y for x,y in zip(d[(n,rts[i])],d[(n,rts[i-1])])]):.3f}" for i in range(1,len(rts))))
