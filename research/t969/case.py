#!/usr/bin/env python3
# case.py <zN prefix> <n> [sides...] : the case line and final rects where any side differs from chrome
import sys
pre, n = sys.argv[1], int(sys.argv[2]); sides = sys.argv[3:] or ['main', 'head']
lines = open(pre + '.txt').read().split('\n'); print(lines[n + 1][:3000])
def load(p):
    d = {}
    for l in open(p):
        f = l.split()
        if int(f[0]) != n: continue
        if f[1] == '#panic': d['#panic'] = l.strip()[:200]; continue
        if f[1].startswith('~') or f[1].startswith('#'): continue
        d[f[1]] = '0 0 0 0' if f[2] == 'none' else ' '.join(f[2:])
    return d
c = load(pre + '.chrome'); S = {s: load(pre + '.' + s) for s in sides}
def close(a, b):
    try: return all(abs(float(x) - float(y)) <= 0.1 for x, y in zip(a.split(), b.split()))
    except Exception: return a == b
for k in c:
    if any(not close(c[k], S[s].get(k, '')) for s in sides):
        print(f"{k:6} chrome {c[k]:22} " + ' | '.join(f"{s} {S[s].get(k)}" for s in sides))
for s in sides:
    if '#panic' in S[s]: print(s, S[s]['#panic'])
