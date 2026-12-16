# Apply group proposals to manifest.json: remove stale, fix reasons, add new realGaps.
import json,sys,collections
S='/tmp/claude-0/s/996126189626/scratchpad/'
MP='/home/user/native-dom/tests/compat/wpt/manifest.json'
groups=sys.argv[1].split(',')
stale_ok=set(json.load(open(S+'stale-confirmed.json')))  # stale in BOTH CI and local runs
m=json.load(open(MP))
gaps=m['realGaps']
log=collections.Counter()
rows=json.load(open(S+'ci/rows.json'))
names=collections.defaultdict(set)
for r in rows: names[r['file']].add(r['name'])
def insert(e):
    fold=next((f for f in m['folders'] if e['file'].startswith(f+'/')),None)
    idx=[i for i,x in enumerate(gaps) if fold and x['file'].startswith(fold+'/')]
    if not idx: gaps.append(e); return
    key=(e['file'],e.get('subtest',''))
    for i in idx:
        if (gaps[i]['file'],gaps[i].get('subtest',''))>key: gaps.insert(i,e); return
    gaps.insert(idx[-1]+1,e)
for g in groups:
    o=json.load(open(S+f'groups/{g}-out.json'))
    for f in o.get('stale',[]):
        if f in stale_ok:
            n=len(gaps); gaps[:]=[e for e in gaps if e['file']!=f]; log['stale_removed']+=n-len(gaps)
        else: log['stale_unconfirmed']+=1; print('unconfirmed stale',f)
    for fx in o.get('reason_fixes',[]):
        hit=[e for e in gaps if e['file']==fx['file'] and (fx.get('subtest') is None or e.get('subtest')==fx.get('subtest'))]
        if len(hit)==1: hit[0]['reason']=fx['new']; log['reason_fixed']+=1
        else: print('reason fix miss',fx['file'],len(hit)); log['reason_miss']+=1
    for ne in o.get('new_realGaps',[]):
        whole=[e for e in gaps if e['file']==ne['file'] and 'subtest' not in e]
        if whole: print('already whole-file',ne['file']); log['dup']+=1; continue
        if any(e['file']==ne['file'] and e.get('subtest')==ne.get('subtest') for e in gaps): log['dup']+=1; continue
        if ne['file'] not in names: print('NO FAILURES for',ne['file']); log['bad']+=1; continue
        if ne.get('subtest') is not None and ne['subtest'] not in names[ne['file']]: print('BAD SUBTEST',ne['file'],repr(ne['subtest'])); log['bad']+=1; continue
        e={'file':ne['file']}
        if ne.get('subtest') is not None: e['subtest']=ne['subtest']
        e['reason']=ne['reason']; insert(e); log['added']+=1
open(MP,'w').write(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
print(dict(log))
