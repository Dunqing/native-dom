# Fold a dir of .cpuprofile into "f1;f2;...;fn us" lines (frame = name file:line).
import json,sys,os,collections
out=collections.Counter()
for fn in os.listdir(sys.argv[1]):
    if not fn.endswith('.cpuprofile'): continue
    p=json.load(open(os.path.join(sys.argv[1],fn)))
    nodes={n['id']:n for n in p['nodes']}
    parent={}
    for n in p['nodes']:
        for c in n.get('children',[]): parent[c]=n['id']
    dt=collections.Counter()
    for s,d in zip(p['samples'],p['timeDeltas'][1:]+[0]): dt[s]+=d
    cache={}
    def stack(i):
        if i in cache: return cache[i]
        fr=[]; j=i
        while j is not None:
            cf=nodes[j]['callFrame']; name=cf['functionName'] or '(anon)'
            url=cf['url']
            short=url.split('node_modules/')[-1] if 'node_modules/' in url else url.split('/')[-1]
            fr.append(f"{name} {short}:{cf['lineNumber']+1}")
            j=parent.get(j)
        s=';'.join(reversed(fr)); cache[i]=s; return s
    for i,t in dt.items(): out[stack(i)]+=t
with open(sys.argv[2],'w') as f:
    for k,v in out.items(): f.write(f"{k} {v}\n")
