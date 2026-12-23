#!/usr/bin/env python3
"""Rotating single bench:real:raw runs of one suite per native-dom install (native-dom only).
Each line: wall, the run tree's user/sys CPU and minor faults (RUSAGE_CHILDREN), the system-wide
pgfault and thp_fault_alloc deltas, then the harness's phase line.
usage: rotate.py SUITE ROUNDS side[:KEY=VAL] ...
env: MONITOR (monitor-native-dom checkout), INSTALLS (dir holding inst-<side>)"""
import os, re, resource, subprocess, sys, time
suite, rounds, specs = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
monitor, installs = os.environ["MONITOR"], os.environ["INSTALLS"]
def vm():
    d = dict(l.split() for l in open("/proc/vmstat"))
    return int(d["pgfault"]), int(d.get("thp_fault_alloc", 0))
for r in range(rounds + 1):  # r0 warms each side
    k = r % len(specs)
    for spec in specs[k:] + specs[:k]:
        side, _, kv = spec.partition(":")
        cmd = ["pnpm", "-s", "bench:real:raw", "--", f"--suite={suite}", "--dom=native-dom", "--runs=1", "--warmup=0"]
        if kv: cmd.append(f"--env={kv}")
        e = dict(os.environ, NATIVE_DOM_REALWORLD_INSTALL=f"{installs}/inst-{side}")
        u0 = resource.getrusage(resource.RUSAGE_CHILDREN); f0, t0 = vm(); w0 = time.perf_counter()
        p = subprocess.run(cmd, cwd=monitor, env=e, capture_output=True, text=True)
        w = time.perf_counter() - w0; u1 = resource.getrusage(resource.RUSAGE_CHILDREN); f1, t1 = vm()
        m = re.search(r"\[native-dom\] run 1: (.*)", p.stdout + p.stderr)
        if not m: sys.stderr.write((p.stdout + p.stderr)[-3000:])
        print(f"r{r} {spec:26} wall={w:.2f} user={u1.ru_utime-u0.ru_utime:.1f} sys={u1.ru_stime-u0.ru_stime:.1f} "
              f"minflt={u1.ru_minflt-u0.ru_minflt} pgfault={f1-f0} thp={t1-t0} | {m.group(1) if m else 'NO RESULT'}", flush=True)
