#!/usr/bin/env python3
"""Minimize a gen968 case while `pred` holds: head's verify run panics with a message
containing NEEDLE (default "rare fields"). usage: minimize.py case.txt out.txt [needle]"""
import subprocess, sys, os, glob, re
from html.parser import HTMLParser

case_path, out_path = sys.argv[1], sys.argv[2]
needle = sys.argv[3] if len(sys.argv) > 3 else "rare fields"
mode = os.environ.get("MIN_MODE", "verify")
BIN = "/home/user/p971/bin-head"
css, line = open(case_path).read().splitlines()[:2]
TMP = f"/tmp/claude-0/min-{os.getpid()}"
os.makedirs(os.path.dirname(TMP), exist_ok=True)

def run(html, steps, BIN=BIN):
    with open(TMP + ".txt", "w") as f:
        f.write(css + "\n" + html + "\t" + "\t".join(steps) + "\n")
    subprocess.run([BIN, "--ignored", "--exact", "layout::tests::zz_t968", "-q"],
                   env={**os.environ, "T968_CASES": TMP + ".txt", "T968_OUT": TMP + ".out", "T968_MODE": mode},
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    r = open(TMP + ".out").read().split("\t")
    return r[2] if len(r) > 2 else ""

import re as _re
def ygeo(g):
    m = _re.search(needle + r"=Some\(\(([^,]*), ([^,]*)", g)
    return float(m.group(2)) if m else None
def pred(html, steps):
    try:
        a = ygeo(run(html, steps)); b = ygeo(run(html, steps, "/home/user/p971/bin-base"))
        return a is not None and b is not None and abs(a - b) > 8
    except Exception:
        return False

VOID = {"col", "br", "img", "input", "wbr", "hr"}
class P(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False); self.root = ["#root", {}, []]; self.stack = [self.root]
    def handle_starttag(self, tag, attrs):
        n = [tag, attrs, []]; self.stack[-1][2].append(n)
        if tag not in VOID: self.stack.append(n)
    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i][0] == tag: del self.stack[i:]; break
    def handle_data(self, d): self.stack[-1][2].append(d)

def ser(n):
    if isinstance(n, str): return n
    a = "".join(f" {k}" if v is None else f" {k}='{v}'" if ("'" not in v) else f' {k}="{v}"' for k, v in n[1])
    inner = "".join(ser(c) for c in n[2])
    return f"<{n[0]}{a}>" if n[0] in VOID else f"<{n[0]}{a}>{inner}</{n[0]}>"

html, *steps = line.split("\t")
assert pred(html, steps), "does not reproduce"
# 1. drop trailing steps, then steps, then ops
while len(steps) > 1 and pred(html, steps[:-1]): steps = steps[:-1]
changed = True
while changed:
    changed = False
    for i in range(len(steps)):
        ops = [o for o in steps[i].split(" ;; ") if o]
        for j in range(len(ops)):
            trial = steps[:i] + [" ;; ".join(ops[:j] + ops[j + 1:])] + steps[i + 1:]
            if pred(html, trial): steps = trial; changed = True; break
        if changed: break
    if not changed:
        for i in range(len(steps)):
            if steps[i] == "" or True:
                trial = steps[:i] + steps[i + 1:]
                if trial and pred(html, trial): steps = trial; changed = True; break
            # merge step i into i+1 (one relayout fewer)
        if not changed:
            for i in range(len(steps) - 1):
                trial = steps[:i] + [" ;; ".join(x for x in (steps[i], steps[i + 1]) if x)] + steps[i + 2:]
                if pred(html, trial): steps = trial; changed = True; break
# 2. html: remove subtrees, unwrap, drop attributes, drop text
p = P(); p.feed(html); root = p.root
def nodes(n, out):
    for c in n[2]:
        out.append((n, c))
        if not isinstance(c, str): nodes(c, out)
    return out
def cur(): return "".join(ser(c) for c in root[2])
changed = True
while changed:
    changed = False
    for parent, c in nodes(root, []):
        idx = parent[2].index(c)
        parent[2].pop(idx)
        if pred(cur(), steps): changed = True; break
        parent[2].insert(idx, c)
        if not isinstance(c, str):
            for k in range(len(c[1])):
                if c[1][k][0] == "id": continue
                a = c[1].pop(k)
                if pred(cur(), steps): changed = True; break
                c[1].insert(k, a)
            if changed: break
            # simplify style declarations
            for k, (an, av) in enumerate(c[1]):
                if an == "style" and av and ";" in av:
                    ds = av.split(";")
                    for m in range(len(ds)):
                        c[1][k] = (an, ";".join(ds[:m] + ds[m + 1:]))
                        if pred(cur(), steps): changed = True; break
                        c[1][k] = (an, av)
                if changed: break
            if changed: break
out = cur() + "\t" + "\t".join(steps)
open(out_path, "w").write(css + "\n" + out + "\n")
print(out)
print("head:", run(cur(), steps)[:300])
