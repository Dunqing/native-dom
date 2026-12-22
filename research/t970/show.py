#!/usr/bin/env python3
# show.py <prefix> <case>: case text and chrome/main/head rects of elements where any side differs
import sys
pre, n = sys.argv[1], int(sys.argv[2])
lines = open(pre + '.txt').read().split('\n')
print(lines[n + 1].replace('\t', '\n  '))
def load(p):
    d = {}
    for l in open(p):
        f = l.split()
        if int(f[0]) == n and not f[1].startswith('#'): d[f[1]] = ' '.join(f[2:])
        elif int(f[0]) == n: print(p, l.strip()[:200])
    return d
c, m, h = load(pre + '.chrome'), load(pre + '.main.nv'), load(pre + '.head.nv')
for k in c:
    if m.get(k) != h.get(k) or c[k] != h.get(k):
        def r(s):
            try: return ' '.join(str(round(float(x), 1)) for x in s.split())
            except: return s
        print(f'{k:5} chrome {r(c[k]):24} main {r(m.get(k, "-")):24} head {r(h.get(k, "-"))}' + ('   <== head new' if r(c[k]) != r(h.get(k,'')) and r(c[k]) == r(m.get(k,'')) else ''))
