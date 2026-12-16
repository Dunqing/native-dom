# Groups samples whose nearest JS frame is in the DOM library by the outermost library frame
# (the API entry user code called) and by the innermost library frame.
import json,sys,os,re,collections
d=sys.argv[1]; lib=sys.argv[2]; top=int(sys.argv[3]) if len(sys.argv)>3 else 40
isl=lambda u: lib in u
entry=collections.Counter(); total=0; allcpu=0
for f in sorted(os.listdir(d)):
    if not f.endswith('.cpuprofile'): continue
    p=json.load(open(os.path.join(d,f)))
    if not any(n['callFrame']['functionName'] in ('runTest','startTests','runBaseTests','runFiles') for n in p['nodes']): continue
    nodes={n['id']:n for n in p['nodes']}; parent={}
    for n in p['nodes']:
        for c in n.get('children',[]): parent[c]=n['id']
    dt=collections.Counter()
    for s,t in zip(p['samples'],p['timeDeltas']): dt[s]+=t
    memo={}
    for nid,t in dt.items():
        cf=nodes[nid]['callFrame']
        if cf['functionName'] in ('(idle)',): continue
        allcpu+=t
        # nearest JS frame
        x=nid
        while not nodes[x]['callFrame']['url'] and x in parent: x=parent[x]
        if not isl(nodes[x]['callFrame']['url']): continue
        total+=t
        # outermost library frame in the contiguous library run
        y=x; outer=x
        while y in parent:
            y=parent[y]; u=nodes[y]['callFrame']['url']
            if not u: continue
            if isl(u): outer=y
            else: break
        caller=nodes[y]['callFrame'] if y!=outer else {'functionName':'(root)','url':''}
        ocf=nodes[outer]['callFrame']
        entry[(ocf['functionName'] or '(anon)', ocf['lineNumber']+1, re.sub(r'^.*/','',caller['url'])+':'+(caller['functionName'] or '(anon)'))]+=t
print('lib cpu ms %.0f of %.0f'%(total/1000,allcpu/1000))
agg=collections.Counter()
for k,v in entry.items(): agg[(k[0],k[1])]+=v
for k,v in agg.most_common(top): print('  %7.0f ms  %s:%d'%(v/1000,k[0],k[1]))
print('by entry+caller:')
for k,v in entry.most_common(top): print('  %7.0f ms  %s:%d  <- %s'%(v/1000,k[0],k[1],k[2]))
