# Tally unhandled errors per run log: (mode, side) -> runs, runs with each (file, message) error.
import glob, os, re, collections
rows = collections.defaultdict(lambda: {"runs": 0, "exit1": 0, "err": collections.Counter(), "fails": 0})
for p in sorted(glob.glob("/home/user/t649/logs/*.log")):
    mode, rest = os.path.basename(p)[:-4].split("-", 1)
    side = rest.rsplit("-", 1)[0]
    t = open(p, errors="replace").read()
    r = rows[(mode, side)]; r["runs"] += 1
    m = re.search(r"run 1: exit=(\d+) passed=(\d+)/(\d+)", t)
    if m and m.group(1) != "0": r["exit1"] += 1
    if m and m.group(2) != m.group(3): r["fails"] += 1
    seen = collections.Counter()
    for blk in re.split(r"⎯+ Unhandled (?:Rejection|Error) ⎯+", t)[1:]:
        msg = blk.strip().splitlines()[0][:90]
        f = re.search(r'originated in "([^"]+)"', blk)
        f = os.path.basename(f.group(1)).split(".")[0] if f else "?"
        seen[f"{f}: {msg}"] += 1
    for k, v in seen.items(): r["err"][f"{k} (x{v})"] += 1
for (mode, side), r in sorted(rows.items()):
    errs = "; ".join(f"{k} in {n}/{r['runs']}" for k, n in sorted(r["err"].items())) or "none"
    print(f"{mode:5} {side:16} runs={r['runs']} exit!=0={r['exit1']} failing-tests-runs={r['fails']} | {errs}")
