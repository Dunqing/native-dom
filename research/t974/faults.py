#!/usr/bin/env python3
"""Rotating single bench:real:raw runs of a suite per native-dom install, one DOM (native-dom).
Prints wall, the run tree's user/sys CPU (RUSAGE_CHILDREN), minor faults, and the system-wide
pgfault and thp_fault_alloc deltas (machine otherwise idle), then the harness's phase line.
usage: faults.py SUITE ROUNDS side[:KEY=VAL] ...   (install = /home/user/inst-<side>)"""
import os, re, resource, subprocess, sys, time
suite, rounds, specs = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
env = dict(os.environ, PATH="/opt/devtools/node-26.15.0/bin:" + os.environ["PATH"])
def vm():
    d = dict(l.split() for l in open("/proc/vmstat"))
    return int(d["pgfault"]), int(d.get("thp_fault_alloc", 0))
for r in range(rounds + 1):
    k = r % len(specs)
    for spec in specs[k:] + specs[:k]:
        side, _, kv = spec.partition(":")
        cmd = ["pnpm", "-s", "bench:real:raw", "--", f"--suite={suite}", "--dom=native-dom", "--runs=1", "--warmup=0"]
        if kv: cmd.append(f"--env={kv}")
        e = dict(env, NATIVE_DOM_REALWORLD_INSTALL=f"/home/user/inst-{side}")
        u0 = resource.getrusage(resource.RUSAGE_CHILDREN); f0, t0 = vm(); w0 = time.perf_counter()
        p = subprocess.run(cmd, cwd="/home/user/dunqing/monitor-native-dom", env=e, capture_output=True, text=True)
        w = time.perf_counter() - w0; u1 = resource.getrusage(resource.RUSAGE_CHILDREN); f1, t1 = vm()
        m = re.search(r"\[native-dom\] run 1: (.*)", p.stdout + p.stderr)
        print(f"r{r} {spec:26} wall={w:.2f} user={u1.ru_utime-u0.ru_utime:.1f} sys={u1.ru_stime-u0.ru_stime:.1f} "
              f"minflt={u1.ru_minflt-u0.ru_minflt} pgfault={f1-f0} thp={t1-t0} | {m.group(1) if m else 'NO RESULT'}", flush=True)
