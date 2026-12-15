"""Run a list of cases sequentially. Usage: drive.py <outdir> <case>...
case = suite:label:workers:mode:install   (workers 'default' or number, install 'control'|'proto-a'|'-')"""
import subprocess, sys, os
here = os.path.dirname(os.path.abspath(__file__))
lab = os.path.dirname(here)
out = sys.argv[1]
installs = {"control": os.path.join(lab, "suites", ".native-dom-install"), "proto-a": os.path.join(lab, "suites", ".native-dom-install-proto-a"), "-": "", "proto-c": os.path.join(lab, "suites", ".native-dom-install-proto-c"), "proto-b": os.path.join(lab, "suites", ".native-dom-install-proto-b"), "control-main": os.path.join(lab, "suites", ".native-dom-install-main"), "proto-b-main": os.path.join(lab, "suites", ".native-dom-install-proto-b-main")}
for spec in sys.argv[2:]:
    if spec.startswith("#"): continue
    parts = spec.split(":")
    suite, label, workers, mode, install = parts[:5]
    shard = parts[5] if len(parts) > 5 else ""
    r = subprocess.run(["bash", os.path.join(here, "case.sh"), suite, out, label, workers, mode, installs[install], shard])
    print("done", spec, r.returncode, flush=True)
