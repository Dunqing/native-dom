#!/usr/bin/env python3
"""warm-summary.py <dir>: per suite, sides off/on/aa: median wall, per-round ratios, PSS, passes;
and the tests that change on the 'on' side (from the copied Vitest logs)."""
import glob, os, re, statistics as st, sys
d = sys.argv[1]; rows = {}
for l in open(os.path.join(d, "summary.txt")):
    m = re.match(r"\S+ (\S+) r(\d+) (\w+): .*?(?:passed=(\d+)/(\d+)|(\d+)/(\d+) passed).*?wall=([\d.]+)s(?:.*?peakPss=([\d.]+)MB)?", l)
    if m: rows.setdefault(m[1], {}).setdefault(m[3], {})[int(m[2])] = (float(m[8]), float(m[9] or 0), int(m[4] or m[6]), int(m[5] or m[7]))
for suite, sides in rows.items():
    off = sides["off"]
    print(f"\n{suite}")
    for side in ("off", "aa", "on"):
        x = sides.get(side, {})
        if not x: continue
        w = [v[0] for v in x.values()]; ratios = [x[r][0] / off[r][0] for r in sorted(x) if r in off]
        print(f"  {side:3} n={len(w)} wall med {st.median(w):7.1f} ({min(w):.1f}-{max(w):.1f})  per-round/off {', '.join(f'{v:.3f}' for v in ratios)}  PSS med {st.median([v[1] for v in x.values()]):.0f}  passed {sorted({v[2] for v in x.values()})}/{next(iter(x.values()))[3]}")
    fails = {}
    for f in glob.glob(os.path.join(d, f"{suite}-on-r*.vitest.log")):
        for l in open(f, errors="replace"):
            if l.startswith(" FAIL "): fails[re.sub(r" \d+ms$", "", l[7:].strip())] = fails.get(re.sub(r" \d+ms$", "", l[7:].strip()), 0) + 1
    base = set()
    for f in glob.glob(os.path.join(d, f"{suite}-off-r*.vitest.log")) + glob.glob(os.path.join(d, f"{suite}-aa-r*.vitest.log")):
        for l in open(f, errors="replace"):
            if l.startswith(" FAIL "): base.add(re.sub(r" \d+ms$", "", l[7:].strip()))
    new = {k: v for k, v in fails.items() if k not in base}
    print(f"  tests failing only with the warm window: {len(new)}")
    for k, v in sorted(new.items())[:12]: print(f"    {v}x {k[:150]}")
