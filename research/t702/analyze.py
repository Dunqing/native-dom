#!/usr/bin/env python3
"""Summarizes t702 runs: per-variant medians and per-round paired ratios with a bootstrap
95% CI of the median ratio (10,000 resamples of rounds, seeded). Warmup round excluded.
usage: analyze.py DATADIR SUITE [PAIR ...]   PAIR as head/base, e.g. c/a d/c c2/c"""
import glob, json, random, statistics as st, sys
d, suite = sys.argv[1], sys.argv[2]
pairs = [p.split("/") for p in sys.argv[3:]] or [["b","a"],["c","a"],["d","a"],["c2","a"],["c","b"],["d","c"],["c2","c"]]
runs = [json.load(open(f)) for f in glob.glob(f"{d}/{suite}-r*-*.json") if not f.endswith(".report.json")]
runs = [r for r in runs if not r["warmup"]]
by = {}
for r in runs: by.setdefault(r["round"], {})[r["variant"]] = r
metrics = [("wall s", lambda r: r["wallMs"] / 1000), ("cpu s", lambda r: r["cpuS"]), ("peak PSS MB", lambda r: r["peakPssMB"]),
           ("realm forks", lambda r: r["vmForkStarts"]), ("node forks", lambda r: r["nodeForkStarts"]), ("leak warnings", lambda r: r["realmLeakWarnings"] or 0)]
vs = sorted({r["variant"] for r in runs})
print(f"{suite}: rounds {sorted(by)}; orders:", "; ".join(" ".join(by[k][vs[0]]["order"]) for k in sorted(by) if vs[0] in by[k]))
bad = [(r["round"], r["variant"], r["exit"], r["tests"], r["failedTests"]) for r in runs if r["exit"] or (r["tests"] or {}).get("failed")]
print("non-clean runs:", bad or "none")
tests = {v: sorted({json.dumps(r["tests"], sort_keys=True) + " accepted=" + str(len(r["acceptedFailures"] or [])) for r in runs if r["variant"] == v}) for v in vs}
print("tests:", tests)
print("%-14s" % "median" + "".join("%12s" % v for v in vs))
for name, f in metrics:
    print("%-14s" % name + "".join("%12.1f" % st.median([f(r) for r in runs if r["variant"] == v]) for v in vs))
rng = random.Random(1)
def ci(xs):
    meds = sorted(st.median([rng.choice(xs) for _ in xs]) for _ in range(10000))
    return meds[249], meds[9749]
for h, b in pairs:
    ks = [k for k in sorted(by) if h in by[k] and b in by[k]]
    if not ks: continue
    out = []
    for name, f in metrics[:3]:
        xs = [(f(by[k][h]) / f(by[k][b]) - 1) * 100 for k in ks]
        lo, hi = ci(xs)
        out.append(f"{name.split()[0]} {st.median(xs):+.1f}% [{lo:+.1f}, {hi:+.1f}] ({sum(x > 0 for x in xs)}/{len(xs)} up)")
    print(f"{h} vs {b} (n={len(ks)}): " + "; ".join(out))
