"""Run after the suites, with observe on PATH and the same installed suites."""
import csv
import json
import os
import re
import subprocess as sp
import sys
import tempfile
from collections import Counter
from pathlib import Path

here = Path(__file__).resolve().parent
root = Path(os.environ["NATIVE_DOM_REALWORLD_ROOT"])
dirs = {"preact": "preact", "directus": "directus/app", "element-web": "element-web/apps/web",
        "canvas": ".native-dom-install"}
knobs = ["RAYON_NUM_THREADS", "ROLLDOWN_WORKER_THREADS", "TOKIO_WORKER_THREADS"]
settings = {"default": (), "generic": (1, None, 1), "1": (1, 1, 1), "2": (2, 2, 2),
            "4": (4, 4, 4), "override": (3, 2, 1), "rayon": (1,), "roll": (None, 1)}
clean = {k: v for k, v in os.environ.items() if k not in knobs +
         ["RAYON_RS_NUM_CPUS", "ROLLDOWN_MAX_BLOCKING_THREADS", "NODE_OPTIONS"]}


def live(pid):
    # Capture the same process with all three macOS interfaces, between stages.
    ps = sp.check_output(["ps", "-M", str(pid)], text=True)
    with tempfile.TemporaryDirectory() as tmp:
        samples, threads = (Path(tmp) / s for s in ("p", "t"))
        sp.run(["observe", "--snapshot", str(pid)], env=dict(clean, MAC_SAMPLES=str(samples),
               MAC_THREADS=str(threads)), check=True)
        proc = next(csv.DictReader(samples.open()))
        names = Counter(row["name"] for row in csv.DictReader(threads.open()))
    return dict(ps=len(ps.splitlines())-1, threads=proc["threads"], footprint=proc["footprint"],
                rss=proc["rss"], rolldown=names["rolldown-worker"], unnamed=names[""],
                tokio=names["tokio-rt-worker"], other=sum(names.values()) - names[""] -
                names["rolldown-worker"] - names["tokio-rt-worker"])


def vmmap(pid):
    text = sp.check_output(["vmmap", "--summary", str(pid)], text=True)
    # Keep only aggregate rows, stripping ASLR addresses.
    return [re.sub(r"_0x[0-9a-f]+", "", line).rstrip() for line in text.splitlines()
            if re.match(r"^(Stack |Malloc |MALLOC ZONE|DefaultMallocZone|Physical footprint|TOTAL )", line)]


def probe(suite, side, rep, maps):
    env = dict(clean, **{k: str(v) for k, v in zip(knobs, settings[side]) if v})
    with sp.Popen(["node", here / "probe.cjs", suite], env=env, cwd=root / dirs[suite],
                  text=True, stdin=sp.PIPE, stdout=sp.PIPE) as p:
        for line in p.stdout:
            row = json.loads(line)
            assert row["pid"] == p.pid
            info = live(p.pid)
            if rep == 1 and side in ("default", "1"):
                if maps.tell():
                    maps.write("\n")
                maps.write(f'{suite} {side} {row["label"]} {p.pid}\n')
                maps.write("\n".join(vmmap(p.pid)) + "\n")
            yield dict(suite=suite, side=side, rep=rep, **row, **info)
            print("ok", file=p.stdin, flush=True)
        assert p.wait() == 0


if __name__ == "__main__":
    out = Path(sys.argv[1])
    out.mkdir(exist_ok=True)
    with (out / "probe.csv").open("w") as f, (out / "vmmap.txt").open("w") as maps:
        writer = None
        for rep in range(1, 7):
            for suite in dirs:
                sides = list(settings) if rep == 1 else ["default", "1"]
                for side in sides if rep % 2 else reversed(sides):
                    for row in probe(suite, side, rep, maps):
                        if not writer:
                            writer = csv.DictWriter(f, row.keys(), lineterminator="\n")
                            writer.writeheader()
                        writer.writerow(row)
                    f.flush()
