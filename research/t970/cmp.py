#!/usr/bin/env python3
"""cmp.py <prefix>...: per seed file prefix (fz/s1), compares main and head.

Reads <p>.chrome, <p>.<side> (verify run: '#verify' lines) and <p>.<side>.nv (verify off: '#stale' lines,
final rects). Prints head-only verify panics and stale steps, and final rects against Chromium:
worse (head mismatches, main matches all), partly worse (head mismatches an element main gets right).
"""
import sys
from collections import defaultdict


def load(path):
    rects, tags = {}, defaultdict(list)
    for line in open(path):
        f = line.split()
        n = int(f[0])
        if f[1].startswith('#'):
            tags[n].append(line.strip())
            continue
        rects[(n, f[1])] = None if f[2] == 'none' else tuple(float(x) for x in f[2:6])
    return rects, tags


def bad(c, x):
    if c is None or x is None:
        return (c is None) != (x is None)
    return any(abs(p - q) > 0.1 for p, q in zip(c, x))


tot = defaultdict(int)
for pre in sys.argv[1:]:
    c, _ = load(pre + '.chrome')
    side = {}
    for s in ('main', 'head'):
        _, ver = load(pre + '.' + s)
        r, nv = load(pre + '.' + s + '.nv')
        panic = {n for n, t in ver.items() if any('#verify' in x or '#panic' in x for x in t)}
        stale = {n for n, t in nv.items() if any('#stale' in x for x in t)}
        crash = {n for n, t in nv.items() if any('#panic' in x for x in t)}
        side[s] = (r, panic, stale, crash)
    cases = sorted({k[0] for k in c})
    mm = {s: defaultdict(set) for s in side}
    for k, v in c.items():
        for s, (r, *_rest) in side.items():
            if k not in r or bad(v, r[k]):
                mm[s][k[0]].add(k[1])
    hm, mmn = mm['head'], mm['main']
    res = {
        'cases': len(cases),
        'verify main': len(side['main'][1]), 'verify head': len(side['head'][1]),
        'stale main': len(side['main'][2]), 'stale head': len(side['head'][2]),
        'crash main': len(side['main'][3]), 'crash head': len(side['head'][3]),
        'mismatch main': len(mmn), 'mismatch head': len(hm),
        'head better': len([n for n in mmn if n not in hm]),
    }
    hv = sorted(side['head'][1] - side['main'][1])
    hs = sorted(side['head'][2] - side['main'][2])
    worse = sorted(n for n in hm if n not in mmn)
    partly = sorted(n for n in hm if n in mmn and not hm[n] <= mmn[n])
    res['worse'] = len(worse)
    res['partly worse'] = len(partly)
    for k, v in res.items():
        tot[k] += v
    print(pre, res, 'head-only verify', hv, 'head-only stale', hs, 'worse', worse, 'partly', partly)
print('TOTAL', dict(tot))
