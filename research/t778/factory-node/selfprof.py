# Self time per function under the runtime factory (index.script.js's top-level function,
# line 0) in .cpuprofile files. Usage: selfprof.py <dir> <factory calls per profile> [top]
import json, glob, os, sys, collections
d, calls = sys.argv[1], int(sys.argv[2])
top = int(sys.argv[3]) if len(sys.argv) > 3 else 30
selfc = collections.Counter(); kids = collections.Counter(); total = 0; nprof = 0
for f in glob.glob(d + '/*.cpuprofile'):
    p = json.load(open(f)); nprof += 1
    byid = {x['id']: x for x in p['nodes']}; par = {}
    for x in p['nodes']:
        for c in x.get('children', []): par[c] = x['id']
    memo = {}
    def stack(i):
        if i in memo: return memo[i]
        s = []; j = i
        while j is not None:
            cf = byid[j]['callFrame']
            s.append((cf['functionName'] or '(anon)', os.path.basename(cf['url']), cf['lineNumber']))
            j = par.get(j)
        s.reverse(); memo[i] = s; return s
    td = p['timeDeltas']
    for k, sid in enumerate(p['samples']):
        ms = (td[k + 1] if k + 1 < len(td) else 0) / 1000
        s = stack(sid)
        idx = next((i for i, x in enumerate(s) if x[1] == 'index.script.js' and x[2] == 0), None)
        if idx is None: continue
        total += ms
        leaf = s[-1]; selfc[(leaf[0], leaf[1])] += ms
        child = s[idx + 1] if idx + 1 < len(s) else ('(factory self)', '', 0)
        kids[child[0]] += ms
n = calls * nprof
print(f'factory: {total:.1f} ms in {nprof} profiles, {total / n:.3f} ms/call')
print('-- self by leaf (ms/call)')
for (fn, u), v in selfc.most_common(top): print(f'{v / n:7.3f} {fn} [{u}]')
print('-- direct child of factory (ms/call, inclusive)')
for k, v in kids.most_common(top): print(f'{v / n:7.3f} {k}')
