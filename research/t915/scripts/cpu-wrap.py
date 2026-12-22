#!/usr/bin/env python3
# Runs a command and prints its wall time and the user+sys CPU of it and all
# its waited-for descendants (RUSAGE_CHILDREN), as one JSON line on stderr and
# appended to $CPU_WRAP_OUT if set. No /usr/bin/time in the container.
import json, os, resource, subprocess, sys, time
t0 = time.monotonic()
rc = subprocess.call(sys.argv[1:])
wall = time.monotonic() - t0
ru = resource.getrusage(resource.RUSAGE_CHILDREN)
rec = {"cmd": " ".join(sys.argv[1:]), "exit": rc, "wall_s": round(wall, 2),
       "user_s": round(ru.ru_utime, 2), "sys_s": round(ru.ru_stime, 2),
       "cpu_s": round(ru.ru_utime + ru.ru_stime, 2), "maxrss_kb": ru.ru_maxrss}
line = json.dumps(rec)
print(line, file=sys.stderr)
if os.environ.get("CPU_WRAP_OUT"):
    with open(os.environ["CPU_WRAP_OUT"], "a") as f:
        f.write(line + "\n")
sys.exit(rc)
