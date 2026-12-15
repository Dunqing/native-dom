"""Summarize measured runs into a CSV table.
Usage: table.py <dir-or-prefix>...
Accept the raw data files and print CSV to stdout."""
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
COLS = [
    "name", "rc", "wall", "harness_wall", "user", "sys", "tree_cpu", "pcore_pct",
    "instructions_G", "cycles_G", "pcyc_per_s", "peak_footprint_MiB", "peak_rss_MiB",
    "peak_threads", "procs", "passed", "failed", "skipped", "foreign_max", "foreign_mean",
    "waited_s", "leak_warnings", "leak_capped", "unhandled", "bind_commit", "bind_dirty",
]


def parse_time(path):
    out = {}
    try:
        lines = open(path).read().splitlines()
    except OSError:
        return out
    if lines:
        m = re.match(r"\s*([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys", lines[0])
        if m:
            out["wall"], out["user"], out["sys"] = map(float, m.groups())
    for line in lines[1:]:
        if "maximum resident set size" in line:
            out["maxrss"] = int(line.split()[0]) / 1048576
    return out


def parse_samples(path):
    out = {}
    try:
        text = subprocess.run([sys.executable, os.path.join(HERE, "samples.py"), path[:-8]],
                              capture_output=True, text=True).stdout
    except Exception:
        return out
    m = re.search(r"(\d+) processes", text)
    if m:
        out["procs"] = int(m.group(1))
    m = re.search(r"tree CPU ([\d.]+)s, of which P-core time ([\d.]+)s \(([\d.]+)%\)", text)
    if m:
        out["tree_cpu"], out["pcore_pct"] = float(m.group(1)), float(m.group(3))
    m = re.search(r"instructions ([\d.]+)G", text)
    if m:
        out["instructions_G"] = float(m.group(1))
    m = re.search(r"cycles ([\d.]+)G", text)
    if m:
        out["cycles_G"] = float(m.group(1))
    m = re.search(r"P-core cycles per second: ([\d.]+)", text)
    if m:
        out["pcyc_per_s"] = float(m.group(1))
    m = re.search(r"peak footprint: ([\d.]+) at", text)
    if m:
        out["peak_footprint_MiB"] = float(m.group(1))
    m = re.search(r"peak rss: ([\d.]+) at", text)
    if m:
        out["peak_rss_MiB"] = float(m.group(1))
    m = re.search(r"peak threads: (\d+) at", text)
    if m:
        out["peak_threads"] = int(m.group(1))
    return out


def parse_json(path):
    out = {}
    try:
        d = json.load(open(path))
    except Exception:
        return out
    runs = d.get("runs") or d.get("results") or []
    if runs:
        r = runs[0]
        out["harness_wall"] = round(r.get("wallMs", 0) / 1000, 2)
        t = r.get("tests") or {}
        out["passed"], out["failed"], out["skipped"] = t.get("passed"), t.get("failed"), t.get("skipped")
        out["leak_warnings"] = r.get("realmLeakWarnings", "")
        out["leak_capped"] = r.get("realmLeakCapped", "")
        ue = r.get("unhandledErrors")
        out["unhandled"] = int(ue) if isinstance(ue, bool) else len(ue or [])
    nb = d.get("nativeBinding") or {}
    if nb:
        out["bind_commit"] = (nb.get("commit") or "")[:9]
        out["bind_dirty"] = nb.get("dirty")
    return out


def parse_foreign(path):
    out = {}
    try:
        vals = [int(l.split()[1]) for l in open(path) if l.strip()]
    except OSError:
        return out
    if vals:
        out["foreign_max"] = max(vals)
        out["foreign_mean"] = round(sum(vals) / len(vals))
    return out


def load(prefix):
    row = {"name": os.path.basename(prefix)}
    for p in (prefix + ".rc",):
        try:
            row["rc"] = int(open(p).read().strip())
        except OSError:
            pass
    for p in (prefix + ".waited",):
        try:
            row["waited_s"] = int(open(p).read().strip())
        except (OSError, ValueError):
            pass
    row.update(parse_time(prefix + ".time"))
    row.update(parse_samples(prefix + ".samples"))
    row.update(parse_json(prefix + ".json"))
    row.update(parse_foreign(prefix + ".foreign"))
    return row


def main():
    prefixes = []
    for arg in sys.argv[1:]:
        if os.path.isdir(arg):
            names = sorted({f.rsplit(".", 1)[0] for f in os.listdir(arg)
                            if f.endswith((".time", ".json"))})
            prefixes += [os.path.join(arg, n) for n in names]
        else:
            prefixes.append(arg)
    print(",".join(COLS))
    for p in prefixes:
        row = load(p)
        print(",".join(str(row.get(c, "")) for c in COLS))


main()
