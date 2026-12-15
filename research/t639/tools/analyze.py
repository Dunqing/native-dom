import json, glob, os, re, sys
d = sys.argv[1]
rows = []
for j in sorted(glob.glob(f"{d}/*.json")):
    if j.endswith(".cpu.json"): continue
    name = os.path.basename(j)[:-5]
    m = re.match(r"(.+)-(base|head|aa)-(warm|r\d)$", name)
    if not m: continue
    suite, side, label = m.groups()
    r = json.load(open(j))["results"][0]
    cpu = json.load(open(f"{d}/{name}.cpu.json"))
    out = open(f"{d}/{name}-1.out", errors="replace").read()
    leaks = out.count("[NATIVE_DOM_REALM_LEAK]")
    capped = out.count("Further retained realms")
    procs = open(f"{d}/{name}.pids/procs.txt").read().splitlines()
    forks = sum(1 for p in procs if "vmForks.js" in p)
    t = r["tests"]
    rows.append(dict(suite=suite, side=side, label=label, exit=r["exitCode"], wallS=round(r["wallMs"]/1000,1),
        cpuS=round(cpu["userS"]+cpu["sysS"],1), peakPssMB=r.get("peakPssMB"), peakProcPssMB=r.get("peakProcessPssMB"),
        passed=t["passed"], failed=t["failed"], total=t["total"], leakWarnings=leaks, cappedWorkers=capped, workerForks=forks))
json.dump(rows, open(f"{d}/summary.json","w"), indent=1)
hdr = "| suite | side | run | exit | wall s | CPU s | peak PSS MB | peak proc PSS MB | passed/total | failed | leak warnings | capped workers | worker forks |"
print(hdr); print("|" + "---|"*13)
for x in sorted(rows, key=lambda x:(x["suite"], x["label"]=="warm", x["side"], x["label"])):
    print(f"| {x['suite']} | {x['side']} | {x['label']} | {x['exit']} | {x['wallS']} | {x['cpuS']} | {x['peakPssMB']} | {x['peakProcPssMB']} | {x['passed']}/{x['total']} | {x['failed']} | {x['leakWarnings']} | {x['cappedWorkers']} | {x['workerForks']} |")
