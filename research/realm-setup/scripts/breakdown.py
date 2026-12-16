import json,sys,glob,os,collections
LIB=('/packages/vitest/','/packages/runtime/','/packages/native-core/','/packages/vitest-environment/')
def lib(u): return any(x in u for x in LIB)
def analyze(d, workers_only=True):
    marks={f.split('.')[0] for f in os.listdir(d) if f.endswith('.vitest-worker')}
    cats=collections.Counter(); leaf=collections.Counter(); files=0
    for f in glob.glob(d+'/*.cpuprofile'):
        pid=os.path.basename(f).split('.')[3]
        if marks and pid not in marks: continue
        p=json.load(open(f)); files+=1
        byid={n['id']:n for n in p['nodes']}; par={}
        for n in p['nodes']:
            for c in n.get('children',[]): par[c]=n['id']
        memo={}
        def stack(i):
            if i in memo: return memo[i]
            s=[];j=i
            while j is not None:
                cf=byid[j]['callFrame']; s.append((cf['functionName'],cf['url'])); j=par.get(j)
            s.reverse(); memo[i]=s; return s
        td=p['timeDeltas']
        for k,sid in enumerate(p['samples']):
            ms=(td[k+1] if k+1<len(td) else 0)/1000
            s=stack(sid); fn=s[-1][0]
            if fn=='(idle)': continue
            names=[x[0] for x in s]
            def under(name, pred=lambda u: True):
                return any(n==name and pred(u) for n,u in s)
            if fn in ('(garbage collector)','(program)'): c='~'+fn
            elif under('setupVM', lib):
                if under('loadRealmRuntime') or any('index.script.js' in u for n,u in s) and not under('setup', lambda u: lib(u) and 'environment' in u):
                    c='setupVM/runtime-script'
                elif under('installWindowGlobals'): c='setupVM/installWindowGlobals'
                elif under('Window') or under('createWindow'): c='setupVM/new Window'
                elif under('createRealmContext') or under('createContext'): c='setupVM/createContext'
                else: c='setupVM/other:'+next((n for n,u in reversed(s) if lib(u)), fn)
            elif under('teardown', lib): c='teardown'
            elif any(n in ('runBaseTests','startTests','collectTests','runFiles','runSuite','runTest','callSuiteHook') for n in names): c='runner'
            elif under('runVmTests'): c='runVmTests/other'
            else: c='other'
            cats[c]+=ms
            # nearest lib frame for setupVM samples
            if c.startswith('setupVM'):
                nl=next(((n,os.path.basename(u)) for n,u in reversed(s) if u), (fn,''))
                leaf[nl]+=ms
    return files,cats,leaf
d=sys.argv[1]; n=int(sys.argv[2]) if len(sys.argv)>2 else 1
files,cats,leaf=analyze(d)
print('profiles',files,'per-file divisor',n)
for c,ms in cats.most_common(): print(f'{ms:9.1f} ms {ms/n:7.2f} ms/file  {c}')
print('-- top nearest-frame under setupVM')
for (fn,u),ms in leaf.most_common(int(sys.argv[3]) if len(sys.argv)>3 else 25): print(f'{ms:8.1f} {ms/n:6.2f}  {fn} {u}')
