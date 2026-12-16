import json,glob,os,collections,sys
d=sys.argv[1]; n=int(sys.argv[2]); top=int(sys.argv[3]) if len(sys.argv)>3 else 30
LIB=('/packages/vitest/','/packages/runtime/','/packages/native-core/','/packages/vitest-environment/')
def lib(u): return bool(u) and '/node_modules/' not in u and any(x in u for x in LIB)
RUN={'runBaseTests','startTests','collectTests','runFiles','runSuite','runTest','callSuiteHook'}
marks={f.split('.')[0] for f in os.listdir(d) if f.endswith('.vitest-worker')}
outer=collections.Counter(); tot=collections.Counter()
for f in glob.glob(d+'/*.cpuprofile'):
    if marks and os.path.basename(f).split('.')[3] not in marks: continue
    p=json.load(open(f)); byid={x['id']:x for x in p['nodes']}; par={}
    for x in p['nodes']:
        for c in x.get('children',[]): par[c]=x['id']
    memo={}
    def stack(i):
        if i in memo: return memo[i]
        s=[];j=i
        while j is not None: cf=byid[j]['callFrame']; s.append((cf['functionName'],cf['url'])); j=par.get(j)
        s.reverse(); memo[i]=s; return s
    td=p['timeDeltas']
    for k,sid in enumerate(p['samples']):
        ms=(td[k+1] if k+1<len(td) else 0)/1000; s=stack(sid)
        if s[-1][0]=='(idle)': continue
        runner=any(fn in RUN for fn,u in s)
        haslib=any(lib(u) for fn,u in s)
        key=('runner' if runner else 'nonrunner')+('+lib' if haslib else '')
        tot[key]+=ms
        if haslib and not runner:
            # outermost lib frame and the frame just above it
            i=next(i for i,(fn,u) in enumerate(s) if lib(u))
            above=s[i-1][0] if i>0 else ''
            outer[(above, s[i][0] or '(anon)', os.path.basename(s[i][1]))]+=ms
for k,v in tot.most_common(): print(f'{v:9.1f} ms {v/n:7.2f}/file {k}')
print('-- outermost lib frame, not under runner')
for (a,fn,u),v in outer.most_common(top): print(f'{v:8.1f} {v/n:6.2f}  {a} -> {fn} [{u}]')
