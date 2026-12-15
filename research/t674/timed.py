import json, resource, subprocess, sys, time
out = sys.argv[1]; cmd = sys.argv[2:]
t0 = time.time(); p = subprocess.run(cmd); wall = time.time() - t0
r = resource.getrusage(resource.RUSAGE_CHILDREN)
json.dump({"cmd": cmd, "exit": p.returncode, "wallS": round(wall, 2), "userS": round(r.ru_utime, 2), "sysS": round(r.ru_stime, 2), "cpuS": round(r.ru_utime + r.ru_stime, 2), "maxRssKB": r.ru_maxrss}, open(out, "w"))
sys.exit(p.returncode)
