#!/usr/bin/env python3
"""t982: medians and ranges per side from times.jsonl (labels r<round>-<side>), plus test counts."""
import json, sys, re, statistics as st, os
path = sys.argv[1]; base = sys.argv[2] if len(sys.argv) > 2 else None
rows = [json.loads(l) for l in open(path)]
sides = {}
for r in rows:
    m = re.match(r'r(\d+)-(.+)', r['label']); sides.setdefault(m.group(2), []).append(r)
ref = None
if base and base in sides: ref = st.median(x['wall_s'] for x in sides[base])
print(f"{'side':16} {'n':>2} {'wall med [range]':>24} {'cpu med':>8} {'PSS med [range] MB':>24} {'vs ' + (base or ''):>10} tests p/f")
for s, xs in sides.items():
    w = [x['wall_s'] for x in xs]; c = [x['cpu_s'] for x in xs]; p = [x['peak_tree_pss_mb'] for x in xs]
    tests = set()
    for x in xs:
        f = os.path.join(os.path.dirname(path), x['label'] + '.json')
        try:
            d = json.load(open(f)); tests.add((d['numPassedTests'], d['numFailedTests']))
        except Exception: pass
    rel = f"{st.median(w) / ref:.2f}x" if ref else ''
    print(f"{s:16} {len(xs):>2} {st.median(w):>8.1f} [{min(w):.0f}-{max(w):.0f}] {st.median(c):>12.0f} {st.median(p):>9.0f} [{min(p)}-{max(p)}] {rel:>10} {sorted(tests)}")
