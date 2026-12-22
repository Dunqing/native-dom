#!/usr/bin/env python3
# elem.py <prefix>...: element-level counts: head wrong & main right (H), main wrong & head right (M), per case
import sys
sys.argv, pres = sys.argv[:1], sys.argv[1:]
exec(open('/home/user/t970/cmp.py').read().split('tot = defaultdict')[0])
H = M = 0; rows = []
for pre in pres:
    c, _ = load(pre + '.chrome'); h, _ = load(pre + '.head.nv'); m, _ = load(pre + '.main.nv')
    per = defaultdict(lambda: [0, 0, []])
    for k, v in c.items():
        hb, mb = bad(v, h.get(k, ())), bad(v, m.get(k, ()))
        if hb and not mb: per[k[0]][0] += 1; per[k[0]][2].append(k[1])
        if mb and not hb: per[k[0]][1] += 1
    for n, (a, b, ids) in per.items():
        H += a; M += b
        if a: rows.append((pre, n, a, b, ids[:6]))
print('elements head-only wrong', H, 'main-only wrong', M)
for r in rows: print(*r)
