#!/usr/bin/env python3
"""Compare head vs base suite reports: pass counts and failures new in head."""
import json, os, sys
root = os.path.dirname(os.path.abspath(__file__))
entries = open(os.path.join(root, "entries.txt")).read().split()

def load(side, e):
    suite, pool = e.split(":")
    p = os.path.join(root, side, f"{suite}-{pool}.json")
    if not os.path.exists(p):
        return None
    s = open(p).read()
    i = s.find("\n{")
    if s.startswith("{"):
        i = -1
    if i < 0 and not s.startswith("{"):
        return {"error": "no JSON"}
    d = json.loads(s[i + 1:])
    r = d["results"][0]
    return {"commit": d["nativeBinding"]["commit"][:7], "profile": d["nativeBinding"]["profile"],
            "exit": r["exitCode"], "tests": r.get("tests") or {},
            "failed": sorted(set(r.get("failedTests") or [])),
            "accepted": sorted(set(r.get("acceptedFailures") or []))}

rows = ["| Suite | Pool | 57f33da passed/failed/skipped/total (exit) | b90a068 passed/failed/skipped/total (exit) | New failures |",
        "|---|---|---|---|---|"]
new_all = {}
def fmt(x):
    if x is None: return "not run"
    if "error" in x: return x["error"]
    t = x["tests"]
    return f'{t.get("passed")}/{t.get("failed")}/{t.get("skipped")}/{t.get("total")} ({x["exit"]})'
for e in entries:
    h, b = load("head", e), load("base", e)
    new = []
    if h and b and "error" not in h and "error" not in b:
        new = [n for n in h["failed"] if n not in b["failed"]]
        if new: new_all[e] = new
    suite, pool = e.split(":")
    rows.append(f"| {suite} | {pool} | {fmt(h)} | {fmt(b)} | {len(new) if h and b else '-'} |")
print("\n".join(rows))
print()
for e, ns in new_all.items():
    print(f"New in head, {e}:")
    for n in ns: print("  -", n)
for e in entries:
    h, b = load("head", e), load("base", e)
    if h and b and "error" not in h and "error" not in b:
        gone = [n for n in b["failed"] if n not in h["failed"]]
        if gone:
            print(f"Fixed in head (fail on base only), {e}:")
            for n in gone: print("  -", n)
