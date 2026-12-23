#!/usr/bin/env python3
"""t971: gen968.py weighted to nested tables moved between rows, row groups and cells, and
to out-of-flow content in aligned cells (more nested tables and absolutely/fixed positioned
content, moves of tables into rows/groups/cells/tables, moves of out-of-flow content between
cells, vertical-align changes on cells and rows).

t968's own table mutation generator (not derived from t964's gen.py or t967's gen2.py).

Builds a random document of 1-3 tables (captions, colgroups, thead/tbody/tfoot, spans,
presentational attributes, nested tables in cells), every element with an id, inside
block/flex/grid/inline-block wrappers, then a random sequence of relayout steps; each step
batches 1-3 DOM operations simulated on a model of the tree so every op is valid
(style rewrites, layout-read attribute set/remove, appendChild, insertBefore, removeChild and
reinsertion of removed subtrees, text replacement).

usage: gen971.py <seed> <cases> <steps>  > cases.txt
"""
import random
import sys

CSS = ("body{margin:0;font:16px/1 monospace} td,th{padding:1px} "
       "b.i{display:inline-block;width:12px;height:30px} "
       ".tall{height:8px;font-size:24px} .ovf{height:6px;overflow:hidden;font-size:20px}")

seed, ncases, nsteps = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
R = random.Random(seed)

BORDERS = ["1px solid", "3px solid", "4px double", "2px dotted", "5px hidden", "2px none",
           "6px solid", "2px dashed"]
VALIGN = ["top", "middle", "bottom", "baseline", "sub", "super", "text-top", "text-bottom",
          "4px", "-3px"]
STYLES = {
    "table": ["border-collapse:collapse", "border-collapse:separate", "border:{b}",
              "border-spacing:{n}px", "border-spacing:0", "width:{w}", "table-layout:fixed",
              "display:inline-table", "display:block", "display:flex", "display:none",
              "direction:rtl", "empty-cells:hide", "padding:{n}px", "height:{h}px",
              "vertical-align:{va}", "border-left:{b}", "border-top:{b}"],
    "group": ["display:table-row-group", "display:table-header-group",
              "display:table-footer-group", "display:block", "display:flex", "display:none",
              "border:{b}", "border-bottom:{b}", "vertical-align:{va}", "height:{h}px"],
    "row": ["display:table-row", "display:block", "display:flex", "display:none", "border:{b}",
            "border-top:{b}", "height:{h}px", "vertical-align:{va}"],
    "cell": ["vertical-align:{va}", "border:{b}", "border-right:{b}", "border-bottom:{b}",
             "padding:{n}px", "width:{n}px", "height:{h}px", "display:table-cell",
             "display:block", "display:inline-block", "display:none", "white-space:nowrap",
             "direction:rtl", "font-size:{fs}px", "line-height:{n}px"],
    "col": ["width:{n}px", "border:{b}", "display:none", "visibility:collapse",
            "border-left:{b}"],
    "caption": ["caption-side:bottom", "height:{h}px", "display:none", "border:{b}",
                "display:block"],
    "content": ["font-size:{fs}px", "height:{h}px", "display:block", "display:inline-block",
                "display:none", "line-height:{n}px", "float:left", "position:absolute",
                "vertical-align:{va}", "width:{n}px", "padding-top:{n}px", "display:flex"],
    "wrap": ["display:block", "display:flex", "display:grid", "display:inline-block",
             "width:{w}", "direction:rtl", "font-size:{fs}px", "display:none"],
}
ATTRS = {  # layout-read attributes (document.rs layout_reads_attribute)
    "table": [("width", ["150", "40%", "1"]), ("dir", ["rtl", "ltr"]), ("hidden", [""])],
    "group": [("dir", ["rtl"]), ("hidden", [""])],
    "row": [("height", ["30", "5"]), ("hidden", [""])],
    "cell": [("rowspan", ["0", "1", "2", "3"]), ("colspan", ["1", "2", "3", "0"]),
             ("width", ["20", "60", "10%"]), ("height", ["25", "3"]), ("hidden", [""]),
             ("name", ["q"])],
    "col": [("span", ["1", "2", "3"]), ("width", ["30", "5"])],
    "caption": [("hidden", [""])],
    "content": [("name", ["q"]), ("value", ["1"]), ("width", ["20", "3"]), ("hidden", [""])],
    "wrap": [("dir", ["rtl"]), ("hidden", [""])],
}


