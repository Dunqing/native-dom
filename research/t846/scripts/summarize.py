import json,sys,statistics
def load(p):
    d=json.load(open(p)); out={}
    for f in d['testResults']:
        fn=f['name'].split('/src/')[-1]
        for t in f['assertionResults']: out[(fn,t['fullName'])]=(t['status'],t.get('duration') or 0)
    return out
prefix=sys.argv[1] if len(sys.argv)>1 else ''
runs={f'r{r}-{s}':load(f'{prefix}r{r}-{s}.json') for r in (1,2,3) for s in ('base','new','aa')}
keys=set.intersection(*[set(k for k,v in d.items() if v[0]=='passed') for d in runs.values()])
print('tests passing in all runs:',len(keys))
S={k:sum(d[t][1] for t in keys)/1000 for k,d in runs.items()}
for r in (1,2,3):
    b,n,a=S[f'r{r}-base'],S[f'r{r}-new'],S[f'r{r}-aa']
    print(f'round {r}: base {b:.1f}s new {n:.1f}s aa {a:.1f}s  new/base {n/b:.3f} aa/base {a/b:.3f} aa/new {a/n:.3f}')
for s in ('base','new','aa'): print(s,'median summed', '%.1f'%statistics.median(S[f'r{r}-{s}'] for r in (1,2,3)))
