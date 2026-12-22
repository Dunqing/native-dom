# t860: per-suite medians and paired differences of wall and tree peak PSS from bench:real:paired JSON.
import json, sys, statistics as st
d = json.load(open(sys.argv[1]))
runs = [r for r in d["runs"] if not r.get("warmup")]
for suite in sorted({r["suite"] for r in runs}):
    by = {}
    for r in runs:
        if r["suite"] == suite: by.setdefault(r["round"], {})[r["variant"]] = r
    rounds = [v for v in by.values() if {"base", "head", "aa"} <= v.keys()]
    passed = {(v, r[v]["passed"]) for r in rounds for v in r}
    print(f"{suite}: {len(rounds)} rounds, passed {sorted({p for _, p in passed})}, exit codes {sorted({r[v]['exitCode'] for r in rounds for v in r})}")
    for key, unit in (("wallMs", "s"), ("peakPssMB", "MB"), ("anonHugePagesAtPeakPssMB", "MB")):
        val = lambda r, v: r[v][key] / (1000 if unit == "s" else 1)
        med = {v: st.median(val(r, v) for r in rounds) for v in ("base", "head", "aa")}
        rng = {v: (min(val(r, v) for r in rounds), max(val(r, v) for r in rounds)) for v in ("base", "head", "aa")}
        hb = [val(r, "head") - val(r, "base") for r in rounds]
        ab = [val(r, "aa") - val(r, "base") for r in rounds]
        ha = [val(r, "aa") - val(r, "head") for r in rounds]
        pct = lambda xs, ref: 100 * st.median(xs) / med[ref]
        print(f"  {key}: base {med['base']:.1f} ({rng['base'][0]:.1f}-{rng['base'][1]:.1f}) head {med['head']:.1f} ({rng['head'][0]:.1f}-{rng['head'][1]:.1f}) aa {med['aa']:.1f} ({rng['aa'][0]:.1f}-{rng['aa'][1]:.1f}) {unit}")
        print(f"    paired head-base median {st.median(hb):+.1f} {unit} ({pct(hb,'base'):+.1f}%) range [{min(hb):+.1f}, {max(hb):+.1f}], head<base in {sum(x<0 for x in hb)}/{len(hb)}; A/A (aa-head) median {st.median(ha):+.1f} ({pct(ha,'head'):+.1f}%) range [{min(ha):+.1f}, {max(ha):+.1f}]")