def fill(t):
    return t.format(b=R.choice(BORDERS), n=R.choice([0, 1, 3, 7, 15, 40]),
                    w=R.choice(["200px", "50%", "auto", "30px", "max-content"]),
                    h=R.choice([0, 5, 20, 60]), va=R.choice(VALIGN),
                    fs=R.choice([8, 12, 20, 30]))


def decl(kind, k=None):
    k = k or R.choice([1, 1, 2, 3])
    return ";".join(fill(R.choice(STYLES[kind])) for _ in range(k))


class Doc:
    def __init__(self):
        self.n = 0
        self.kind, self.parent, self.children, self.leaf = {}, {}, {}, {}
        self.detached = set()
        self.oof = set()

    def new(self, kind, parent):
        self.n += 1
        i = f"e{self.n}"
        self.kind[i], self.parent[i], self.children[i], self.leaf[i] = kind, parent, [], False
        if parent:
            self.children[parent].append(i)
        return i

    def attached(self, i):
        while i is not None:
            if i in self.detached:
                return False
            i = self.parent[i]
        return True

    def ancestors(self, i):
        while i is not None:
            yield i
            i = self.parent[i]


def maybe_style(kind, p=0.35):
    return f" style='{decl(kind)}'" if R.random() < p else ""


def content(d, parent, depth):
    """Cell content; returns html."""
    c = R.randrange(16)
    if c in (11, 12):
        i = d.new("content", parent); d.leaf[i] = True; d.oof.add(i)
        pos = R.choice(["absolute", "absolute", "fixed"])
        tag = R.choice(["div", "span"])
        before = R.choice(["", "", "t ", "<div style='height:4px'></div>"])
        after = R.choice(["", "", " y", "<div style='height:6px'></div>"])
        return f"{before}<{tag} id={i} style='position:{pos}'>o</{tag}>{after}"
    if c in (13, 14):
        if depth >= 2:
            c = 2
        else:
            return table(d, parent, depth + 1, small=True)
    if c == 15:
        c = 1
    if c == 0:
        return ""
    if c == 1:
        return R.choice(["x", "a b c", "word"])
    if c == 2 or (c == 10 and depth >= 2):
        i = d.new("content", parent); d.leaf[i] = True
        return f"<span id={i}{maybe_style('content')}>{R.choice(['x', 'Ab', 'p q'])}</span>"
    if c == 3:
        i = d.new("content", parent)
        return f"<b id={i} class=i></b>"
    if c == 4:
        i = d.new("content", parent); d.leaf[i] = True
        return f"<div id={i} class=tall>A</div>"
    if c == 5:
        o = d.new("content", parent)
        i = d.new("content", o); d.leaf[i] = True
        return f"<div id={o} style='height:5px'><div id={i} class=tall>A</div></div>"
    if c == 6:
        i = d.new("content", parent); d.leaf[i] = True
        return f"<div id={i} class=ovf>y<br>z</div>"
    if c == 7:
        i = d.new("content", parent)
        j = d.new("content", i); d.leaf[j] = True
        return f"<div id={i} style='display:flex'><span id={j}>f</span></div>"
    if c == 8:
        i = d.new("content", parent)
        return f"<canvas id={i} width=20 height=14></canvas>"
    if c == 9:
        i = d.new("content", parent); d.leaf[i] = True
        return f"<span id={i}>m<br>n</span>"
    return table(d, parent, depth + 1, small=True)


