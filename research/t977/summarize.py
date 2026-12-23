#!/usr/bin/env python3
"""t977: summarizes the t977 memory workflow's artifacts.
usage: summarize.py <dir holding the t977-<suite>-<job> artifact folders> [suite]
Prints, per suite: peak PSS and wall time per side, the head/base ratio over same-round pairs
with a bootstrap 95% interval, the two A/A ratios (base2/base, head2/head), and from the PSS
timelines, per side, the median of: time of the peak, thread count at the peak, the largest
process's Pss_Anon at the peak, and the PSS at 25/50/75/100% of the run."""
import gzip, json, os, random, statistics as st, sys

root = sys.argv[1]
only = sys.argv[2] if len(sys.argv) > 2 else None
random.seed(977)


def boot(values, n=4000):
    if len(values) < 2:
        return (float("nan"),) * 2
    meds = sorted(st.median(random.choices(values, k=len(values))) for _ in range(n))
    return meds[int(0.025 * n)], meds[int(0.975 * n)]


def timeline(path):
    rows = [json.loads(line) for line in gzip.open(path, "rt")]
    if not rows:
        return None
    peak = max(rows, key=lambda r: r["tree"])
    end = rows[-1]["t"] or 1
    big = max(peak["p"], key=lambda p: p[2]) if peak["p"] else None
    at = lambda q: max((r["tree"] for r in rows if r["t"] <= q * end), default=0) / 1024
    return {
        "peakAt": peak["t"] / end,
        "threads": sum(p[5] for p in peak["p"]),
        "procs": len(peak["p"]),
        "anonMB": (big[3] / 1024) if big else None,
        "q": [round(at(q)) for q in (0.25, 0.5, 0.75, 1.0)],
    }


suites = {}
for d in sorted(os.listdir(root)):
    runs = os.path.join(root, d, "runs.json")
    if not d.startswith("t977-") or not os.path.exists(runs):
        continue
    suite = d[len("t977-"):].rsplit("-", 1)[0]
    if only and suite != only:
        continue
    machine = open(os.path.join(root, d, "machine.txt")).read()
    cpu = next((l for l in machine.splitlines() if l.startswith("cpu:")), "")
    diag = "diag: 1" in machine
    for r in json.load(open(runs)):
        r["diag"] = diag
        r["cpu"] = cpu
        tl = os.path.join(root, d, f"r{r['round']}-{r['side']}.timeline.jsonl.gz")
        r["tl"] = timeline(tl) if os.path.exists(tl) else None
        suites.setdefault(suite, []).append(r)

for suite, rows in suites.items():
    ok = [r for r in rows if not r["warmup"] and r.get("exitCode") == 0 and not r.get("failed") and not r["diag"]]
    bad = [r for r in rows if not r["warmup"] and not r["diag"] and r not in ok]
    print(f"== {suite}: {len(ok)} measured runs, {len(bad)} invalid, cpus {sorted({r['cpu'] for r in rows})}")
    by = {}
    for r in ok:
        by.setdefault(r["side"], []).append(r)
    for side in ("base", "base2", "head", "head2"):
        rs = by.get(side, [])
        if not rs:
            continue
        pss = [r["peakPssMB"] for r in rs]
        wall = [r["wallMs"] / 1000 for r in rs]
        print(f"  {side:5} n={len(rs):2} peak PSS median {st.median(pss):7.1f} MB "
              f"[min {min(pss):.0f}, max {max(pss):.0f}]  wall median {st.median(wall):6.1f} s")
    key = {(r["job"], r["round"], r["side"]): r for r in ok}

    def ratios(a, b, field):
        out = []
        for (job, rnd, side), r in key.items():
            if side == a and (job, rnd, b) in key:
                out.append(key[(job, rnd, b)][field] / r[field])
        return out

    for label, a, b in (("head/base", "base", "head"), ("head2/base2", "base2", "head2"),
                        ("A/A base2/base", "base", "base2"), ("A/A head2/head", "head", "head2")):
        for field in ("peakPssMB", "wallMs"):
            v = ratios(a, b, field)
            if v:
                lo, hi = boot(v)
                above = sum(x > 1 for x in v)
                print(f"  {label:15} {field:9} median {st.median(v):.3f} [{lo:.3f}, {hi:.3f}] n={len(v)} above-1={above}")
    print("  timelines (medians): side peakAt threads procs largest-proc-Pss_Anon PSS@25/50/75/100%")
    for side in ("base", "base2", "head", "head2"):
        tls = [r["tl"] for r in by.get(side, []) if r["tl"]]
        if not tls:
            continue
        q = [round(st.median(t["q"][i] for t in tls)) for i in range(4)]
        print(f"    {side:5} {st.median(t['peakAt'] for t in tls):.2f} {st.median(t['threads'] for t in tls):5.0f} "
              f"{st.median(t['procs'] for t in tls):3.0f} {st.median(t['anonMB'] for t in tls):7.0f} {q}")
    print("  per run: job round side peakPSS wall peakAt threads")
    for r in sorted(ok + bad, key=lambda r: (r["job"], r["round"], r["side"])):
        t = r["tl"] or {}
        print(f"    {r['job']} {r['round']} {r['side']:5} {r.get('peakPssMB')} {round((r.get('wallMs') or 0)/1000)} "
              f"{t.get('peakAt', 0):.2f} {t.get('threads')} exit={r.get('exitCode')} failed={r.get('failed')}")
