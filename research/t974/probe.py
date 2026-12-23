#!/usr/bin/env python3
"""Interleaved wall-time probe: Vitest forks pool, N trivial native-dom test files.
usage: probe.py ROUNDS side[:ENV=VAL,...] ...   (side = dir under /home/user/probe)"""
import os, re, subprocess, sys, time, json, statistics
rounds = int(sys.argv[1]); specs = sys.argv[2:]
pool = os.environ.get("PROBE_POOL", "forks")
node = "/opt/devtools/node-26.15.0/bin/node"
res = {s: [] for s in specs}
for r in range(rounds + 1):  # round 0 is warmup
    order = specs[r % len(specs):] + specs[:r % len(specs)]
    for spec in order:
        side, _, envs = spec.partition(":")
        d = f"/home/user/probe/{side}"
        env = dict(os.environ, PROBE_ENV=f"{d}/node_modules/@native-dom/vitest/dist/index.js")
        for kv in filter(None, envs.split(",")):
            k, v = kv.split("=", 1); env[k] = v
        t = time.perf_counter()
        p = subprocess.run([node, "node_modules/vitest/vitest.mjs", "run", f"--pool={pool}"], cwd=d, env=env, capture_output=True, text=True)
        wall = time.perf_counter() - t
        out = p.stdout + p.stderr
        if p.returncode != 0 or "48 passed" not in out:
            print(out[-2000:]); sys.exit(1)
        envs_s = re.search(r"environment ([\d.]+)(m?s)", out)
        if r: res[spec].append(wall)
        print(f"r{r} {spec:30} wall={wall:.3f}", flush=True)
print(json.dumps({s: {"median": statistics.median(v), "min": min(v), "n": len(v), "all": [round(x, 3) for x in v]} for s, v in res.items()}, indent=1))
