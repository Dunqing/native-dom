import re,sys,statistics as st
rows={}
for l in open(sys.argv[1]):
    m=re.match(r'\w+r(\d+)-(\w+) pass (\d+) fail (\d+) testms (\d+) workercpu (\d+) nworkers \d+ totalcpu (\d+) wall ([\d.]+)',l)
    if m: rows.setdefault(int(m[1]),{})[m[2]]=dict(pass_=int(m[3]),fail=int(m[4]),test=int(m[5]),wcpu=int(m[6]),tcpu=int(m[7]),wall=float(m[8]))
a,b=sys.argv[2],sys.argv[3]  # sides: base, new
for k in ('test','wcpu','wall'):
    print(k, 'medians', {s: st.median(r[s][k] for r in rows.values()) for s in (a,b,'aa')})
    print('  %s/%s'%(b,a), ' '.join('%.3f'%(r[b][k]/r[a][k]) for r in rows.values()), 'median %.3f'%st.median(r[b][k]/r[a][k] for r in rows.values()))
    print('  aa/%s'%a, ' '.join('%.3f'%(r['aa'][k]/r[a][k]) for r in rows.values()), 'median %.3f'%st.median(r['aa'][k]/r[a][k] for r in rows.values()))
print('pass', {s: sorted({r[s]['pass_'] for r in rows.values()}) for s in (a,b,'aa')}, 'fail', {s: sorted({r[s]['fail'] for r in rows.values()}) for s in (a,b,'aa')})
