#!/usr/bin/env python3
"""t946: rotating single bench:browser runs (native-dom mode, peak PSS on) of one project per
install, base/head/aa, one warmup round (r0) first. Writes each run's JSON report to OUT.
usage: browser-rotate.py PROJECT ROUNDS W OUT  (cwd: the monitor checkout)"""
import json, os, subprocess, sys
project, rounds, w, out = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
variants = ["base", "head", "aa"]
for r in range(rounds + 1):
    k = r % 3
    for v in variants[k:] + variants[:k]:
        f = f"{out}/browser-r{r}-{v}.json"
        e = dict(os.environ, NATIVE_DOM_REALWORLD_INSTALL=f"{w}/inst-{v}")
        p = subprocess.run(["pnpm", "-s", "bench:browser", f"--project={project}", "--mode=native-dom",
                            "--runs=1", "--memory", f"--json={f}"], env=e, capture_output=True, text=True)
        open(f"{out}/browser-r{r}-{v}.log", "w").write(p.stdout + p.stderr)
        try:
            run = json.load(open(f))["runs"][0]
            t = run.get("tests") or {}
            print(f"r{r} {v}: exit={run['exitCode']} wall={run['wallMs']/1000:.2f}s peakPss={run.get('peakPssMB')}MB "
                  f"passed={t.get('passed')}/{t.get('total')} failed={len(run.get('failedTests') or [])}", flush=True)
        except Exception as err:
            print(f"r{r} {v}: no result (exit {p.returncode}, {err})", flush=True)