def table(d, parent, depth, small=False):
    t = d.new("table", parent)
    attrs = ""
    if R.random() < 0.2:
        attrs += f" cellspacing={R.choice([0, 4])}"
    if R.random() < 0.2:
        attrs += f" border={R.choice([1, 3])}"
    if R.random() < 0.15:
        attrs += f" cellpadding={R.choice([0, 5])}"
    st = []
    if R.random() < 0.5:
        st.append("border-collapse:collapse")
    if R.random() < 0.4:
        st.append(f"border:{R.choice(BORDERS)}")
    if R.random() < 0.2:
        st.append(decl("table", 1))
    html = f"<table id={t}{attrs}" + (f" style='{';'.join(st)}'" if st else "") + ">"
    if not small and R.random() < 0.25:
        c = d.new("caption", t)
        html += f"<caption id={c}{maybe_style('caption')}>cap</caption>"
    if not small and R.random() < 0.3:
        g = d.new("col", t)
        html += f"<colgroup id={g}>"
        for _ in range(R.randrange(1, 3)):
            c = d.new("col", g)
            sp = f" span={R.choice([1, 2])}" if R.random() < 0.3 else ""
            html += f"<col id={c}{sp}{maybe_style('col', 0.5)}>"
        html += "</colgroup>"
    ngroups = 1 if small else R.choice([1, 1, 2, 3])
    for gi in range(ngroups):
        tag = R.choice(["tbody", "tbody", "thead", "tfoot"]) if gi or R.random() < 0.3 else "tbody"
        g = d.new("group", t)
        html += f"<{tag} id={g}{maybe_style('group', 0.15)}>"
        for _ in range(R.choice([0, 1, 2, 2, 3]) if not small else R.choice([1, 2])):
            r = d.new("row", g)
            html += f"<tr id={r}{maybe_style('row', 0.15)}>"
            for _ in range(R.choice([0, 1, 2, 3, 3]) if not small else 2):
                c = d.new("cell", r)
                ctag = "th" if R.random() < 0.15 else "td"
                a = ""
                if R.random() < 0.25:
                    a += f" rowspan={R.choice([0, 2, 3])}"
                if R.random() < 0.2:
                    a += f" colspan={R.choice([2, 3])}"
                if R.random() < 0.1:
                    a += f" valign={R.choice(['top', 'bottom', 'baseline'])}"
                sty = [f"vertical-align:{R.choice(VALIGN)}"] if R.random() < 0.7 else []
                if R.random() < 0.35:
                    sty.append(f"border:{R.choice(BORDERS)}")
                if R.random() < 0.1:
                    sty.append(decl("cell", 1))
                s = f" style='{';'.join(sty)}'" if sty else ""
                inner = "".join(content(d, c, depth) for _ in range(R.choice([1, 1, 2])))
                html += f"<{ctag} id={c}{a}{s}>{inner}</{ctag}>"
            html += "</tr>"
        html += f"</{tag}>"
    return html + "</table>"


def build():
    d = Doc()
    html = ""
    bin_ = d.new("wrap", None)
    html += f"<div id={bin_}></div>"
    for _ in range(R.choice([1, 2, 2, 3])):
        w = d.new("wrap", None)
        ws = R.choice(["", "", "display:flex", "display:grid", "display:inline-block",
                       "width:120px", "direction:rtl"])
        html += f"<div id={w}" + (f" style='{ws}'" if ws else "") + ">"
        html += table(d, w, 0)
        if R.random() < 0.3:
            html += "tail"
        html += "</div>"
    return d, html


def move_to(d, i, dests):
    if not dests:
        return None
    p = R.choice(dests)
    old = d.parent[i]
    if i in d.detached:
        d.detached.discard(i)
    elif old is not None:
        d.children[old].remove(i)
    d.parent[i] = p
    kids = d.children[p]
    if kids and R.random() < 0.5:
        ref = R.choice(kids)
        kids.insert(kids.index(ref), i)
        return f"ib|{p}|{i}|{ref}"
    kids.append(i)
    return f"ap|{p}|{i}"


