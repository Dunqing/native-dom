# Summarizes t639 recheck logs: per run, realms released, how late each was collected, and
# what happened to warned realms (collected later vs alive until the worker exited).
import glob, json, os, statistics, sys
d = sys.argv[1]
print("| run | realms | collected | alive at worker exit | of those, 3+ files old | warned | warned then collected | warned, never collected | median files to collect | p90 files | median GCs | p90 GCs |")
print("|" + "---|" * 12)
for run in sorted(glob.glob(f"{d}/*.recheck")):
    rel, gone, warns = {}, {}, []
    for f in glob.glob(f"{run}/*.jsonl"):
        for line in open(f):
            try: e = json.loads(line)
            except Exception: continue
            k = (e["pid"], e.get("id"))
            if e["ev"] == "released": rel[k] = e
            elif e["ev"] == "gone": gone[k] = e
            elif e["ev"] == "warn": warns.append(e)
    goneByFile = {}
    for (pid, _), g in gone.items(): goneByFile.setdefault((pid, g.get("file")), []).append(g)
    wc = sum(1 for w in warns if goneByFile.get((w["pid"], w.get("file"))))
    fa = sorted(g["filesAfter"] for g in gone.values()); ga = sorted(g["gcsAfter"] for g in gone.values())
    last = {}
    for (pid, _), r in rel.items(): last[pid] = max(last.get(pid, 0), r["files"])
    old = sum(1 for k, r in rel.items() if k not in gone and last[k[0]] - r["files"] >= 3)
    p = lambda xs, q: xs[min(len(xs) - 1, int(q * len(xs)))] if xs else "-"
    print(f"| {os.path.basename(run)[:-8]} | {len(rel)} | {len(gone)} | {len(rel) - len(gone)} | {old} | {len(warns)} | {wc} | {len(warns) - wc} | {p(fa, .5)} | {p(fa, .9)} | {p(ga, .5)} | {p(ga, .9)} |")
