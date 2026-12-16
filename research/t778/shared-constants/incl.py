# Inclusive ms per call of each function (by name and file) under an anchor frame, from
# .cpuprofile files. Usage: incl.py <dir> <anchor function> <calls per profile> [top] [filter]
import json, glob, os, sys, collections
d, anchor, calls = sys.argv[1], sys.argv[2], int(sys.argv[3])
top = int(sys.argv[4]) if len(sys.argv) > 4 else 40
flt = sys.argv[5] if len(sys.argv) > 5 else ''
incl = collections.Counter(); total = 0; nprof = 0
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
            cf = byid[j]['callFrame']; s.append(f"{cf['functionName'] or '(anon)'} [{os.path.basename(cf['url'])}:{cf['lineNumber']}]"); j = par.get(j)
        s.reverse(); memo[i] = s; return s
    td = p['timeDeltas']
    for k, sid in enumerate(p['samples']):
        ms = (td[k + 1] if k + 1 < len(td) else 0) / 1000
        s = stack(sid)
        idx = next((i for i, x in enumerate(s) if x.startswith(anchor + ' [')), None)
        if idx is None: continue
        total += ms
        for name in set(s[idx:]): incl[name] += ms
n = calls * nprof
print(f'{anchor}: {total / n:.3f} ms/call over {nprof} profiles')
for k, v in incl.most_common(400):
    if flt and flt not in k: continue
    if top <= 0: break
    top -= 1
    print(f'{v / n:7.3f} {k}')
