# Replicates monitor-native-dom's own-cost split and tags domCpu samples that come from
# native-dom's per-file realm setup (setupVM and its continuations).
import json,glob,os,collections,sys,re
LIB=('/packages/vitest/','/packages/runtime/','/packages/native-core/','/packages/vitest-environment/','/@native-dom/')
def lib(u): return bool(u) and ('/@native-dom/' in u or ('/node_modules/' not in u and any(x in u for x in LIB[:4])))
def userland(u): return u.startswith('file://') or u.startswith('/')
RUN={'runBaseTests','startTests','collectTests','runFiles','runSuite','runTest','callSuiteHook'}
SETUP={'setupBaseEnvironment','loadEnvironment'}
SETUPVM_MARKS={'setupVM','loadRealmRuntime','loadRuntime','installWindowGlobals','createRealmContext','installRealmNamespaces'}
for d in sys.argv[1:]:
    marks={f.split('.')[0] for f in os.listdir(d) if f.endswith('.vitest-worker')}
    out=collections.Counter()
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
        inSetup=True; td=p['timeDeltas']
        for k,sid in enumerate(p['samples']):
            ms=(td[k+1] if k+1<len(td) else 0)/1000; s=stack(sid)
            if s[-1][0]=='(idle)': continue
            if any(fn in SETUP and 'vitest' in u for fn,u in s): inSetup=True
            elif any(fn in RUN and 'vitest' in u for fn,u in s): inSetup=False
            if inSetup: continue
            # nearest userland frame decides
            nu=next(((fn,u) for fn,u in reversed(s) if userland(u)), None)
            if not nu or not lib(nu[1]): continue
            # setup if a setupVM-ish frame is on the stack, or env `setup` from @native-dom/vitest
            tag='setup' if any(fn in SETUPVM_MARKS or (fn in ('setup','teardown') and lib(u) and 'runtime' not in u) for fn,u in s) else 'other'
            if tag=='other' and not any(fn in RUN for fn,u in s): tag='other-nonrunner'
            out[tag]+=ms
    print(os.path.basename(d), {k:round(v) for k,v in out.items()}, 'total',round(sum(out.values())))
