"""Print the comparison tables from exported runs.csv, without the raw trace archive."""
import csv
import json
import sys
from pathlib import Path
from statistics import mean

directory = Path(sys.argv[1])
runs = {row['run']: row for row in csv.DictReader((directory / "runs.csv").open())}
env = json.loads((directory / "environment.json").read_text())
sides = {"default": "Default", "aa": "Default (A/A)", "1": "1/1", "2": "2/2",
         "4": "4/4", "half": "Half workers"}
metrics = {"wall_s": 2, "cpu_s": 2, "tree_MiB": 0, "peak_threads": 0}

for suite, versions in env["suites"].items():
    matrix = [runs[f"{suite}.{rnd}.{side}"] for rnd in [1, 2] for side in sides]
    digests = {r["digest"] for r in matrix}
    print(f'### {suite} `{versions["commit"][:10]}`\n')
    print(" · ".join(f'{key.title()} {v}' for key, v in versions.items() if key != "commit"))
    print("\n| Setting | Wall s | CPU s | Peak MiB | Peak threads |")
    print("| --- | ---: | ---: | ---: | ---: |")
    for side, label in sides.items():
        rows = [runs[f"{suite}.{rnd}.{side}"] for rnd in [1, 2]]
        cells = [" / ".join(f"{float(r[k]):.{places}f}" for r in rows) for k, places in metrics.items()]
        print("| " + " | ".join([label] + cells) + " |")
    print()
    if len(digests) > 1:
        print(f"Check {len(digests)} different outcome hashes.", file=sys.stderr)
    for side in sides:
        def delta(k, rnd):
            base = float(runs[f"{suite}.{rnd}.default"][k])
            value = float(runs[f"{suite}.{rnd}.{side}"][k])
            return 100*(value/base-1)
        changes = [f"{mean(delta(k, rnd) for rnd in (1,2)):+.1f}%" for k in metrics]
        print(suite, side, *changes, file=sys.stderr)