def op(d):
    live = [i for i in d.kind if d.attached(i)]
    r0 = R.random()
    if r0 < 0.22:
        # a nested table (any table but the first) into a row, row group, cell or table
        tables = [i for i in live if d.kind[i] == "table" and d.parent[i] is not None
                  and d.kind[d.parent[i]] != "wrap"] or \
                 [i for i in live if d.kind[i] == "table"][1:]
        if tables:
            i = R.choice(tables)
            dests = [p for p in live if d.kind[p] in ("row", "group", "cell", "table")
                     and i not in set(d.ancestors(p))]
            o = move_to(d, i, dests)
            if o:
                return o
    elif r0 < 0.34:
        # out-of-flow content into another cell
        oof = [i for i in live if i in d.oof]
        if oof:
            i = R.choice(oof)
            dests = [p for p in live if d.kind[p] == "cell" and i not in set(d.ancestors(p))]
            o = move_to(d, i, dests)
            if o:
                return o
    elif r0 < 0.44:
        # alignment of a cell or row
        aligned = [i for i in live if d.kind[i] in ("cell", "row")]
        if aligned:
            i = R.choice(aligned)
            return f"s|{i}|vertical-align:{R.choice(VALIGN)}"
    r = R.random()
    if r < 0.38:
        i = R.choice(live)
        return f"s|{i}|{decl(d.kind[i])}" if R.random() < 0.9 else f"s|{i}|"
    if r < 0.58:
        i = R.choice(live)
        name, vals = R.choice(ATTRS[d.kind[i]])
        if R.random() < 0.25:
            return f"r|{i}|{name}"
        return f"a|{i}|{name}|{R.choice(vals)}"
    if r < 0.66:
        leaves = [i for i in live if d.leaf[i]]
        if leaves:
            i = R.choice(leaves)
            return f"tx|{i}|{R.choice(['', 'x', 'longer text here', 'Q'])}"
    if r < 0.72:
        cand = [i for i in live if d.parent[i] is not None]
        if cand:
            i = R.choice(cand)
            d.children[d.parent[i]].remove(i)
            d.detached.add(i)
            return f"rm|{i}"
    # move (or reinsert a removed subtree)
    movable = [i for i in live if d.parent[i] is not None] + sorted(d.detached)
    if not movable:
        return None
    i = R.choice(movable)
    # destinations favour table parts and nearby structure
    kinds = {"cell": ["row", "group", "table", "wrap", "cell"],
             "row": ["group", "table", "wrap", "row"], "group": ["table", "wrap", "group"],
             "table": ["wrap", "cell", "content", "row", "group", "table"], "content": ["cell", "row", "wrap", "content"],
             "col": ["table", "col", "wrap"], "caption": ["table", "wrap"],
             "wrap": ["wrap", "cell"]}[d.kind[i]]
    dests = [p for p in live if d.kind[p] in kinds and i not in set(d.ancestors(p))
             and not d.leaf[p]]
    if not dests:
        return None
    p = R.choice(dests)
    old = d.parent[i]
    if i in d.detached:
        d.detached.discard(i)
    elif old is not None:
        d.children[old].remove(i)
    d.parent[i] = p
    kids = d.children[p]
    if kids and R.random() < 0.5:
        ref = R.choice(kids)
        kids.insert(kids.index(ref), i)
        return f"ib|{p}|{i}|{ref}"
    kids.append(i)
    return f"ap|{p}|{i}"


def case():
    d, html = build()
    steps = []
    for _ in range(nsteps):
        ops = []
        for _ in range(R.choice([1, 1, 1, 2, 3])):
            o = op(d)
            if o:
                ops.append(o)
        steps.append(" ;; ".join(ops))
    return html + "\t" + "\t".join(steps)


print(CSS)
for _ in range(ncases):
    print(case())
