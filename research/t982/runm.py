#!/usr/bin/env python3
"""Run a command, report wall time, CPU time and peak process-tree RSS (sampled every 100 ms).

Usage: runm.py <label> <out.json> -- cmd args...
Prints one line and appends a JSON record to out.json (one per line).
"""
import json, os, subprocess, sys, time, resource

def pss_of(pid):
    try:
        with open(f'/proc/{pid}/smaps_rollup') as f:
            for line in f:
                if line.startswith('Pss:'):
                    return int(line.split()[1])
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        pass
    return 0

def tree_rss(root, want_pss=False):
    # Sum RSS (KB) of root and all descendants from /proc.
    children = {}
    rss = {}
    for pid in os.listdir('/proc'):
        if not pid.isdigit():
            continue
        try:
            with open(f'/proc/{pid}/stat') as f:
                st = f.read()
            ppid = int(st[st.rfind(')') + 2:].split()[1])
            with open(f'/proc/{pid}/status') as f:
                for line in f:
                    if line.startswith('VmRSS:'):
                        rss[int(pid)] = int(line.split()[1])
                        break
            children.setdefault(ppid, []).append(int(pid))
        except (FileNotFoundError, ProcessLookupError, IndexError, ValueError):
            pass
    total, pss, stack = 0, 0, [root]
    while stack:
        p = stack.pop()
        total += rss.get(p, 0)
        if want_pss:
            pss += pss_of(p)
        stack.extend(children.get(p, []))
    return total, pss

label, out = sys.argv[1], sys.argv[2]
cmd = sys.argv[sys.argv.index('--') + 1:]
t0 = time.monotonic()
proc = subprocess.Popen(cmd)
peak = 0
peak_pss = 0
i = 0
while proc.poll() is None:
    r, p = tree_rss(proc.pid, want_pss=(i % 3 == 0))
    peak = max(peak, r); peak_pss = max(peak_pss, p)
    i += 1
    time.sleep(0.1)
wall = time.monotonic() - t0
ru = resource.getrusage(resource.RUSAGE_CHILDREN)
rec = {'label': label, 'exit': proc.returncode, 'wall_s': round(wall, 2),
       'cpu_s': round(ru.ru_utime + ru.ru_stime, 2), 'peak_tree_rss_mb': round(peak / 1024), 'peak_tree_pss_mb': round(peak_pss / 1024),
       'max_single_rss_mb': round(ru.ru_maxrss / 1024), 'time': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
with open(out, 'a') as f:
    f.write(json.dumps(rec) + '\n')
print(json.dumps(rec))
sys.exit(proc.returncode)
