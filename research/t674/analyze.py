import json, glob, os, statistics as st, sys
RAW = "/home/user/wip/research/t674/raw"; KF = "/home/user/monitor-native-dom/benchmarks/realworld-known-failures"
suites = sys.argv[1:]
rows = {}
for s in suites:
    kf = json.load(open(f"{KF}/{s}.json"))
    on_only = sum(len(g.get("tests", [])) for g in kf["groups"] if "layout" in (g.get("bindingFeatures") or []))
    off_only = sum(len(g.get("tests", [])) for g in kf["groups"] if "layout" in (g.get("withoutBindingFeatures") or []))
    side = {}
    for l in ("0", "1"):
        runs = []
        for f in sorted(glob.glob(f"{RAW}/{s}.L{l}.r*.time.json")):
            t = json.load(open(f)); j = f.replace(".time.json", ".json")
            r = json.load(open(j))["results"][0] if os.path.exists(j) else None
            runs.append({"t": t, "r": r})
        side[l] = runs
    rows[s] = {"side": side, "onOnlyKF": on_only, "offOnlyKF": off_only}
def med(xs): return st.median(xs) if xs else float("nan")
out = ["| suite | layout off: passed/failed/total | layout on: passed/failed/total | known-failure tests off-only / on-only (skipped) | wall s off → on (median) | CPU s off → on (median) | Δwall | ΔCPU |", "|---|---|---|---|---|---|---|---|"]
fails = {}
for s, d in rows.items():
    cells = []; w = {}; c = {}
    for l in ("0", "1"):
        runs = d["side"][l]
        rs = [x["r"] for x in runs if x["r"]]
        cnt = "/".join(sorted({f"{r['tests']['passed']}/{r['tests']['failed']}/{r['tests']['total']}" for r in rs})) or "no report"
        bad = [x for x in runs if x["t"]["exit"] != 0]
        if bad: cnt += f" (exit {','.join(str(x['t']['exit']) for x in bad)})"
        cells.append(cnt)
        w[l] = med([x["r"]["wallMs"] / 1000 for x in runs if x["r"]]); c[l] = med([x["t"]["cpuS"] for x in runs])
        fails[(s, l)] = sorted({t for r in rs for t in (r.get("failedTests") or [])})
    pct = lambda a, b: f"{(b / a - 1) * 100:+.1f}%" if a == a and b == b and a else "n/a"
    out.append(f"| {s} | {cells[0]} | {cells[1]} | {d['offOnlyKF']} / {d['onOnlyKF']} | {w['0']:.1f} → {w['1']:.1f} | {c['0']:.1f} → {c['1']:.1f} | {pct(w['0'], w['1'])} | {pct(c['0'], c['1'])} |")
print("\n".join(out))
print()
for s in suites:
    new = [t for t in fails[(s, "1")] if t not in fails[(s, "0")]]
    gone = [t for t in fails[(s, "0")] if t not in fails[(s, "1")]]
    if new or gone or fails[(s, "0")]:
        print(f"## {s}\nnew with layout on ({len(new)}):"); [print("  -", t) for t in new]
        print(f"fail only with layout off ({len(gone)}):"); [print("  -", t) for t in gone]
        both = [t for t in fails[(s, "0")] if t in fails[(s, "1")]]
        print(f"fail both ({len(both)}):"); [print("  -", t) for t in both]
