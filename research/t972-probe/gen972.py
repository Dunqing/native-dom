#!/usr/bin/env python3
"""t972's own mutation generator (not derived from gen.py, gen2.py, gen968.py or gen971.py).

Where those build HTML tables and mutate them, this one builds a random tree of generic
elements (div, span, b, and some td/tr/table) whose `display` is drawn from the table-part
values, so that most tables are CSS tables made of anonymous wrappers (anonymous tables,
rows, row groups and cells), mixed with floats, absolutely positioned boxes and blocks
beside them. Each step flips one or more boxes' `display`, `float`, `position`,
`vertical-align`, `border-collapse` or size, moves subtrees, removes and reinserts them, or
replaces a leaf's text. Output is the gen968 case format (first line CSS, then one case per
line: html, then tab-separated steps of ops joined by " ;; ").

usage: gen972.py <seed> <cases> <steps> [float-weight] > cases.txt
"""
import random
import sys

CSS = ("body{margin:0;font:16px/1 monospace} .w{width:6px;height:9px;display:inline-block} "
       "td,th{padding:1px}")

seed, ncases, nsteps = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
FW = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
R = random.Random(seed * 7919 + 13)

DISPLAYS = [("table-cell", 6), ("table-row", 5), ("table", 4), ("inline-table", 2),
            ("table-row-group", 2), ("table-header-group", 1), ("table-footer-group", 1),
            ("table-caption", 1), ("table-column", 1), ("block", 5), ("inline", 3),
            ("inline-block", 2), ("flow-root", 2), ("flex", 1), ("none", 1), ("contents", 1)]
VALIGN = ["baseline", "top", "middle", "bottom", "5px", "text-bottom"]


def pick(pairs):
    t = sum(w for _, w in pairs)
    x = R.uniform(0, t)
    for v, w in pairs:
        x -= w
        if x <= 0:
            return v
    return pairs[-1][0]


class El:
    def __init__(self, i, tag):
        self.id, self.tag, self.kids, self.parent = f"e{i}", tag, [], None
        self.props = {}
        self.text = None  # a leaf's text

    def style(self):
        return ";".join(f"{k}:{v}" for k, v in self.props.items())


def rand_prop(e, key=None):
    keys = [("display", 8), ("float", 3 * FW), ("position", 1.5), ("vertical-align", 2),
            ("border-collapse", 1), ("border", 1.5), ("width", 2), ("height", 1.5),
            ("padding", 1), ("margin", 1), ("clear", 0.7 * FW), ("border-spacing", 0.5)]
    k = key or pick(keys)
    if k == "display":
        v = pick(DISPLAYS)
    elif k == "float":
        v = R.choice(["left", "right", "none"])
    elif k == "position":
        v = R.choice(["absolute", "relative", "static", "absolute"])
    elif k == "vertical-align":
        v = R.choice(VALIGN)
    elif k == "border-collapse":
        v = R.choice(["collapse", "separate"])
    elif k == "border":
        v = f"{R.choice([1, 2, 3, 5])}px {R.choice(['solid', 'double', 'dashed', 'hidden'])}"
    elif k == "width":
        v = R.choice(["30px", "75px", "120px", "50%", "auto", "max-content", "200px"])
    elif k == "height":
        v = R.choice(["10px", "25px", "60px", "auto"])
    elif k == "padding":
        v = f"{R.choice([0, 2, 5])}px"
    elif k == "margin":
        v = f"{R.choice([0, 3, 7])}px"
    elif k == "clear":
        v = R.choice(["both", "none", "left"])
    else:
        v = f"{R.choice([0, 2, 4])}px"
    if v in ("none", "static", "auto") and k in ("float", "position", "width", "height", "clear") \
            and R.random() < 0.5:
        e.props.pop(k, None)
    else:
        e.props[k] = v


TEXTS = ["ab", "x y", "hello world", "w", "a b c d e f", "", "long_word_here", "1 2"]


