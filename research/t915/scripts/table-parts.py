#!/usr/bin/env python3
# Table of a run-parts.sh directory: per part the harness line and cpu-wrap CPU.
import json, re, sys
d = sys.argv[1]
cpu = {}
for l in open(f"{d}/cpu.jsonl"):
    r = json.loads(l); cpu[int(r["cmd"].split("--shard=")[1].split("/")[0])] = r
rows = []
for p in sorted(cpu):
    m = re.search(r"run 1: (.*)", open(f"{d}/part{p}.log").read()).group(1)
    kv = dict(x.split("=", 1) for x in m.split() if "=" in x)
    f = lambda k: float(kv[k].rstrip("sMB"))
    rows.append(dict(part=p, passed=kv["passed"], wall=f("wall"), cpu=cpu[p]["cpu_s"], peakPss=f("peakPss"), procPss=f("peakProcPss"),
                     env=f("env"), transform=f("transform"), setup=f("setup"), imp=f("import"), tests=f("tests"), ndSetup=f("ndSetup"), files=int(kv["ndSetups"])))
keys = list(rows[0])
print(" ".join(keys))
for r in rows: print(" ".join(str(r[k]) for k in keys))
tot = {k: round(sum(r[k] for r in rows), 1) for k in keys if k not in ("part", "passed", "peakPss", "procPss")}
tot["maxPeakPss"] = max(r["peakPss"] for r in rows); tot["cpuPerWall"] = round(tot["cpu"] / tot["wall"], 2)
print(json.dumps(tot))
if len(sys.argv) > 2: json.dump({"parts": rows, "total": tot}, open(sys.argv[2], "w"), indent=1)
