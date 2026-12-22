#!/usr/bin/env python3
# cmp.py <prefix> [head] [main] : panics (verify) and final rects vs chrome, per case
import sys
from collections import defaultdict
pre = sys.argv[1]; H = sys.argv[2] if len(sys.argv) > 2 else 'head'; M = sys.argv[3] if len(sys.argv) > 3 else 'main'
def load(p):
    d, pan = {}, {}
    for l in open(p):
        f = l.split()
        n = int(f[0])
        if f[1] == '#panic': pan[n] = l.strip()[:200]; continue
        if f[1].startswith('~') or f[1].startswith('#'): continue
        d[(n, f[1])] = (0, 0, 0, 0) if f[2] == 'none' else tuple(float(x) for x in f[2:6])
    return d, pan
c, _ = load(pre + '.chrome'); m, mp = load(pre + '.' + M); h, hp = load(pre + '.' + H)
bad = lambda x, y: y is None or any(abs(p - q) > 0.1 for p, q in zip(x, y))
cm, ch = defaultdict(set), defaultdict(set)
for k in c:
    if k[0] in mp or k[0] in hp: continue
    if bad(c[k], m.get(k)): cm[k[0]].add(k[1])
    if bad(c[k], h.get(k)): ch[k[0]].add(k[1])
newp = sorted(set(hp) - set(mp))
worse = sorted(n for n in ch if n not in cm)
partly = sorted(n for n in ch if n in cm and not ch[n] <= cm[n])
print(f'{pre}: panics {M} {len(mp)} {H} {len(hp)} {H}-only {newp}; mismatch {M} {len(cm)} {H} {len(ch)}; '
      f'{H} better {len([n for n in cm if n not in ch])}; worse {worse}; partly worse {partly}')
