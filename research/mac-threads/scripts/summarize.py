"""Export reproducible measurements, leaving local paths and test output in scratch."""
import csv
import io
import json
import re
import sys
import tarfile
from collections import Counter, defaultdict
from pathlib import Path

mib = 2**20
root = Path(sys.argv[1])
out = Path(sys.argv[2])
out.mkdir(exist_ok=True)
runs, inventory = [], []
files = {}
identity = {}
workloads = {}


def add(name, data):
    files[name] = data if isinstance(data, bytes) else data.encode()


def save(rows, name):
    with (out / name).open("w") as f:
        writer = csv.DictWriter(f, rows[0].keys(), lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def diagnostic(stem, samples, main):
    dlls = defaultdict(list)
    for pid, _, lib in csv.reader((root / (stem+".loads")).open()):
        dlls[pid].append(lib)
    counts = defaultdict(Counter)
    cpu = defaultdict(dict)
    for ms, pid, tid, name, user, system, _ in rows(stem, "threads"):
        key = (ms, pid)
        counts[key][name] += 1
        # libproc numbers are cumulative ns. Use last observation for each
        # pthread, restarting its counter on reuse of the pthread address.
        t = (pid, name, tid)
        v = int(user)+int(system)
        acc, prev = cpu[pid].get(t, (0, 0))
        cpu[pid][t] = (acc + (v-prev if v >= prev else v), v)
    procs = defaultdict(list)
    for ms, pid, parent, name, phys, rss, n, running, csw in samples:
        procs[pid].append((int(ms), int(n), int(phys), counts[ms, pid], name))
    assert set(dlls) <= set(procs)
    for pid, p in procs.items():
        libs = dlls[pid]
        rd = sum(s.startswith("rolldown-binding") for s in libs)
        def threads(name):
            return max(x[3][name] for x in p)
        def milliseconds(name):
            return round(sum(x[0] for k, x in cpu[pid].items() if k[1] == name)/1e6, 3)
        role = "main" if pid == main else "fork" if "start" in libs else p[0][-1]
        ps = next((s[3:] for s in libs if s.startswith("ps-")), "")
        # These diagnostics loaded one global Rayon pool in the CLI, even
        # when Directus required a second binding late in the cold run.
        limited = stem.endswith(".diag-1")
        rayon = (1 if limited else 16) if rd else 0
        schedulers = rd * (1 if limited else 24)
        assert threads("") >= rayon and threads("rolldown-worker") >= schedulers
        inventory.append(dict(run=stem, pid=pid, role=role, first_ms=p[0][0],
            last_ms=p[-1][0], peak_threads=max(x[1] for x in p), ps_at_load=ps,
            peak_MiB=round(max(x[2] for x in p)/mib, 2), rolldown_loads=rd,
            bindings=" ".join(s[8:] for s in libs if s.startswith("version-")),
            translations=int("translations" in libs),
            skia=int(any(s.startswith("skia.") for s in libs)),
            rayon_inferred=rayon, rd_scheduler_inferred=schedulers,
            rd_named_peak=threads("rolldown-worker"), unnamed_peak=threads(""),
            canvas_tokio_peak=threads("tokio-rt-worker"), node_workers_peak=threads("WorkerThread"),
            rd_named_cpu_ms=milliseconds("rolldown-worker"), unnamed_cpu_ms=milliseconds(""),
            canvas_tokio_cpu_ms=milliseconds("tokio-rt-worker")))


def rows(stem, ext):
    source = root / (stem+"."+ext)
    with source.open() as f:
        it = csv.reader(f)
        next(it)
        yield from it


def read_run(path):
    stem = path.stem
    suite = stem.split(".")[0]
    report = json.loads(path.read_text())
    binding = report["nativeBinding"]
    assert binding["profile"] == "release" and not binding["dirty"]
    assert report["checkouts"][suite]["pinned"]
    for key, value in (("native-dom", binding["commit"]), (suite,report["checkouts"][suite]["commit"])):
        assert identity.setdefault(key, value) == value
    r, = report.get("results", report.get("runs"))
    workload = r["workload"]
    assert workload["domPools"] == ["native-dom-vm-forks"] and workload["domIsolate"] == [False]
    assert workload["count"] == r["tests"]["total"]
    digest = workload["digest"]
    record = dict(tests=r["tests"], workload=workload, failed=sorted(r.get("failedTests", [])),
                  accepted=sorted(r.get("acceptedFailures", [])))
    assert workloads.setdefault(digest, record) == record
    for suffix in ("samples", "time", "threads", "loads", "start", "exclude"):
        f = root / (stem + "." + suffix)
        if f.exists():
            add(f.name, f.read_bytes())
    if (root / (stem+".threads")).exists():
        resolved = re.findall(r"^\[resolved\] (.*)$", (root / (stem+".stdout")).read_text(), re.M)
        add(stem+".config", "\n".join(resolved)+"\n")
    time = (root / (stem+".time")).read_text()
    wall, user, syscpu = map(float,re.search(r"([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys", time).groups())
    samples = list(rows(stem, "samples"))
    main = samples[0][1]
    footprint, rss, threads, running = (Counter() for _ in range(4))
    proc = defaultdict(dict)
    for ms, pid, parent, name, phys, resident, n, runnable, csw in samples:
        footprint[ms] += int(phys)
        rss[ms] += int(resident)
        threads[ms] += int(n)
        running[ms] += int(runnable)
        proc[pid][ms] = (int(phys), int(n))
    peak = max(footprint, key=footprint.get)
    biggest, pid = max((max(x[0] for x in v.values()), p) for p,v in proc.items() if p != main)
    assert len(footprint) > 10
    if (root / (stem+".threads")).exists():
        diagnostic(stem, samples, main)
    start = root / (stem+".start")
    idle = root / (stem+".idle")
    group = ("diagnostic" if ".diag" in stem else
             "excluded" if (root / (stem+".exclude")).exists() else
             "followup" if re.search(r"\.(clean|extra|idle)",stem) else "matrix")
    builds = re.findall(r"\b(rustc|cargo|clang)\b", idle.read_text()) if idle.exists() else []
    runs.append(dict(run=stem, group=group, start_utc=start.read_text().strip() if start.exists() else "",
        wall_s=wall, user_s=user, sys_s=syscpu, cpu_s=round(user+syscpu,2),
        tree_MiB=round(footprint[peak]/mib,2), peak_ms=peak,
        main_at_peak_MiB=round(proc[main][peak][0]/mib,2),
        largest_child_MiB=round(biggest/mib,2), largest_pid=pid,
        peak_rss_sum_MiB=round(max(rss.values())/mib,2),
        time_maxrss_bytes=re.search(r"(\d+)\s+maximum resident set size",time)[1],
        switches=re.search(r"(\d+)\s+involuntary context switches",time)[1],
        samples=len(footprint), pids=len(proc), peak_threads=max(threads.values()),
        main_peak_threads=max(x[1] for x in proc[main].values()),
        peak_running=max(running.values()), mean_running=round(sum(running.values())/len(running),2),
        top_background_pct=float(idle.read_text().splitlines()[1].split()[0]) if idle.exists() else "",
        build_in_top_ten=" ".join(sorted(set(builds))),
        passed=r["tests"]["passed"], failed=r["tests"]["failed"], exit=r["exitCode"],
        errors=r.get("unhandledErrors", ""), digest=digest, transform_ms=r.get("transformMs",""),
        environment_ms=r.get("environmentMs",""), tests_ms=r.get("testsMs","")))


for path in sorted(root.glob("*.json")):
    read_run(path)
save(runs, "runs.csv")
save(inventory, "processes.csv")
add("checks.json", json.dumps(dict(commits=identity, outcomes=workloads), indent=2))
with tarfile.open(out / "traces.tar.xz","w:xz",preset=3) as tar:
    for name, data in files.items():
        entry = tarfile.TarInfo(name)
        entry.size = len(data)
        tar.addfile(entry, io.BytesIO(data))
