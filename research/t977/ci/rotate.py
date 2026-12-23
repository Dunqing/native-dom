#!/usr/bin/env python3
"""t977: interleaved single bench:real runs of one Vitest suite on four installs: base and base2
(two installs of v0.0.14), head and head2 (two installs of 57f33da), so each version has its
own A/A control. Runs each install once per round with the same arguments bench:real:paired
uses (native-dom, project pool, the install's own module cache), rotating the order by round
and job. With WARMUP=1 round 0 is a warmup. Per run it keeps the JSON report, the log and the
patched sampler's PSS timeline; with DIAG=1 also each Node thread's heap log (heaplog.cjs).
usage: rotate.py SUITE ROUNDS JOB W OUT   (cwd: the monitor checkout)"""
import glob, gzip, json, os, shutil, subprocess, sys

suite, rounds, job, w, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4], sys.argv[5]
warmup = os.environ.get("WARMUP", "1") == "1"
diag = os.environ.get("DIAG") == "1"
here = os.path.dirname(os.path.abspath(__file__))
monitor = os.getcwd()
sides = ["base", "head", "base2", "head2"]
timeline = "/tmp/t977-timeline"
results = []
for r in range(rounds + (1 if warmup else 0)):
    k = (r + job) % len(sides)
    for side in sides[k:] + sides[:k]:
        inst = f"{w}/inst-{side}"
        name = f"r{r}-{side}"
        report = f"{out}/{name}.json"
        shutil.rmtree(timeline, ignore_errors=True)
        env = dict(os.environ, NATIVE_DOM_REALWORLD_INSTALL=inst)
        env.pop("INIT_CWD", None)
        heaplog = f"{w}/heaplog-{name}"
        if diag:
            env["NODE_OPTIONS"] = f"--require={here}/heaplog.cjs"
            env["T977_HEAPLOG_DIR"] = heaplog
        p = subprocess.run(
            ["node", "--import", "tsx", "src/realworld.ts", f"--suite={suite}", "--dom=native-dom",
             "--runs=1", "--warmup=0", f"--json={report}",
             f"--runner-arg=--fsModuleCachePath={inst}/fs-cache/{suite}-{side}",
             "--runner-arg=--no-cache",
             f"--runner-arg=--reporter={monitor}/src/benchmark-reporter.mjs"],
            env=env, capture_output=True, text=True)
        open(f"{out}/{name}.log", "w").write(p.stdout + p.stderr)
        for f in glob.glob(f"{timeline}/*.jsonl"):
            with open(f, "rb") as src, gzip.open(f"{out}/{name}.timeline.jsonl.gz", "wb") as dst:
                shutil.copyfileobj(src, dst)
        if diag:
            with gzip.open(f"{out}/{name}.heaplog.jsonl.gz", "wb") as dst:
                for f in sorted(glob.glob(f"{heaplog}/*.jsonl")):
                    with open(f, "rb") as src:
                        shutil.copyfileobj(src, dst)
            shutil.rmtree(heaplog, ignore_errors=True)
        row = {"job": job, "round": r, "warmup": warmup and r == 0, "side": side, "exit": p.returncode}
        try:
            res = json.load(open(report))["results"][0]
            t = res.get("tests") or {}
            row.update(exitCode=res.get("exitCode"), wallMs=res.get("wallMs"), peakPssMB=res.get("peakPssMB"),
                       peakProcessPssMB=res.get("peakProcessPssMB"), passed=t.get("passed"),
                       total=t.get("total"), failed=t.get("failed"))
        except Exception as err:
            row["error"] = str(err)
        results.append(row)
        print(json.dumps(row), flush=True)
        json.dump(results, open(f"{out}/runs.json", "w"), indent=1)
