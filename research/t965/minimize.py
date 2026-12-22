#!/usr/bin/env python3
"""Greedy reducer: usage minimize.py <case-file-line> <side> <predicate: panic|diff>
Reads a single case (css line + case line) from argv[1], removes elements and style
declarations while `run.sh zz_fuzz <side>` still panics. Prints the reduced case."""
import re
import subprocess
import sys
from html.parser import HTMLParser

VOID = {"img", "br", "input"}
P = "/tmp/claude-0/s/090652480817/scratchpad/probe"


class Node:
    def __init__(self, tag, attrs):
        self.tag, self.attrs, self.kids = tag, attrs, []


class Parse(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node(None, [])
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs)
        self.stack[-1].kids.append(n)
        if tag not in VOID:
            self.stack.append(n)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, d):
        self.stack[-1].kids.append(d)


def ser(n):
    if isinstance(n, str):
        return n
    a = "".join(f" {k}" if v is None else f" {k}='{v}'" for k, v in n.attrs)
    if n.tag is None:
        return "".join(ser(k) for k in n.kids)
    if n.tag in VOID:
        return f"<{n.tag}{a}>"
    return f"<{n.tag}{a}>" + "".join(ser(k) for k in n.kids) + f"</{n.tag}>"


def walk(n, path=()):
    if isinstance(n, str):
        return
    for i, k in enumerate(n.kids):
        yield n, i, k
        yield from walk(k)


def ids_in(n):
    out = set()
    if isinstance(n, str):
        return out
    for k, v in n.attrs:
        if k == "id":
            out.add(v)
    for k in n.kids:
        out |= ids_in(k)
    return out


def run(css, cases, side):
    open(f"{P}/minw.txt", "w").write("\n".join([css] + cases) + "\n")
    subprocess.run([f"{P}/run.sh", "zz_fuzz", side, "minw.txt"], capture_output=True)
    bad = set()
    for l in open(f"{P}/minw.{side}"):
        f = l.split(" ", 2)
        if f[1] == "#panic":
            bad.add(int(f[0]))
    return bad


def main():
    css, case = open(sys.argv[1]).read().split("\n")[:2]
    side = sys.argv[2]
    parts = case.split("\t")
    html, muts = parts[0], [(parts[i], parts[i + 1]) for i in range(1, len(parts), 2)]
    changed = True
    while changed:
        changed = False
        p = Parse()
        p.feed(html)
        root = p.root
        cands = []
        # Remove a whole element (unless a mutation names an id in it), or one style declaration.
        named = {a for a, b in muts} | {b[1:] for a, b in muts if b.startswith(">")}
        for parent, i, k in list(walk(root)):
            if isinstance(k, str):
                saved = parent.kids[i]
                parent.kids[i] = ""
                cands.append(ser(root))
                parent.kids[i] = saved
                continue
            if not (ids_in(k) & named):
                parent.kids[i] = ""
                cands.append(ser(root))
                parent.kids[i] = k
            else:
                # Unwrap: replace by its children when the element itself isn't named.
                own = {v for kk, v in k.attrs if kk == "id"}
                if not (own & named):
                    parent.kids[i:i + 1] = k.kids
                    cands.append(ser(root))
                    parent.kids[i:i + len(k.kids)] = [k]
            for j, (an, av) in enumerate(k.attrs):
                if an == "style" and av:
                    decls = [d for d in av.split(";") if d]
                    for d in range(len(decls)):
                        k.attrs[j] = (an, ";".join(decls[:d] + decls[d + 1:]))
                        cands.append(ser(root))
                    k.attrs[j] = (an, av)
                elif an not in ("id", "style"):
                    k.attrs.pop(j)
                    cands.append(ser(root))
                    k.attrs.insert(j, (an, av))
        cands = [c for c in dict.fromkeys(cands) if c != html]
        lines = ["\t".join([c] + [x for m in muts for x in m]) for c in cands]
        # Also try dropping each mutation.
        for d in range(len(muts) - 1):
            lines.append("\t".join([html] + [x for k, m in enumerate(muts) if k != d for x in m]))
        bad = run(css, lines, side)
        if bad:
            best = min(bad, key=lambda n: len(lines[n]))
            ps = lines[best].split("\t")
            html, muts = ps[0], [(ps[i], ps[i + 1]) for i in range(1, len(ps), 2)]
            changed = True
            print(len(lines[best]), file=sys.stderr)
    print(css)
    print("\t".join([html] + [x for m in muts for x in m]))


if __name__ == "__main__":
    main()
