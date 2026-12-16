import json,sys,statistics as st,collections
rows=[json.loads(l.split('[t730] ',1)[1]) for l in open(sys.argv[1]) if '[t730] ' in l]
warm=[r for r in rows if r.get('createContext',0)<10]
print('files',len(rows),'warm',len(warm))
keys=['setupVMTotal','gcSetup','createContext','namespaces','loadRealmRuntime','realmPrelude','runInContext','runtimeFactory','chunksImmediates','envSetup','newWindow','installWindowGlobals','leftoversHandles','teardownTotal','envTeardown','gcFinish']
for k in keys:
    v=sorted(r.get(k,0) for r in warm)
    print(f'{k:22s} med {st.median(v):6.2f}  p25 {v[len(v)//4]:6.2f}  p75 {v[3*len(v)//4]:6.2f}  mean {st.mean(v):6.2f}')
