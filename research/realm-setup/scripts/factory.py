import json,glob,os,collections,sys
d=sys.argv[1]; anchor=sys.argv[2]; nfiles=int(sys.argv[3])
marks={f.split('.')[0] for f in os.listdir(d) if f.endswith('.vitest-worker')}
selfc=collections.Counter(); child=collections.Counter(); total=0; firstskip=0
for f in glob.glob(d+'/*.cpuprofile'):
    if os.path.basename(f).split('.')[3] not in marks: continue
    p=json.load(open(f)); byid={x['id']:x for x in p['nodes']}; par={}
    for x in p['nodes']:
        for c in x.get('children',[]): par[c]=x['id']
    memo={}
    def stack(i):
        if i in memo: return memo[i]
        s=[];j=i
        while j is not None: cf=byid[j]['callFrame']; s.append((cf['functionName'] or '(anon)',os.path.basename(cf['url']),cf['lineNumber'])); j=par.get(j)
        s.reverse(); memo[i]=s; return s
    td=p['timeDeltas']; t=0
    for k,sid in enumerate(p['samples']):
        ms=(td[k+1] if k+1<len(td) else 0)/1000; t+=ms; s=stack(sid)
        idx=next((i for i,x in enumerate(s) if x[0]==anchor),None)
        if idx is None: continue
        if t<1500: firstskip+=ms; continue  # skip worker start + first file
        total+=ms
        leaf=s[-1]; selfc[(leaf[0],leaf[1])]+=ms
        # the frame two below the anchor in the factory (installer level)
        sub=s[idx+1:idx+4]
        child[' > '.join(x[0] for x in sub)]+=ms
print(f'anchor {anchor}: {total:.1f} ms total, {total/nfiles:.2f} ms/file (skipped first {firstskip:.0f} ms)')
print('-- self by leaf'); [print(f'{v:7.1f} {v/nfiles:5.2f} {fn} [{u}]') for (fn,u),v in selfc.most_common(25)]
print('-- path under anchor'); [print(f'{v:7.1f} {v/nfiles:5.2f} {k}') for k,v in child.most_common(25)]
