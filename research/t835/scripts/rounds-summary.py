#!/usr/bin/env python3
"""t835: summarizes rounds.sh output (summary.txt): per side, median wall, tree CPU
and peak PSS, pass counts, and per-round ratios against base of the same DOM
(rounds rotate the side order, so a ratio pairs runs of one round)."""
import re, statistics as st, sys
from collections import defaultdict
rows = defaultdict(dict)
for line in open(sys.argv[1] + '/summary.txt'):
    r = int(re.search(r'round=(\d+)', line).group(1)); side = re.search(r'side=(\S+)', line).group(1)
    wall = re.search(r'wall=([\d.]+)s', line); cpu = re.search(r'treeCpu=([\d.]+)', line)
    pss = re.search(r'peakPss=(\d+)', line); passed = re.search(r'(?:passed=)?(\d+/\d+)(?: passed)?', line.split('exit=')[1] if 'exit=' in line else '')
    rows[side][r] = dict(wall=float(wall.group(1)) if wall else None, cpu=float(cpu.group(1)) if cpu else None,
                         pss=int(pss.group(1)) if pss else None, passed=passed.group(1) if passed else '?')
def dom(s): return s.split('-', 1)[1] if '-' in s else 'native-dom'
print('| side | rounds | wall s median | wall / base per round | wall ratio median | tree CPU s median | CPU ratio median | peak PSS MB median | passed |')
print('|---|---:|---:|---|---:|---:|---:|---:|---|')
for side in sorted(rows, key=lambda s: (dom(s), s.split('-')[0] != 'base', s.split('-')[0] != 'aa', s)):
    base = rows.get('base-' + dom(side), {})
    d = rows[side]
    wr = [d[r]['wall'] / base[r]['wall'] for r in d if r in base and d[r]['wall'] and base[r]['wall']]
    cr = [d[r]['cpu'] / base[r]['cpu'] for r in d if r in base and d[r]['cpu'] and base[r]['cpu']]
    med = lambda k: st.median([v[k] for v in d.values() if v[k] is not None]) if any(v[k] is not None for v in d.values()) else float('nan')
    print(f"| {side} | {len(d)} | {med('wall'):.2f} | {', '.join(f'{x:.3f}' for x in wr)} | {st.median(wr):.3f} | {med('cpu'):.1f} | {st.median(cr) if cr else float('nan'):.3f} | {med('pss'):.0f} | {', '.join(sorted(set(v['passed'] for v in d.values())))} |")
