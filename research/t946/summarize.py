#!/usr/bin/env python3
"""t946: per suite/pool (or browser project), median wall and peak PSS per side with min-max,
head/base per round (median and range) and the A/A (aa/head per round) range. Warmups left out.
usage: summarize.py <dir holding the t946-<kind>-<name> artifact folders>"""
import glob, json, os, re, statistics as st, sys
def mm(xs):
    xs = [x for x in xs if x is not None]
    return f"{st.median(xs):.1f} ({min(xs):.1f}-{max(xs):.1f})" if xs else "-"
def ratios(rounds, a, b):
    rs = [r[a] / r[b] for r in rounds.values() if r.get(a) and r.get(b)]
    return f"{st.median(rs):.3f} [{min(rs):.3f}, {max(rs):.3f}]" if rs else "-"
def row(name, runs):  # runs: list of (round, variant, wall s, pss MB, exit, passed)
    by = {v: [r for r in runs if r[1] == v] for v in ("base", "head", "aa")}
    w = {r: {} for r in {x[0] for x in runs}}; p = {r: {} for r in w}
    for r, v, wall, pss, *_ in runs: w[r][v] = wall; p[r][v] = pss
    bad = sorted({f"{v}:exit{e}" for _, v, _, _, e, _ in runs if e != 0})
    passed = {v: sorted({x[5] for x in by[v]}) for v in by}
    return (f"| {name} | {len(w)} | {mm([x[2] for x in by['base']])} | {mm([x[2] for x in by['head']])} | "
            f"{mm([x[2] for x in by['aa']])} | {ratios(w, 'head', 'base')} | {ratios(w, 'aa', 'head')} | "
            f"{mm([x[3] for x in by['base']])} | {mm([x[3] for x in by['head']])} | {mm([x[3] for x in by['aa']])} | "
            f"{ratios(p, 'head', 'base')} | {ratios(p, 'aa', 'head')} | {passed['base']}/{passed['head']} {' '.join(bad)} |")
print("| suite (pool) | rounds | wall s base v0.0.14 | head 57f33da | aa 57f33da | wall head/base | wall A/A | PSS MB base | head | aa | PSS head/base | PSS A/A | passed base/head, failures |")
print("|" + "---|" * 13)
for d in sorted(glob.glob(os.path.join(sys.argv[1], "t946-*"))):
    cpu = re.search(r"cpu: model name\s*: (.*)", open(f"{d}/machine.txt").read()) if os.path.exists(f"{d}/machine.txt") else None
    tag = f" [{cpu.group(1).strip()}]" if cpu else ""
    for f in sorted(glob.glob(f"{d}/paired-*.json")):
        j = json.load(open(f))
        pool = os.path.basename(f)[7:-5]
        for s in sorted({r["suite"] for r in j["runs"]}):
            runs = [(r["round"], r["variant"], (r.get("wallMs") or 0) / 1000 or None, r.get("peakPssMB"), r["exitCode"], r.get("passed"))
                    for r in j["runs"] if r["suite"] == s and not r["warmup"]]
            print(row(f"{s} ({pool}){tag}", runs))
    bj = sorted(glob.glob(f"{d}/browser-r*-*.json"))
    if bj:
        runs = []
        for f in bj:
            m = re.search(r"browser-r(\d+)-(\w+)\.json", f)
            if m.group(1) == "0": continue
            r = json.load(open(f))["runs"][0]
            runs.append((int(m.group(1)), m.group(2), r["wallMs"] / 1000, r.get("peakPssMB"), r["exitCode"], (r.get("tests") or {}).get("passed")))
        print(row(f"browser {os.path.basename(d)[len('t946-browser-'):]}{tag}", runs))
