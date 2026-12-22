#!/usr/bin/env python3
# Table of a run-ab.sh directory: per run the harness line, CPU (user, sys) and
# worker memory; then per DOM the medians.
import json, re, sys, glob, os, statistics as st, subprocess
d = sys.argv[1]
here = os.path.dirname(os.path.abspath(__file__))
cpu = {}
for l in open(f"{d}/cpu.jsonl"):
    r = json.loads(l); tag = os.path.basename(r["cmd"].split("--json=")[1].split()[0])[:-5]; cpu[tag] = r
rows = []
for tag in sorted(cpu, key=lambda t: (int(t[1:].split("-")[0]), t)):
    m = re.search(r"run 1: (.*)", open(f"{d}/{tag}.log").read()).group(1)
    kv = dict(x.split("=", 1) for x in m.split() if "=" in x)
    f = lambda k: float(kv[k].rstrip("sMB")) if kv.get(k, "-") != "-" else None
    mem = json.loads(subprocess.run([sys.executable, f"{here}/mem-summary.py", f"{d}/mem-{tag}"], capture_output=True, text=True).stdout)
    w = mem["workerPeaks"]
    rows.append(dict(tag=tag, dom=tag.split("-", 1)[1], passed=kv["passed"], wall=f("wall"), user=cpu[tag]["user_s"], sys=cpu[tag]["sys_s"],
                     peakPss=f("peakPss"), env=f("env"), transform=f("transform"), setup=f("setup"), imp=f("import"), tests=f("tests"),
                     wRssP50=w["rssP50"], wHeapP50=w["heapUsedP50"], wRssMax=w["rssMax"]))
keys = list(rows[0])
print(" ".join(keys))
for r in rows: print(" ".join(str(r[k]) for k in keys))
med = {}
for dom in sorted({r["dom"] for r in rows}):
    rs = [r for r in rows if r["dom"] == dom]
    med[dom] = {k: round(st.median(r[k] for r in rs), 1) for k in keys if k not in ("tag", "dom", "passed")}
    med[dom]["n"] = len(rs)
    print(dom, json.dumps(med[dom]))
if len(sys.argv) > 2: json.dump({"runs": rows, "medians": med}, open(sys.argv[2], "w"), indent=1)
