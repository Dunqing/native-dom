# Usage: prof.py <dir-with-.cpuprofile> [--top N] [--stacks REGEX]
import json,sys,os,re,collections
d=sys.argv[1]; top=int(sys.argv[sys.argv.index('--top')+1]) if '--top' in sys.argv else 40
stk=sys.argv[sys.argv.index('--stacks')+1] if '--stacks' in sys.argv else None
def cat(url,fn):
    if not url:
        if fn in ('(garbage collector)',): return 'gc'
        if fn in ('(idle)',): return 'idle'
        if fn in ('(program)',): return 'program'
        return 'native/builtin'
    u=url
    if '@native-dom/' in u or '.native-dom-install' in u: return 'native-dom'
    if '/happy-dom/' in u: return 'happy-dom'
    if 'make-synchronized' in u: return 'make-synchronized'
    if 'node_modules/vitest' in u or '@vitest' in u or 'vite/dist' in u or 'vite-node' in u or '/vite/' in u: return 'vitest/vite'
    if 'node_modules/react-dom' in u or 'node_modules/react/' in u or 'scheduler' in u: return 'react'
    if u.startswith('node:'): return 'node'
    if '/lexical/packages/' in u: return 'lexical'
    if 'node_modules' in u: return 'other-deps'
    return 'other'
tot=collections.Counter(); selfc=collections.Counter(); files=0; total=0
stacks=collections.Counter()
for f in sorted(os.listdir(d)):
    if not f.endswith('.cpuprofile'): continue
    p=json.load(open(os.path.join(d,f)))
    if not any(n['callFrame']['functionName'] in ('runTest','startTests','runBaseTests','runFiles') for n in p['nodes']): continue
    files+=1
    nodes={n['id']:n for n in p['nodes']}
    parent={}
    for n in p['nodes']:
        for c in n.get('children',[]): parent[c]=n['id']
    dt=collections.Counter()
    for s,t in zip(p['samples'],p['timeDeltas']): dt[s]+=t
    for nid,t in dt.items():
        if nodes[nid]['callFrame']['functionName']=='(idle)': continue
        cf=nodes[nid]['callFrame']; c=cat(cf['url'],cf['functionName'])
        # charge native/builtin to nearest JS frame's category
        cc=c; x=nid
        while cc in ('native/builtin',) and x in parent:
            x=parent[x]; cf2=nodes[x]['callFrame']; cc=cat(cf2['url'],cf2['functionName'])
        tot[cc]+=t; total+=t
        key=(cf['functionName'] or '(anon)', re.sub(r'^.*node_modules/','',cf['url'])[-80:], cf['lineNumber'])
        selfc[key]+=t
        if stk and re.search(stk, cf['functionName']+' '+cf['url']):
            chain=[];y=nid
            while y in parent and len(chain)<14:
                cfy=nodes[y]['callFrame']; chain.append('%s %s:%d'%(cfy['functionName'] or '(anon)',re.sub(r'^.*/','',cfy['url']),cfy['lineNumber']+1)); y=parent[y]
            stacks[' <- '.join(chain)]+=t
print('profiles',files,'total ms %.0f'%(total/1000))
for k,v in tot.most_common(): print('  %-14s %9.0f ms %5.1f%%'%(k,v/1000,100*v/total))
print('top self frames:')
for k,v in selfc.most_common(top): print('  %8.0f ms  %s  %s:%d'%(v/1000,k[0],k[1],k[2]+1))
if stk:
    print('stacks:')
    for k,v in stacks.most_common(15): print('  %7.0f ms  %s'%(v/1000,k))
if '--cat' in sys.argv:
    want=sys.argv[sys.argv.index('--cat')+1]
    print('top self frames in',want)
    for k,v in [(k,v) for k,v in selfc.most_common() if cat(('file:///x/@native-dom/' if want=='native-dom' and '@native-dom' in k[1] else '')+k[1],k[0])==want][:top]:
        print('  %8.0f ms  %s  %s:%d'%(v/1000,k[0],k[1],k[2]+1))
