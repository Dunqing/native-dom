#!/usr/bin/env python3
"""Run a command, report wall time, CPU time and peak process-tree RSS (sampled every 100 ms).

Usage: runm.py <label> <out.json> -- cmd args...
Prints one line and appends a JSON record to out.json (one per line).
"""
import json, os, subprocess, sys, time, resource

def tree_rss(root):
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
    total, stack = 0, [root]
    while stack:
        p = stack.pop()
        total += rss.get(p, 0)
        stack.extend(children.get(p, []))
    return total

label, out = sys.argv[1], sys.argv[2]
cmd = sys.argv[sys.argv.index('--') + 1:]
t0 = time.monotonic()
proc = subprocess.Popen(cmd)
peak = 0
while proc.poll() is None:
    peak = max(peak, tree_rss(proc.pid))
    time.sleep(0.1)
wall = time.monotonic() - t0
ru = resource.getrusage(resource.RUSAGE_CHILDREN)
rec = {'label': label, 'exit': proc.returncode, 'wall_s': round(wall, 2),
       'cpu_s': round(ru.ru_utime + ru.ru_stime, 2), 'peak_tree_rss_mb': round(peak / 1024),
       'max_single_rss_mb': round(ru.ru_maxrss / 1024), 'time': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
with open(out, 'a') as f:
    f.write(json.dumps(rec) + '\n')
print(json.dumps(rec))
sys.exit(proc.returncode)
