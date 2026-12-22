#!/usr/bin/env python3
# partly.py <prefix> <n...> : elements head gets wrong that main gets right (final), with styles
import sys, re
pre = sys.argv[1]
def load(p, n):
    d = {}
    for l in open(p):
        f = l.split()
        if int(f[0]) != n or f[1].startswith('~') or f[1].startswith('#'): continue
        d[f[1]] = (0,0,0,0) if f[2]=='none' else tuple(float(x) for x in f[2:6])
    return d
bad = lambda x, y: y is None or any(abs(p - q) > 0.1 for p, q in zip(x, y))
lines = open(pre + '.txt').read().split('\n')
for n in map(int, sys.argv[2:]):
    c, m, h = (load(f'{pre}.{s}', n) for s in ('chrome', 'main', 'head'))
    ks = [k for k in c if bad(c[k], h.get(k)) and not bad(c[k], m.get(k))]
    line = lines[n + 1]
    print(f'## {pre} {n}: ' + '; '.join(f'{k} c{c[k][2:]}/{c[k][:2]} h{h[k][2:]}/{h[k][:2]}' for k in ks))
    for k in ks:
        mm = re.search(r"<(\w+) id=%s( style='[^']*')?[^>]*>" % k, line)
        print('   ', mm.group(0) if mm else k, ' muts:', ' '.join(x for x in line.split('\t')[1:])[:300] if k == ks[0] else '')
