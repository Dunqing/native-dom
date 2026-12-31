# t986: summary of a time-sides.mjs output directory: medians, ranges, phases, bundle build, set checks.
import json, sys, statistics as st, glob, os
d = sys.argv[1]
rs = [r for r in json.load(open(os.path.join(d, 'results.json'))) if not r.get('warmup')]
sides = list(dict.fromkeys(r['side'] for r in rs))
med = st.median
print(f"{'side':14} {'n':>2} {'wall med':>9} {'wall range':>15} {'cpu med':>8} {'pss med':>8} {'env':>6} {'fetch':>6} {'eval':>6} {'tests':>6} {'build':>6} pass/fail")
for s in sides:
    x = [r for r in rs if r['side'] == s]
    w = [r['wallMs'] for r in x]
    pf = [r['perFile'] for r in x if r.get('perFile')]
    b = [bb['ms'] for r in x for bb in r.get('bundleBuild', [])]
    ph = lambda k: f"{med([p[k] for p in pf]):6.1f}" if pf else '     -'
    print(f"{s:14} {len(x):2} {med(w)/1000:8.2f}s {min(w)/1000:6.2f}-{max(w)/1000:6.2f}s {med([r['cpuS'] for r in x]):7.1f}s {med([r['peakPssMB'] for r in x]):6.0f}MB {ph('envMs')} {ph('fetchWaitMs')} {ph('evalMs')} {ph('testsMs')} {(str(round(med(b))) if b else '-'):>6} {sorted(set((r['passed'], r['failed']) for r in x))}")
# same pass/fail sets across sides
sets = {}
for f in glob.glob(os.path.join(d, 'round*.sets.json')):
    side = os.path.basename(f).split('-', 1)[1][:-len('.sets.json')]
    j = json.load(open(f))
    sets.setdefault(side, set()).add((frozenset(j['passed']), frozenset(j['failed'])))
def norm(names):  # Chromium names carry no project prefix in the file part; compare by file > test
    return frozenset(n.split(' > ', 1)[1] if True else n for n in names)
ref = None
for side, v in sets.items():
    if len(v) != 1: print(f'{side}: pass/fail set differs between rounds')
    p, f = next(iter(v))
    key = (frozenset(p), frozenset(f))
    if ref is None: ref = (side, key)
    elif key != ref[1]:
        print(f'{side} vs {ref[0]}: passed only here {len(key[0]-ref[1][0])}, only there {len(ref[1][0]-key[0])}; failed sets equal: {key[1]==ref[1][1]}')
print('sets compared over', sorted(sets))
