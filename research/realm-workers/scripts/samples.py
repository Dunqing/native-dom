"""Summarize rwobs sample CSVs: per-process totals from each PID's last sample,
split P-core vs total CPU time, instructions, cycles, runnable time, energy;
plus the peak concurrent tree footprint/RSS/threads. Usage: samples.py <prefix>"""
import csv
import sys
from collections import defaultdict

path = sys.argv[1] + ".samples"
rows = defaultdict(dict)
meta = {}
peak = {"footprint": (0, 0), "rss": (0, 0), "threads": (0, 0), "running": (0, 0)}
walk = defaultdict(lambda: {"footprint": 0, "rss": 0, "threads": 0, "running": 0})
for r in csv.DictReader(open(path)):
    ms = int(r["ms"]); pid = int(r["pid"])
    if r["name"].startswith("rwobs"):
        continue
    rows[pid][ms] = r
    meta[pid] = (int(r["parent"]), r["name"])
    w = walk[ms]
    for k in ("footprint", "rss", "threads", "running"):
        w[k] += int(r[k])
for k in peak:
    for ms, w in walk.items():
        if w[k] > peak[k][0]:
            peak[k] = (w[k], ms)
# last sample per pid; the process may have exited within the interval
tot = defaultdict(float)
procs = []
for pid, s in rows.items():
    last = s[max(s)]
    u = int(last["user_ns"]); sy = int(last["sys_ns"])
    pu = int(last["puser_ns"]); ps = int(last["psys_ns"])
    ins = int(last["instructions"]); pins = int(last["pinstructions"])
    cyc = int(last["cycles"]); pcyc = int(last["pcycles"])
    run = int(last["runnable_ns"]); en = int(last["energy_nj"])
    mx = int(last["max_footprint"])
    procs.append((pid, u + sy, pu + ps, ins, pins, run, cyc, pcyc, mx, en))
    tot["cpu"] += u + sy; tot["pcpu"] += pu + ps; tot["ins"] += ins; tot["pins"] += pins
    tot["run"] += run; tot["cyc"] += cyc; tot["pcyc"] += pcyc; tot["energy"] += en
print(f"{path}: {len(rows)} processes")
for k in ("cpu", "pcpu"):
    tot[k + "_s"] = tot[k] / 1e9
print(f" tree CPU {tot['cpu_s']:.2f}s, of which P-core time {tot['pcpu_s']:.2f}s ({tot['pcpu']/max(tot['cpu'],1)*100:.1f}%)")
print(f" instructions {tot['ins']/1e9:.2f}G (P-core {tot['pins']/1e9:.2f}G), cycles {tot['cyc']/1e9:.2f}G (P {tot['pcyc']/1e9:.2f}G)")
print(f" runnable (waiting for a core) sum of thread time {tot['run']/1e9:.2f}s; energy {tot['energy']/1e9:.2f} kJ")
for k, (v, ms) in peak.items():
    unit = "/1048576" if k in ("footprint", "rss") else ""
    print(f" peak {k}: {v/1048576 if k in ('footprint','rss') else v} at {ms} ms")
# top processes by cpu
procs.sort(key=lambda p: -p[1])
print(" top processes by CPU (cpu_s, P-core_s, E-share%, instr G, cycles/instr):")
for pid, cpu, pcpu, ins, pins, run, cyc, pcyc, mx, en in procs[:12]:
    print(f"  {pid}: {cpu/1e9:6.2f}s P {pcpu/1e9:6.2f}s E {100*(1-pcpu/max(cpu,1)):4.1f}% ins {ins/1e9:5.2f}G cyc/ins {cyc/max(ins,1):.2f} maxRSS {mx/2**20:.0f}MiB")
# P-core frequency estimate: cycles / time on P
if tot["pcpu"]:
    print(f" P-core cycles per second: {tot['pcyc']/max(tot['pcpu'],1):.2f} GHz (cycles/P-core seconds)")
if tot["cpu"] - tot["pcpu"] > 0:
    print(f" non-P-core cycles per second: {(tot['cyc']-tot['pcyc'])/max(tot['cpu']-tot['pcpu'],1):.2f} GHz")
