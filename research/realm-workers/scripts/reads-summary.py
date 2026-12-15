"""Summarize readprobe.cjs output. usage: reads-summary.py <prefix>.reads ..."""
import glob
import json
import statistics
import sys

MIB = 2**20


def pct(part, whole):
    return f"{100 * part / whole:.0f}%" if whole else "-"


for directory in sys.argv[1:]:
    files = []
    exits = []
    for path in glob.glob(directory + "/*.jsonl"):
        for line in open(path):
            record = json.loads(line)
            (files if record["event"] == "file" else exits).append(record)
    print(f"{directory}: forks {len(exits)}, files {len(files)}")
    if not files:
        continue
    for kind in ("cache", "other"):
        total = {key: sum(e["total"][kind][key] for e in exits) for key in exits[0]["total"][kind]}
        unique_files = sum(e["unique"][kind][0] for e in exits)
        unique_bytes = sum(e["unique"][kind][1] for e in exits)
        per_file = sorted(f[kind]["bytes"] / MIB for f in files)
        reads = sorted(f[kind]["reads"] for f in files)
        print(
            f"  {kind:5} reads {total['reads']} ({total['bytes'] / MIB:.0f} MiB, {total['ms'] / 1000:.2f} s);"
            f" repeats {total['repeatReads']} ({pct(total['repeatReads'], total['reads'])},"
            f" {total['repeatBytes'] / MIB:.0f} MiB {pct(total['repeatBytes'], total['bytes'])},"
            f" {total['repeatMs'] / 1000:.2f} s)"
        )
        print(
            f"        per test file: median {statistics.median(per_file):.1f} MiB / {statistics.median(reads):.0f} reads,"
            f" p90 {per_file[int(len(per_file) * 0.9)]:.1f} MiB, max {per_file[-1]:.1f} MiB;"
            f" per fork: {unique_files / len(exits):.0f} distinct files, {unique_bytes / len(exits) / MIB:.1f} MiB distinct"
        )
