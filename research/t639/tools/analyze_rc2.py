# Realms that went through 2+ major GCs (seen by the worker's last release) and were never collected.
import glob, json, os, sys
d = sys.argv[1]
print("| run | realms | 2+ GCs seen | of those collected | of those never collected (retained) | retained share |")
print("|---|---|---|---|---|---|")
for run in sorted(glob.glob(f"{d}/*.recheck")):
    rel, gone = {}, set()
    for f in glob.glob(f"{run}/*.jsonl"):
        for line in open(f):
            e = json.loads(line)
            if e["ev"] == "released": rel[(e["pid"], e["id"])] = e
            elif e["ev"] == "gone": gone.add((e["pid"], e["id"]))
    lastg = {}
    for (pid, _), r in rel.items(): lastg[pid] = max(lastg.get(pid, 0), r["gcs"])
    seen = [k for k, r in rel.items() if lastg[k[0]] - r["gcs"] >= 2]
    ret = [k for k in seen if k not in gone]
    print(f"| {os.path.basename(run)[:-8]} | {len(rel)} | {len(seen)} | {len(seen)-len(ret)} | {len(ret)} | {len(ret)/max(1,len(seen)):.0%} |")
