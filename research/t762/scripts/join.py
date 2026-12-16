import json,sys,re,collections
raw=sys.argv[1]; out=sys.argv[2]
S='/tmp/claude-0/s/996126189626/scratchpad/'
ch=json.load(open(S+'chrome/chrome159-sel.json'))
d=json.load(open(raw))
files=d['environments']['native-dom']['files']
def cmap(f):
    cands=[]
    if f.endswith('.any.js'): cands=[f[:-3]+'.html', f[:-3]+'.window.html']
    elif f.endswith('.window.js'): cands=[f[:-3]+'.html']
    else: cands=[f]
    for c in cands:
        if c in ch: return ch[c]
    # variants
    vs=[k for k in ch if k.split('?')[0] in cands]
    if vs:
        merged={'status':'OK','subtests':{}}
        for k in vs: merged['subtests'].update(ch[k]['subtests'])
        return merged
    return None
rows=[]
for x in files:
    c=cmap(x['file'])
    for fl in x.get('failures',[]):
        cs=None
        if c is not None:
            cs=c['subtests'].get(fl['name'])
            if cs is None and fl['name']==x['file']: cs=c['status']
        rows.append({'file':x['file'],'name':fl['name'],'status':fl['status'],'msg':(fl.get('message') or '')[:300],'cls':fl['classification'],'chrome':cs if c is not None else 'NOFILE'})
json.dump(rows,open(out,'w'))
cnt=collections.Counter((r['cls'],r['chrome']) for r in rows)
for k,v in sorted(cnt.items(),key=lambda kv:(kv[0][0],-kv[1])): print(k,v)
