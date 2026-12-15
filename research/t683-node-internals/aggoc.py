import json,glob,re,statistics as st,collections as c,sys
d=c.defaultdict(dict)
for f in glob.glob('/tmp/claude-0/s/315184415373/scratchpad/oc/*.json'):
    m=re.search(r'/([a-z-]+)-(base|head|c)-r(\d+)\.json',f); s,v,r=m.group(1),m.group(2),int(m.group(3))
    j=json.load(open(f)); run=j['ownCost']['runs'][0]
    d[(s,r)][v]=run
for suite in sorted({k[0] for k in d}):
    rounds=[d[k] for k in sorted(d) if k[0]==suite and len(d[k])==3]
    if not rounds: continue
    for metric in ['domSelfCpuMs','domCpuMs','environmentMs']:
        med={v:st.median(r[v][metric] for r in rounds)/1000 for v in ['base','head','c']}
        def pr(x,y): 
            rs=[r[x][metric]/r[y][metric] for r in rounds]; return f"{x}/{y} {st.median(rs):.3f} (lower {sum(q<1 for q in rs)}/{len(rs)})"
        print(f"{suite} {metric}: base {med['base']:.2f} a {med['head']:.2f} a+c {med['c']:.2f} s | {pr('head','base')} | {pr('c','head')} | {pr('c','base')}")
