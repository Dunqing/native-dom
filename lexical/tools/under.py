# Inclusive time under frames named NAME (outermost occurrence), split by child frames up to depth D, and top self frames.
import json,sys,os,re,collections
d,name=sys.argv[1],sys.argv[2]; depth=int(sys.argv[3]) if len(sys.argv)>3 else 2
tot=0; kids=collections.Counter(); selfs=collections.Counter()
for f in sorted(os.listdir(d)):
    if not f.endswith('.cpuprofile'): continue
    p=json.load(open(os.path.join(d,f)))
    if not any(n['callFrame']['functionName'] in ('runTest','startTests','runBaseTests','runFiles') for n in p['nodes']): continue
    nodes={n['id']:n for n in p['nodes']}; parent={}
    for n in p['nodes']:
        for c in n.get('children',[]): parent[c]=n['id']
    dt=collections.Counter()
    for s,t in zip(p['samples'],p['timeDeltas']): dt[s]+=t
    for nid,t in dt.items():
        chain=[nid]; x=nid
        while x in parent: x=parent[x]; chain.append(x)
        chain.reverse()
        idx=[i for i,c in enumerate(chain) if nodes[c]['callFrame']['functionName']==name]
        if not idx: continue
        i=idx[0]; tot+=t
        lab=' > '.join('%s:%d'%(nodes[c]['callFrame']['functionName'] or '(anon)',nodes[c]['callFrame']['lineNumber']+1) for c in chain[i+1:i+1+depth]) or '(self)'
        kids[lab]+=t
        cf=nodes[nid]['callFrame']; selfs['%s %s:%d'%(cf['functionName'] or '(anon)',re.sub(r'^.*/','',cf['url']),cf['lineNumber']+1)]+=t
print('%s inclusive %.0f ms'%(name,tot/1000))
for k,v in kids.most_common(25): print('  %7.0f ms  %s'%(v/1000,k))
print('self:')
for k,v in selfs.most_common(20): print('  %7.0f ms  %s'%(v/1000,k))
