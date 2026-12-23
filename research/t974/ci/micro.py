#!/usr/bin/env python3
"""Interleaved fresh processes of micro.mjs per mode, wall time of each process too.
usage: micro.py ROUNDS SCRIPT [modes...]"""
import json, subprocess, sys, time, statistics as st, collections, os
rounds, script = int(sys.argv[1]), sys.argv[2]
modes = sys.argv[3:] or ["none", "module", "memory", "digest"]
here = os.path.dirname(os.path.abspath(__file__))
res = collections.defaultdict(lambda: collections.defaultdict(list))
for r in range(rounds):
    for m in modes[r % len(modes):] + modes[:r % len(modes)]:
        t = time.perf_counter()
        out = subprocess.run(["node", f"{here}/micro.mjs", m, script], capture_output=True, text=True, check=True).stdout
        w = (time.perf_counter() - t) * 1000
        d = json.loads(out); d["proc"] = w
        for k, v in d.items():
            if k not in ("mode", "acc"): res[m][k].append(v)
keys = ["proc", "setup", "compile", "json", "alloc", "hot"]
print(f"{'mode':8} " + " ".join(f"{k:>8}" for k in keys) + "   (median ms)")
for m in modes:
    print(f"{m:8} " + " ".join(f"{st.median(res[m][k]):8.2f}" for k in keys))