class Doc:
    def __init__(self):
        self.n = 0
        self.all = {}
        self.root = self.new("div")
        self.root.props["width"] = R.choice(["300px", "180px", "420px"])
        self.detached = []  # detached subtree roots

    def new(self, tag):
        self.n += 1
        e = El(self.n, tag)
        self.all[e.id] = e
        return e

    def grow(self, e, depth):
        for _ in range(R.randint(1, 4) if depth < 3 else R.randint(0, 2)):
            if depth >= 4 or R.random() < 0.3:
                c = self.new(R.choice(["span", "div", "b"]))
                c.text = R.choice(TEXTS)
                if R.random() < 0.15:
                    c.text = None
                    c.tag = "span"
                    c.props["display"] = "inline-block"
                    c.props["width"] = "6px"
                    c.props["height"] = "9px"
            else:
                c = self.new(R.choice(["div", "div", "span"]))
                self.grow(c, depth + 1)
            if R.random() < 0.7:
                rand_prop(c, "display")
            for _ in range(R.randint(0, 2)):
                rand_prop(c)
            c.parent = e
            e.kids.append(c)

    def html(self, e):
        st = f" style='{e.style()}'" if e.props else ""
        inner = e.text if e.text is not None else "".join(self.html(k) for k in e.kids)
        return f"<{e.tag} id={e.id}{st}>{inner}</{e.tag}>"

    def attached(self):
        out, stack = [], [self.root]
        while stack:
            e = stack.pop()
            out.append(e)
            stack.extend(e.kids)
        return out

    def descendants(self, e):
        out, stack = set(), [e]
        while stack:
            x = stack.pop()
            out.add(x.id)
            stack.extend(x.kids)
        return out

    def op(self):
        live = self.attached()
        nonroot = [e for e in live if e is not self.root]
        r = R.random()
        if r < 0.45 or not nonroot:
            e = R.choice(live)
            if e is self.root:
                rand_prop(e, "width")
            else:
                rand_prop(e)
            return f"s|{e.id}|{e.style()}"
        if r < 0.62:
            # move an attached subtree or reinsert a detached one
            if self.detached and R.random() < 0.5:
                c = self.detached.pop(R.randrange(len(self.detached)))
            else:
                c = R.choice(nonroot)
            bad = self.descendants(c)
            dests = [e for e in live if e.id not in bad and e.text is None]
            if not dests:
                return None
            p = R.choice(dests)
            if c.parent is not None:
                c.parent.kids.remove(c)
            ref = R.choice(p.kids) if p.kids and R.random() < 0.6 else None
            c.parent = p
            if ref is None:
                p.kids.append(c)
                return f"ap|{p.id}|{c.id}"
            p.kids.insert(p.kids.index(ref), c)
            return f"ib|{p.id}|{c.id}|{ref.id}"
        if r < 0.70:
            c = R.choice(nonroot)
            c.parent.kids.remove(c)
            c.parent = None
            self.detached.append(c)
            return f"rm|{c.id}"
        if r < 0.80:
            leaves = [e for e in nonroot if e.text is not None]
            if not leaves:
                return None
            e = R.choice(leaves)
            e.text = R.choice(TEXTS)
            return f"tx|{e.id}|{e.text}"
        if r < 0.88:
            # replace a small element's children with text (drops them for good)
            e = R.choice(nonroot)
            if len(self.descendants(e)) > 4:
                return None
            for d in self.descendants(e) - {e.id}:
                self.all.pop(d, None)
            e.kids = []
            e.text = R.choice(TEXTS[:-1])
            return f"tx|{e.id}|{e.text}"
        # a float or an absolutely positioned box next to or inside table parts
        e = R.choice(nonroot)
        if R.random() < 0.6 * FW:
            e.props["float"] = R.choice(["left", "right"])
            e.props.setdefault("width", R.choice(["30px", "60px"]))
        else:
            e.props["position"] = "absolute"
        return f"s|{e.id}|{e.style()}"


def case():
    d = Doc()
    d.grow(d.root, 0)
    html = d.html(d.root)
    steps = []
    for _ in range(nsteps):
        ops = []
        for _ in range(R.randint(1, 3)):
            o = d.op()
            if o:
                ops.append(o)
        steps.append(" ;; ".join(ops))
    return html + "\t" + "\t".join(steps)


print(CSS)
for _ in range(ncases):
    print(case())
