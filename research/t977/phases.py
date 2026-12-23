#!/usr/bin/env python3
"""t977: splits each element-web run's PSS timeline into the start (first 10% of samples) and
the rest, and compares the rest's peak between versions over same-round pairs.
usage: phases.py <artifacts dir> [suite]"""
import gzip, json, os, random, statistics as st, sys
root = sys.argv[1]; suite = sys.argv[2] if len(sys.argv) > 2 else "element-web"
random.seed(977)
def boot(v, n=4000):
    m = sorted(st.median(random.choices(v, k=len(v))) for _ in range(n)); return m[int(.025*n)], m[int(.975*n)]
runs = {}
for d in sorted(os.listdir(root)):
    if not d.startswith(f"t977-{suite}-"): continue
    m = open(f"{root}/{d}/machine.txt").read()
    if "diag: 1" in m: continue
    for r in json.load(open(f"{root}/{d}/runs.json")):
        if r["warmup"]: continue
        rows = [json.loads(l) for l in gzip.open(f"{root}/{d}/r{r['round']}-{r['side']}.timeline.jsonl.gz", "rt")]
        cut = len(rows) // 10
        start = max(x["tree"] for x in rows[:cut]) / 1024
        rest = max(x["tree"] for x in rows[cut:]) / 1024
        runs[(r["job"], r["round"], r["side"])] = (start, rest, r["peakPssMB"])
print("side  n  start-spike>rest  start median  rest median [min,max]")
for s in ("base", "base2", "head", "head2"):
    v = [x for k, x in runs.items() if k[2] == s]
    print(f"{s:5} {len(v)} {sum(a > b for a, b, _ in v):2}  {st.median(a for a,_,_ in v):7.0f}  "
          f"{st.median(b for _,b,_ in v):7.0f} [{min(b for _,b,_ in v):.0f}, {max(b for _,b,_ in v):.0f}]")
for label, a, b in (("head/base", "base", "head"), ("head2/base2", "base2", "head2"),
                    ("A/A base2/base", "base", "base2"), ("A/A head2/head", "head", "head2"),
                    ("head+head2/base+base2", None, None)):
    if a:
        v = [runs[(j, r, b)][1] / runs[(j, r, a)][1] for (j, r, s) in runs if s == a and (j, r, b) in runs]
    else:
        v = [(runs[(j, r, "head")][1] + runs[(j, r, "head2")][1]) / (runs[(j, r, "base")][1] + runs[(j, r, "base2")][1])
             for (j, r, s) in runs if s == "base"]
    lo, hi = boot(v)
    print(f"rest peak {label:22} median {st.median(v):.3f} [{lo:.3f}, {hi:.3f}] n={len(v)} above-1={sum(x>1 for x in v)}")
