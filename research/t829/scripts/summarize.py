#!/usr/bin/env python3
"""Summarize rounds: per suite and side, median wall (min-max), peak PSS, pass/fail counts,
and Vitest's per-phase duration shares from the base/aa sides. usage: summarize.py <rounds dir>"""
import glob, json, os, re, statistics, sys
d = sys.argv[1]
rows = {}
for line in open(os.path.join(d, "summary.txt")):
    m = re.match(r"\S+ (\S+) r(\d+) (\w+): .*?(?:passed=(\d+)/(\d+)|(\d+)/(\d+) passed, (\d+) failed).*?wall=([\d.]+)s.*?peakPss=([\d.]+)MB", line)
    if not m: continue
    suite, r, side = m.group(1), int(m.group(2)), m.group(3)
    passed = int(m.group(4) or m.group(6)); total = int(m.group(5) or m.group(7))
    rows.setdefault(suite, {}).setdefault(side, []).append({"r": r, "wall": float(m.group(9)), "pss": float(m.group(10)), "passed": passed, "total": total})
def med(xs): return statistics.median(xs)
out = {}
for suite, sides in rows.items():
    base_w = med([x["wall"] for x in sides.get("base", [])])
    print(f"\n{suite}")
    print(f"  {'side':6} {'n':>2} {'wall med s':>10} {'min-max':>13} {'vs base':>8} {'PSS med MB':>10} {'passed':>13}")
    for side in ("base", "aa", "text", "share"):
        xs = sides.get(side)
        if not xs: continue
        w = [x["wall"] for x in xs]; p = [x["pss"] for x in xs]
        passed = sorted({x["passed"] for x in xs})
        print(f"  {side:6} {len(xs):>2} {med(w):10.1f} {min(w):6.1f}-{max(w):<6.1f} {med(w)/base_w:8.3f} {med(p):10.0f} {','.join(map(str,passed)):>8}/{xs[0]['total']}")
        out.setdefault(suite, {})[side] = {"n": len(xs), "wallMedianS": med(w), "wallMinS": min(w), "wallMaxS": max(w), "ratioToBase": round(med(w)/base_w, 3), "pssMedianMB": med(p), "passed": passed, "total": xs[0]["total"]}
    # paired ratios per round vs base
    for side in ("aa", "text", "share"):
        pr = [x["wall"] / next(b["wall"] for b in sides["base"] if b["r"] == x["r"]) for x in sides.get(side, []) if any(b["r"] == x["r"] for b in sides["base"])]
        if pr: print(f"  paired {side}/base per round: {', '.join(f'{v:.3f}' for v in pr)}"); out[suite][side]["pairedRatios"] = [round(v, 3) for v in pr]
    # Vitest duration shares (browser logs) for base and aa
    shares = []
    for f in sorted(glob.glob(os.path.join(d, f"{suite}-base-r*.vitest.log")) + glob.glob(os.path.join(d, f"{suite}-aa-r*.vitest.log"))):
        for l in open(f, errors="replace"):
            m = re.search(r"Duration\s+([\d.]+)s \((.*)\)", l)
            if m: shares.append({k: int(v) for k, v in re.findall(r"([a-z]+) (\d+)%", m.group(2))})
    if shares:
        keys = sorted({k for s in shares for k in s})
        print("  Vitest duration shares (base+aa, median): " + ", ".join(f"{k} {med([s.get(k,0) for s in shares])}%" for k in keys))
        out[suite]["vitestShares"] = {k: med([s.get(k, 0) for s in shares]) for k in keys}
    # Element Web: phase sums from harness JSON lines
    ph = []
    for f in sorted(glob.glob(os.path.join(d, f"{suite}-base-r*.log")) + glob.glob(os.path.join(d, f"{suite}-aa-r*.log"))):
        for l in open(f, errors="replace"):
            m = re.search(r"env=([\d.]+)s transform=([\d.]+)s setup=([\d.]+)s import=([\d.]+)s tests=([\d.]+)s", l)
            if m: ph.append(dict(zip(["env", "transform", "setup", "import", "tests"], map(float, m.groups()))))
    if ph:
        tot = [sum(p.values()) for p in ph]
        print("  phase sums s (median of base+aa): " + ", ".join(f"{k} {med([p[k] for p in ph]):.1f} ({100*med([p[k]/t for p, t in zip(ph, tot)]):.0f}%)" for k in ph[0]))
        out[suite]["phaseSums"] = {k: med([p[k] for p in ph]) for k in ph[0]}
json.dump(out, open(os.path.join(d, "summary.json"), "w"), indent=1)
