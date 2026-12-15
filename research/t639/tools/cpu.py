# Runs a command and appends its tree's CPU (user+sys of reaped descendants) and wall to a file.
import json, resource, subprocess, sys, time
out = sys.argv[1]
t = time.time()
rc = subprocess.run(sys.argv[2:]).returncode
r = resource.getrusage(resource.RUSAGE_CHILDREN)
json.dump({"rc": rc, "wallS": time.time() - t, "userS": r.ru_utime, "sysS": r.ru_stime, "maxRssKB": r.ru_maxrss}, open(out, "w"))
sys.exit(rc)
