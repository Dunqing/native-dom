import re,sys,statistics,datetime
for f in sys.argv[1:]:
    lines=open(f,encoding='utf8',errors='replace').read().splitlines()
    node=next((re.search(r'node/([\d.]+)',l).group(1) for l in lines if 'Found in cache' in l),None)
    cur=None;t0=None;res={}
    for l in lines:
        ts=l[:28]
        m=re.search(r'suite-directus (\S+) round (\d+)/',l)
        if m: cur=m.group(1); t0=datetime.datetime.fromisoformat(ts[:26]); continue
        if cur and 'JSON report written' in l:
            t1=datetime.datetime.fromisoformat(ts[:26]); res.setdefault(cur,[]).append((t1-t0).total_seconds()); cur=None
    med={k:statistics.median(v) for k,v in res.items()}
    print(f.split('.')[0], node, {k:round(v,1) for k,v in med.items()}, 'realm/main=%.2f'%(med.get('realm',0)/med.get('main',1)))
