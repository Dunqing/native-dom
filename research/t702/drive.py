#!/usr/bin/env python3
"""t702 driver: runs one suite per variant per round, variant order shuffled each round
(seeded), one warmup round first. Each run is one bench:real invocation, as
realworld-paired.ts runs it (realm pool, per-install module cache, --no-cache, benchmark
reporter), plus --maxWorkers. CPU is the run's rusage from wait4 (all reaped descendants).
Resumable: a run whose record exists is skipped.

usage: drive.py SUITE WORKERS ROUNDS(incl. warmup) SEED OUTDIR variant=install ...
"""
import json, os, random, subprocess, sys, time
suite, workers, rounds, seed, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
variants = dict(a.split("=", 1) for a in sys.argv[6:])
MON = "/home/user/monitor-native-dom"
HOOK = os.path.join(os.path.dirname(os.path.abspath(__file__)), "forkhook.cjs")
os.makedirs(out, exist_ok=True)
checked = {}
def check(name, inst):
    p = os.path.join(out, f"checked-{name}.json")
    if os.path.exists(p): return open(p).read().strip()
    env = dict(os.environ, NATIVE_DOM_REALWORLD_INSTALL=inst)
    env.pop("NATIVE_DOM_REALWORLD_CHECKED_BINDING", None)
    r = subprocess.run(["node", "--import", "tsx", "src/realworld-install-check.ts"], cwd=MON, env=env, capture_output=True, text=True)
    if r.returncode: sys.exit(f"install check failed for {name}: {r.stdout}{r.stderr}")
    line = r.stdout.rstrip().rsplit("\n", 1)[-1]
    open(p, "w").write(line)
    return line
for n, i in variants.items(): checked[n] = check(n, i)
rng = random.Random(seed)
names = sorted(variants)
for rnd in range(rounds):
    order = names[:]; rng.shuffle(order)
    for pos, n in enumerate(order):
        rec = os.path.join(out, f"{suite}-r{rnd}-{n}.json")
        if os.path.exists(rec): continue
        inst = variants[n]
        rep = os.path.join(out, f"{suite}-r{rnd}-{n}.report.json")
        forks = os.path.join(out, f"{suite}-r{rnd}-{n}.forks")
        for f in (rep, forks):
            if os.path.exists(f): os.remove(f)
        env = dict(os.environ, NATIVE_DOM_REALWORLD_INSTALL=inst, NATIVE_DOM_REALWORLD_CHECKED_BINDING=checked[n],
                   T702_FORK_LOG=forks, NODE_OPTIONS=(os.environ.get("NODE_OPTIONS", "") + f" --require={HOOK}").strip())
        env.pop("INIT_CWD", None)
        args = ["node", "--import", "tsx", "src/realworld.ts", f"--suite={suite}", "--dom=native-dom", "--runs=1", "--warmup=0",
                f"--json={rep}", "--env=ND_COMPARE_POOL=realm",
                f"--runner-arg=--fsModuleCachePath={inst}/fs-cache/realm-{suite}-{n}",
                "--runner-arg=--no-cache", f"--runner-arg=--reporter={MON}/src/benchmark-reporter.mjs",
                f"--runner-arg=--maxWorkers={workers}"]
        logf = open(os.path.join(out, f"{suite}-r{rnd}-{n}.log"), "w")
        t0 = time.time()
        p = subprocess.Popen(args, cwd=MON, env=env, stdout=logf, stderr=subprocess.STDOUT)
        _, status, ru = os.wait4(p.pid, 0)
        el = time.time() - t0
        res = (json.load(open(rep)).get("results") or [{}])[0] if os.path.exists(rep) else {}
        fl = open(forks).read().split() if os.path.exists(forks) else []
        r = {"suite": suite, "round": rnd, "warmup": rnd == 0, "position": pos, "order": order, "variant": n,
             "exit": os.waitstatus_to_exitcode(status), "elapsedS": el, "wallMs": res.get("wallMs"),
             "cpuS": ru.ru_utime + ru.ru_stime, "maxRssKB": ru.ru_maxrss, "peakPssMB": res.get("peakPssMB"),
             "peakProcessPssMB": res.get("peakProcessPssMB"), "tests": res.get("tests"),
             "failedTests": res.get("failedTests"), "acceptedFailures": res.get("acceptedFailures"),
             "unhandledErrors": res.get("unhandledErrors"), "realmLeakWarnings": res.get("realmLeakWarnings"),
             "realmLeakCapped": res.get("realmLeakCapped"), "timeouts": res.get("timeouts"), "vmForkStarts": fl[0::2].count("vm"),
             "nodeForkStarts": fl[0::2].count("node"), "exitCode": res.get("exitCode"), "finished": time.strftime("%H:%M:%S", time.gmtime())}
        json.dump(r, open(rec, "w"), indent=1)
        print(f"r{rnd} {pos} {n}: wall {(r['wallMs'] or 0)/1000:.1f}s cpu {r['cpuS']:.0f}s pss {r['peakPssMB']} forks {r['vmForkStarts']}/{r['nodeForkStarts']} warn {r['realmLeakWarnings']} exit {r['exit']} tests {r['tests']}", flush=True)
