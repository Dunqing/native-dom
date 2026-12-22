#!/usr/bin/env python3
"""t965: compare zz_fuzz outputs. usage: fcmp.py <prefix>  (reads prefix.{chrome,main,t953,head})"""
import sys
from collections import defaultdict

pre = sys.argv[1]
TOL = 0.1


def load(p, steps):
    d, panics = {}, {}
    for l in open(p):
        f = l.split()
        n = int(f[0])
        if f[1] == '#panic':
            panics[n] = l[:240].rstrip()
            continue
        if f[1] == '#ms':
            continue
        if f[1].startswith('~') and not steps:
            continue
        d[(n, f[1])] = None if f[2] == 'none' else tuple(float(x) for x in f[2:])
    return d, panics


def bad(x, y):
    z = (0.0, 0.0, 0.0, 0.0)
    x, y = x or z, y or z
    return any(abs(p - q) > TOL for p, q in zip(x, y))


c, _ = load(pre + '.chrome', False)
m, mp = load(pre + '.main', True)
t, tp = load(pre + '.t953', True)
h, hp = load(pre + '.head', True)

# 1. head against 14f32ac: every step, exact.
diff_t = sorted({k[0] for k in set(h) | set(t) if h.get(k, 'missing') != t.get(k, 'missing')})
print('head != 14f32ac (any step):', diff_t[:40], len(diff_t))
print('panics main:', len(mp), 't953:', len(tp), 'head:', len(hp))
for n in sorted(set(hp) | set(tp)):
    if hp.get(n) != tp.get(n):
        print('  panic differs', n, 'head:', hp.get(n), '| t953:', tp.get(n))
for n in sorted(hp):
    if n not in mp:
        print('  head-only panic vs main', n, hp[n])

# 2. final rects against Chromium.
def mism(side):
    out = defaultdict(set)
    for k in c:
        if k[0] in mp or k[0] in hp:
            continue
        if bad(c[k], side.get(k)):
            out[k[0]].add(k[1])
    return out

cm, ch = mism(m), mism(h)
cases = {k[0] for k in c}
print(f'cases {len(cases)}; mismatching Chromium: main {len(cm)}, head {len(ch)}')
worse = sorted(n for n in ch if n not in cm)
better = sorted(n for n in cm if n not in ch)
print('head mismatches, main matches (worse):', worse)
print('main mismatches, head matches (better):', len(better))
# Same case mismatching in both but head has more wrong elements.
more = sorted(n for n in ch if n in cm and not ch[n] <= cm[n])
print('both mismatch, head wrong on elements main gets right:', more)
