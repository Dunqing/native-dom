#!/usr/bin/env python3
"""t844: head vs the pooled base build (base + aa runs), per DOM: medians, per-round
head/mean(base,aa) ratios, and a Mann-Whitney U count (how many base-build runs are
faster than each head run) for wall and tree CPU. argv[2]: the head side's build name (default head)."""
import re, statistics as st, sys
from collections import defaultdict
runs = defaultdict(lambda: defaultdict(dict))
H = sys.argv[2] if len(sys.argv) > 2 else 'head'
for line in open(sys.argv[1] + '/summary.txt'):
    r = int(re.search(r'round=(\d+)', line).group(1)); side = re.search(r'side=(\S+)', line).group(1)
    b, _, dom = side.partition('-'); dom = dom or 'native-dom'
    g = lambda p: float(m.group(1)) if (m := re.search(p, line)) else None
    runs[dom][b][r] = dict(wall=g(r'wall=([\d.]+)s'), cpu=g(r'treeCpu=([\d.]+)'), pss=g(r'peakPss=(\d+)'))
for dom, s in runs.items():
    for k in ('wall', 'cpu', 'pss'):
        base = [v[k] for b in ('base', 'aa') for v in s.get(b, {}).values() if v[k]]
        head = [v[k] for v in s.get(H, {}).values() if v[k]]
        if not base or not head: continue
        per = []
        for r, v in s[H].items():
            ref = [s[b][r][k] for b in ('base', 'aa') if r in s.get(b, {}) and s[b][r][k]]
            if ref and v[k]: per.append(v[k] / st.mean(ref))
        u = sum((h < x) + 0.5 * (h == x) for h in head for x in base)
        print(f"{dom:10} {k:4} base-build n={len(base)} median={st.median(base):.1f} range={min(base):.1f}-{max(base):.1f} | head n={len(head)} median={st.median(head):.1f} range={min(head):.1f}-{max(head):.1f} | ratio of medians {st.median(head)/st.median(base):.3f} | per-round {', '.join(f'{x:.3f}' for x in per)} | head<base pairs {u:.0f}/{len(head)*len(base)}")
