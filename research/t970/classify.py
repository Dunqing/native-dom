#!/usr/bin/env python3
# classify.py <prefix>...: partly-worse cases by a heuristic on the head-new elements.
import sys
from collections import Counter
def rects(p):
    d = {}
    for l in open(p):
        f = l.split()
        if f[1].startswith('#'): continue
        d[(int(f[0]), f[1])] = None if f[2] == 'none' else tuple(float(x) for x in f[2:6])
    return d
def bad(c, x):
    if c is None or x is None: return (c is None) != (x is None)
    return any(abs(p - q) > 0.1 for p, q in zip(c, x))
tot = Counter(); out = []
for pre in sys.argv[1:]:
    info = {}
    for l in open(pre + '.chromep'):
        f = l.split()
        info[(int(f[0]), f[1])] = (f[-3], f[-2], f[-1])
    c, m, h = rects(pre + '.chrome'), rects(pre + '.main.nv'), rects(pre + '.head.nv')
    new = {}
    for k, v in c.items():
        if bad(v, h.get(k, ())) and not bad(v, m.get(k, ())):
            new.setdefault(k[0], []).append(k[1])
    for n, ids in new.items():
        tags = set()
        for e in ids:
            # ancestors (Chromium tree), including e
            a, chain = e, []
            while a != '-' and (n, a) in info:
                chain.append(a); a = info[(n, a)][0]
            narrow = [x for x in chain[1:] if c.get((n, x)) and h.get((n, x)) and h[(n, x)][2] < c[(n, x)][2] - 2]
            inl = [x for x in chain if info[(n, x)][1].startswith('inline') and x != e]
            disp = info[(n, e)][1]
            if narrow: tags.add('narrow-shrink-to-fit-ancestor')
            elif disp.startswith('inline') or inl: tags.add('inline-level')
            else: tags.add('other')
        t = 'narrow' if 'narrow-shrink-to-fit-ancestor' in tags else ('inline' if 'inline-level' in tags else 'other')
        tot[t] += 1; out.append((pre, n, t, ids[:5]))
print(dict(tot))
for o in out:
    if o[2] != 'narrow': print(*o)
