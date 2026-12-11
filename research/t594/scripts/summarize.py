import json,glob,statistics as st,re,sys
cpu={}
for l in open('data/bm.jsonl'):
    r=json.loads(l); a=r['label'].split(); cpu[(int(a[0][1:]),a[1])]=r['cpuS']
rows={}
for f in sorted(glob.glob('data/r*-*.json')):
    m=re.match(r'data/r(\d+)-(\w+)\.json',f); r,s=int(m[1]),m[2]
    d=json.load(open(f))['results'][0]
    rows.setdefault(s,[]).append((r,d['wallMs']/1000,cpu[(r,s)],d['peakPssMB'],d['tests'],d['commit'] if 'commit' in d else None))
print('side | rounds | wall s (median [per round]) | CPU s | peak PSS MB | passed/failed/skipped')
med={}
for s in ['nd','ndAA','rm','rmAA','hv','jv']:
    v=[x for x in rows[s] if x[0]>=1]
    w=[x[1] for x in v];c=[x[2] for x in v];p=[x[3] for x in v];t=v[0][4]
    med[s]=(st.median(w),st.median(c),st.median(p),t['passed'])
    print(s,len(v),f"{st.median(w):.1f} {[round(x,1) for x in w]}",f"{st.median(c):.1f}",f"{st.median(p):.0f} max {max(p):.0f}",f"{t['passed']}/{t['failed']}/{t['skipped']}",
      'discarded r0:',f"{rows[s][0][1]:.1f}s")
    assert all((x[4]['passed'],x[4]['failed'],x[4]['skipped'])==(t['passed'],t['failed'],t['skipped']) for x in v)
def ratio(a,b):
    return ' '.join(f"{med[a][i]/med[b][i]:.2f}" for i in range(3))
for a,b in [('ndAA','nd'),('rmAA','rm'),('rm','nd'),('rm','hv'),('rm','jv'),('hv','jv')]:
    print(f"{a}/{b} wall cpu pss:",ratio(a,b))
print('per-passed-test rm/hv wall:',round((med['rm'][0]/med['rm'][3])/(med['hv'][0]/med['hv'][3]),2))
