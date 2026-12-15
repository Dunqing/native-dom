"""Aggregate --cpu-prof profiles of a Vitest realm run.
usage: prof.py <run-prefix> [--top N] [--per-worker]
Profiles: <prefix>.prof/*.cpuprofile; *.vitest-worker marks a worker PID.
Self time = sum of samples (microseconds) attributed to each function node."""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

prefix = sys.argv[1]
top = int(sys.argv[sys.argv.index("--top") + 1]) if "--top" in sys.argv else 30
d = Path(prefix + ".prof")
main_self = Counter(); worker_self = Counter(); main_total = 0; worker_total = 0
per_worker = {}
main_idle = worker_idle = 0
for f in sorted(d.glob("*.cpuprofile")):
    p = json.load(open(f))
    import re
    m = re.match(r"CPU\..*\.(\d+)\.\d+\.\d+\.cpuprofile$", f.name)
    pid = m.group(1) if m else f.name.split(".")[0]
    is_worker = (d / f"{pid}.vitest-worker").exists()
    # timeDeltas[i] is the time between sample i-1 and i; samples[i] is a node id.
    # V8's CPU profiler reports delta from previous sample, so total sample time
    # sums timeDeltas. Map each sample to its node's callFrame.
    nodes = {n["id"]: n for n in p["nodes"]}
    counts = Counter()
    times = defaultdict(int)
    for s, dt in zip(p["samples"], p["timeDeltas"]):
        times[s] += max(dt, 0)
    for nid, t in times.items():
        cf = nodes[nid]["callFrame"]
        name = cf["functionName"] or "(anonymous)"
        url = cf["url"]
        if url.startswith("file://"):
            url = url[7:]
        counts[(name, url, cf.get("lineNumber", -1))] += t
    tot = sum(times.values())
    def is_idle(url, name): return name in ("(idle)", "(program)") and url == ""
    idle = sum(t for (name, url, _), t in counts.items() if name in ("(idle)", "(program)") and url == "")
    if is_worker:
        worker_total += tot
        worker_self.update(counts)
        per_worker[pid] = tot
    else:
        main_total += tot
        main_self.update(counts)

def short(frame):
    name, url, line = frame
    if url:
        parts = url.split("/")
        return f"{name} [{parts[-1]}:{line}]"
    return name

def show(label, total, counter, n):
    print(f"\n=== {label}: sampled {total/1e6:.2f} CPU-s across {sum(1 for k,_ in counter.items())} frames")
    by_self = Counter()
    for (name, url, line), t in counter.items():
        by_self[short((name, url, line))] += t
    for k, t in by_self.most_common(n):
        print(f"  {t/total*100:6.2f}% {t/1e6:8.3f}s  {k[:120]}")

if "--top" in sys.argv:
    show("main", main_total, main_self, top)
    show("workers (sum of self time)", worker_total, worker_self, top)

if "--callers" in sys.argv:
    target = sys.argv[sys.argv.index("--callers") + 1]
    # For each profile, find sample nodes matching target and print ancestor chains.
    agg = Counter(); selft = Counter()
    for f in sorted(d.glob("*.cpuprofile")):
        p = json.load(open(f))
        nodes = {n["id"]: n for n in p["nodes"]}
        parent = {}
        for n in p["nodes"]:
            for c in n.get("children", []):
                parent[c] = n["id"]
        times = defaultdict(int)
        for sm, dt in zip(p["samples"], p["timeDeltas"]):
            times[sm] += max(dt, 0)
        import re as _re
        _m = _re.match(r"CPU\..*\.(\d+)\.\d+\.\d+\.cpuprofile$", f.name)
        _pid = _m.group(1) if _m else f.name.split(".")[0]
        role = "worker" if (d / f"{_pid}.vitest-worker").exists() else "main"
        for nid, t in times.items():
            cf = nodes[nid]["callFrame"]; nm = cf["functionName"] or "(anonymous)"
            if target not in nm: continue
            chain = []; cur = nid; depth = 0
            while cur in parent and depth < 14:
                pcf = nodes[parent[cur]]["callFrame"]
                u = pcf["url"].split("/")[-1]
                chain.append(f"{pcf['functionName'] or '?'}@{u[:22]}:{pcf.get('lineNumber',-1)}")
                cur = parent[cur]; depth += 1
            agg[(role, " <- ".join(chain[:9]))] += t
            selft[role] += t
    print(f"\n=== callers of {target}: main {selft['main']/1e6:.3f}s worker {selft['worker']/1e6:.3f}s")
    for (role, chain), t in agg.most_common(14):
        print(f"  {role:6} {t/1e6:7.3f}s  {chain[:230]}")
