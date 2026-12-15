"""Summarize probe.cjs JSONL records for a run directory (prefix.probe).
Usage: probe-summary.py <prefix.probe> [--per-fork]
Prints fleet totals and per-fork medians for RSS, used heap, native contexts,
code, GC counts and times, and CPU."""
import json
import os
import statistics as st
import sys

d = sys.argv[1]
per = "--per-fork" in sys.argv
forks = {}
for name in sorted(os.listdir(d)):
    if not name.endswith(".jsonl"):
        continue
    recs = [json.loads(l) for l in open(os.path.join(d, name)) if l.strip()]
    for r in recs:
        if r.get("role") != "worker" and r.get("event") == "exit":
            continue
        forks.setdefault(r["pid"], []).append(r)

rows = []
for pid, recs in sorted(forks.items()):
    recs.sort(key=lambda r: r["t"])
    ends = [r for r in recs if r["event"] == "file-end"]
    if not ends:
        continue
    last = ends[-1]
    ex = next((r for r in recs if r["event"] == "exit"), last)
    gc = ex["gc"]
    rows.append(dict(
        pid=pid, files=len(ends),
        rss=last["mem"][0] / 1048576, used=last["mem"][2] / 1048576,
        phys=last["heap"][2] / 1048576, ctx=last["heap"][5],
        code=last["code"][0] / 1048576, bytecode=last["code"][1] / 1048576,
        malloc=last["heap"][3] / 1048576,
        maxrss=max(r["mem"][0] for r in ends) / 1048576,
        maxused=max(r["mem"][2] for r in ends) / 1048576,
        maxctx=max(r["heap"][5] for r in ends),
        cpu=(ex["cpu"][0] + ex["cpu"][1]) / 1e6,
        minor=gc["minor"][0],
        minor_avg_ms=gc["minor"][1], major=gc["major"][0], major_avg_ms=gc["major"][1],
    ))


def q(key, f=st.median):
    return f(r[key] for r in rows)


print(f"{d}: {len(rows)} forks, {sum(r['files'] for r in rows)} files/realm runs")
print(f" files/fork median {q('files'):.1f} range {q('files', min)}-{q('files', max)}")
print(f" last file-end RSS MiB median {q('rss'):.0f} max {q('rss', max):.0f}; used median {q('used'):.0f} max {q('used', max):.0f}; "
      f"native contexts median {q('ctx'):.0f} max {q('ctx', max)}")
print(f" max file-end RSS MiB median {q('maxrss'):.0f} max {q('maxrss', max):.0f}; max used median {q('maxused'):.0f}; max ctx median {q('maxctx'):.0f} max {q('maxctx', max)}")
print(f" last code {q('code'):.1f} MiB + bytecode {q('bytecode'):.1f} MiB; malloced {q('malloc'):.1f} MiB")
maj = sum(r['major_avg_ms'] for r in rows) / 1000
mino = sum(r['minor_avg_ms'] for r in rows) / 1000
print(f" GC major count {q('major', sum)} (per fork median {q('major'):.0f}, total {maj:.1f} s); "
      f"minor {q('minor', sum)} (per fork median {q('minor'):.0f}, total {mino:.1f} s)")
print(f" fork CPU sum {q('cpu', sum):.1f} s, median {q('cpu'):.2f} s")
if per:
    for r in sorted(rows, key=lambda r: r["pid"]):
        print("  {pid} files={files} lastRSS={rss:.0f} used={used:.0f} ctx={ctx} maxRSS={maxrss:.0f} major={major} minor={minor} cpu={cpu:.2f}".format(**r))
