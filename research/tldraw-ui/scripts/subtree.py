#!/usr/bin/env python3
"""Time below a frame, by callee path (outermost match), across a directory of CPU profiles.

usage: subtree.py <profile dir> <functionName> <url substring> <1-based line or 0> [depth] [--run-only]
Prints the sum of samples under the frame and the top callee paths to `depth` frames below it.
"""
import json, os, sys
from collections import Counter

SETUP = {"setupBaseEnvironment", "loadEnvironment"}
RUNNER = {"runBaseTests", "startTests", "collectTests", "runFiles", "runSuite", "runTest", "callSuiteHook"}


def label(cf):
    url = cf["url"]
    tail = url.rsplit("/", 1)[-1] if url else ""
    return f"{cf['functionName'] or '(anon)'}{' ' + tail + ':' + str(cf['lineNumber'] + 1) if url else ''}"


d, fn, urlsub, line = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
depth = int(sys.argv[5]) if len(sys.argv) > 5 and not sys.argv[5].startswith("--") else 3
run_only = "--run-only" in sys.argv
paths, total, files = Counter(), 0.0, 0
for f in sorted(os.listdir(d)):
    if not f.endswith(".cpuprofile"):
        continue
    p = json.load(open(os.path.join(d, f)))
    nodes = {n["id"]: n for n in p["nodes"]}
    parent = {c: n["id"] for n in p["nodes"] for c in n.get("children", [])}
    match = lambda cf: cf["functionName"] == fn and urlsub in cf["url"] and (line == 0 or cf["lineNumber"] + 1 == line)
    cache = {}
    in_setup = True
    hit = False
    for i, s in enumerate(p["samples"]):
        ms = (p["timeDeltas"][i + 1] if i + 1 < len(p["timeDeltas"]) else 0) / 1000
        if s not in cache:
            st, cur = [], s
            while cur is not None:
                st.append(nodes[cur]["callFrame"])
                cur = parent.get(cur)
            st.reverse()
            setup = any("vitest" in c["url"] and c["functionName"] in SETUP for c in st)
            runner = any("vitest" in c["url"] and c["functionName"] in RUNNER for c in st)
            idx = next((k for k, c in enumerate(st) if match(c)), None)
            cache[s] = (setup, runner, idx, st)
        setup, runner, idx, st = cache[s]
        if setup:
            in_setup = True
        elif runner:
            in_setup = False
        if idx is None or (run_only and in_setup) or st[-1]["functionName"] == "(idle)":
            continue
        hit = True
        total += ms
        paths[" > ".join(label(c) for c in st[idx + 1: idx + 1 + depth]) or "(self)"] += ms
    files += hit
print(f"{total:.1f} ms under {fn} {urlsub}:{line} in {files} profiles")
for k, v in paths.most_common(30):
    print(f"{v:9.1f} ms  {k}")
