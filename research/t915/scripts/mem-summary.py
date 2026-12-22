#!/usr/bin/env python3
# Summarizes mem-sampler.cjs output for one run directory: per process kind,
# the peak RSS and its JS heap, and the moment the summed RSS of all
# processes peaks, with what each kind held then. RSS counts shared pages in
# every process (the harness's PSS splits them), so the sum is an upper bound.
#   mem-summary.py <mem dir> [--json=out.json]
import glob, json, os, sys

d = sys.argv[1]
out = next((a[7:] for a in sys.argv[2:] if a.startswith("--json=")), None)
procs = []
for f in glob.glob(os.path.join(d, "mem-*.jsonl")):
    lines = open(f).read().splitlines()
    if not lines:
        continue
    head = json.loads(lines[0])
    argv = " ".join(head["argv"])
    if "vitest.mjs" in argv:
        kind = "vitest main"
    elif "vitest" in argv and ("forks" in argv or "workers" in argv or "worker" in argv):
        kind = "worker"
    elif "vitest" in argv:
        kind = "vitest other"
    else:
        kind = "harness/pnpm"
    rows = []
    for l in lines[1:]:
        try:
            v = json.loads(l)
            if isinstance(v, list):
                rows.append(v)
        except Exception:
            pass
    if rows:
        procs.append({"pid": head["pid"], "kind": kind, "argv": argv[-120:], "node": head.get("node"), "start": head["start"], "rows": rows})

FIELDS = ["ms", "rss", "heapUsed", "heapPhys", "external", "arrayBuffers", "v8Malloc"]
summary = {"processes": {}, "workerPeaks": {}}
for kind in sorted({p["kind"] for p in procs}):
    ps = [p for p in procs if p["kind"] == kind]
    peak = max(ps, key=lambda p: max(r[1] for r in p["rows"]))
    pr = max(peak["rows"], key=lambda r: r[1])
    summary["processes"][kind] = {"count": len(ps), "nodes": sorted({p["node"] for p in ps if p["node"]}),
                                  "peakRssProcess": dict(zip(FIELDS, pr)),
                                  "medianPeakRss": sorted(max(r[1] for r in p["rows"]) for p in ps)[len(ps) // 2]}
ws = [p for p in procs if p["kind"] == "worker"]
if ws:
    peaks = sorted(max(r[1] for r in p["rows"]) for p in ws)
    heaps = sorted(max(r[2] for r in p["rows"]) for p in ws)
    lifes = sorted(p["rows"][-1][0] for p in ws)
    q = lambda xs, f: xs[min(len(xs) - 1, int(f * len(xs)))]
    summary["workerPeaks"] = {"n": len(ws), "rssP50": q(peaks, .5), "rssP90": q(peaks, .9), "rssMax": peaks[-1],
                              "heapUsedP50": q(heaps, .5), "heapUsedMax": heaps[-1],
                              "lifetimeMsP50": q(lifes, .5), "lifetimeMsMax": lifes[-1]}

# Summed RSS over time on a 500 ms grid (each process's latest sample).
events = []
for p in procs:
    for r in p["rows"]:
        events.append((p["start"] + r[0], id(p), p, r))
events.sort(key=lambda e: e[0])
cur = {}
best = (0, None, None)
last_t = {}
for t, pid, p, r in events:
    cur[pid] = (p, r, t)
    # drop processes not sampled for 1.5 s (exited)
    total = 0
    for k, (pp, rr, tt) in list(cur.items()):
        if t - tt > 1500:
            del cur[k]
            continue
        total += rr[1]
    if total > best[0]:
        best = (total, t, {k: v for k, v in cur.items()})
if best[1]:
    at = {}
    for pp, rr, tt in best[2].values():
        a = at.setdefault(pp["kind"], {"n": 0, "rss": 0, "heapUsed": 0, "heapPhys": 0, "external": 0, "nonHeapRss": 0})
        a["n"] += 1
        a["rss"] += rr[1]
        a["heapUsed"] += rr[2]
        a["heapPhys"] += rr[3]
        a["external"] += rr[4]
        a["nonHeapRss"] += rr[1] - rr[3]
    summary["atPeakSummedRss"] = {"rssMB": best[0], "byKind": at}
print(json.dumps(summary, indent=1))
if out:
    json.dump(summary, open(out, "w"), indent=1)
