#!/usr/bin/env python3
"""For run-phase samples whose stack holds a frame named <fn>, sum by the nearest library frame above it
and the frame just below the match. usage: whocalls.py <dir> <fn> <lib substring>"""
import json, os, sys
from collections import Counter
d, fn, lib = sys.argv[1:4]
c = Counter()
for f in sorted(os.listdir(d)):
    if not f.endswith(".cpuprofile"): continue
    p = json.load(open(os.path.join(d, f)))
    nodes = {n["id"]: n for n in p["nodes"]}
    parent = {ch: n["id"] for n in p["nodes"] for ch in n.get("children", [])}
    for i, s in enumerate(p["samples"]):
        ms = (p["timeDeltas"][i + 1] if i + 1 < len(p["timeDeltas"]) else 0) / 1000
        st, cur = [], s
        while cur is not None:
            st.append(nodes[cur]["callFrame"]); cur = parent.get(cur)
        k = next((j for j, cf in enumerate(st) if cf["functionName"] == fn), None)
        if k is None: continue
        if any(cf["functionName"] in ("setupBaseEnvironment", "loadEnvironment") for cf in st): continue
        near = next((cf for cf in st[k:] if cf["url"].startswith("file://") or cf["url"].startswith("/")), None)
        if not near or lib not in near["url"]: continue
        below = st[k - 1] if k > 0 else {"functionName": "-", "url": "", "lineNumber": 0}
        c[f'{near["functionName"]}:{near["lineNumber"]+1} {near["url"].rsplit("/",1)[-1]}  ->  {below["functionName"]} {below["url"].rsplit("/",1)[-1]}'] += ms
for k, v in c.most_common(15): print(f"{v:8.1f} ms  {k}")
