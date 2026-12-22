#!/usr/bin/env python3
"""t970: random layout mutation sequences, written independently of t965's gen.py and t969's gen2.py.

usage: gen970.py <seed> <count> > cases.txt
Format (the probe's and chrome970.cjs's): first line CSS; each case is one line,
html \t id \t op \t id \t op ... where op is a style string, '@k=v' / '@k' (set/remove attribute),
'>c' (append c to id) or '<c,r' (insert c before r in id).

Unlike gen.py (element types with per-type style pickers), this one keeps a tree model and draws
every node from weighted "contexts": display:table boxes with an anonymous cell, real tables, nested
floats (float in float, float in a flow-root in a float), shrink-to-fit roots (inline-block,
width:max-content/fit-content/min-content, abspos) and replaced boxes (canvas/img with attributes,
percentage max-width). Mutations pick an op class first (restyle, toggle float, keyword swap,
replaced attribute, move, hide), then a target that op class can apply to.
"""
import random
import sys

CSS = "body{margin:0;font:10px/10px monospace}div,span,td{box-sizing:content-box}"

KW = ["min-content", "max-content", "fit-content"]


class Node:
    def __init__(self, id, tag, kind, style="", attrs=None, text=""):
        self.id, self.tag, self.kind, self.style = id, tag, kind, style
        self.attrs = attrs or {}
        self.text = text
        self.children = []
        self.parent = None

    def html(self):
        a = "".join(f" {k}={v}" for k, v in self.attrs.items())
        s = f" style='{self.style}'" if self.style else ""
        if self.tag in ("canvas", "img"):
            return f"<{self.tag} id={self.id}{s}{a}>" + ("</canvas>" if self.tag == "canvas" else "")
        if self.tag == "table":
            inner = "".join(c.html() for c in self.children)
            return f"<table id={self.id}{s}{a}><tr><td id={self.id}c>{inner}</td></tr></table>"
        inner = self.text + "".join(c.html() for c in self.children)
        return f"<{self.tag} id={self.id}{s}{a}>{inner}</{self.tag}>"


class G:
    def __init__(self, r):
        self.r = r

    def px(self, lo, hi):
        return f"{self.r.randrange(lo, hi + 1, 5)}px"

    def width(self):
        r = self.r
        t = r.random()
        if t < 0.35:
            return ""
        if t < 0.6:
            return f"width:{r.choice(KW)}"
        if t < 0.8:
            return f"width:{self.px(20, 260)}"
        return f"width:{r.choice(['50%', '100%', '30%'])}"

    def extras(self):
        r = self.r
        e = []
        if r.random() < 0.3:
            e.append(f"min-width:{r.choice(KW + [self.px(20, 200)])}")
        if r.random() < 0.15:
            e.append(f"max-width:{r.choice(KW + [self.px(30, 200), '100%'])}")
        if r.random() < 0.3:
            e.append(f"height:{self.px(5, 40)}")
        if r.random() < 0.1:
            e.append(f"padding:{r.choice(['2px', '0 5px', '0 10%'])}")
        if r.random() < 0.1:
            e.append("border:1px solid")
        if r.random() < 0.08:
            e.append(f"margin:{r.choice(['5px', '0 auto', '-5px 0'])}")
        return e

    def float_style(self, shrink=None):
        r = self.r
        s = [f"float:{r.choice(['left', 'left', 'right'])}"]
        if shrink is None:
            shrink = r.random() < 0.3
        if not shrink:
            s.append(f"width:{self.px(20, 300)}")
        elif r.random() < 0.3:
            s.append(f"width:{r.choice(KW)}")
        s.append(f"height:{self.px(5, 50)}")
        if r.random() < 0.1:
            s.append(f"clear:{r.choice(['left', 'both'])}")
        return ";".join(s)

    def block_style(self):
        r = self.r
        s = []
        t = r.random()
        if t < 0.3:
            s.append(f"display:{r.choice(['table', 'table', 'inline-table'])}")
        elif t < 0.45:
            s.append("display:flow-root")
        elif t < 0.55:
            s.append(f"display:{r.choice(['inline-block', 'flex', 'grid', 'inline-flex'])}")
        elif t < 0.6:
            s.append("overflow:hidden")
        elif t < 0.63:
            s.append("position:absolute")
        w = self.width()
        if w:
            s.append(w)
        s += self.extras()
        return ";".join(s)

    def replaced(self, nid):
        r = self.r
        tag = r.choice(["canvas", "canvas", "img"])
        attrs = {}
        if tag == "canvas" or r.random() < 0.8:
            attrs["width"] = r.randrange(10, 260, 10)
            attrs["height"] = r.randrange(5, 40, 5)
        s = []
        if r.random() < 0.6:
            s.append("display:block")
        if r.random() < 0.35:
            s.append(f"max-width:{r.choice(['100%', '50%', self.px(20, 120)])}")
        if r.random() < 0.15:
            s.append(f"width:{r.choice(['100%', '50%', 'auto', 'min-content'])}")
        if r.random() < 0.1:
            s.append(f"min-width:{r.choice(KW)}")
        if r.random() < 0.1:
            s.append(f"float:{r.choice(['left', 'right'])}")
        return Node(nid, tag, "rep", ";".join(s), attrs)


class Case:
    def __init__(self, r):
        self.r = r
        self.g = G(r)
        self.n = 0
        self.nodes = {}

    def nid(self):
        self.n += 1
        return f"e{self.n}"

    def add(self, node, parent):
        self.nodes[node.id] = node
        if parent is not None:
            parent.children.append(node)
            node.parent = parent
        return node

    def text(self):
        r = self.r
        return " ".join(r.choice(["ab", "cdef", "g", "hijklm"]) for _ in range(r.randint(1, 4)))

    def fill(self, parent, depth, budget):
        r = self.r
        g = self.g
        for _ in range(budget):
            t = r.random()
            i = self.nid()
            if t < 0.22:  # float, maybe holding floats and blocks (nested floats)
                f = self.add(Node(i, "div", "float", g.float_style()), parent)
                if depth < 3 and r.random() < 0.5:
                    self.fill(f, depth + 1, r.randint(1, 3))
            elif t < 0.40 and depth < 3:  # display:table box whose children go in an anonymous cell
                st = [f"display:{r.choice(['table', 'table', 'inline-table'])}"]
                w = g.width()
                if w:
                    st.append(w)
                if r.random() < 0.15:
                    st.append(g.float_style(shrink=True).split(";")[0])
                b = self.add(Node(i, "div", "box", ";".join(st)), parent)
                self.fill(b, depth + 1, r.randint(1, 4))
            elif t < 0.47 and depth < 3:  # real table, floats inside its cell
                st = r.choice(["", "width:min-content", "width:max-content", "width:fit-content", f"width:{g.px(40, 200)}", "min-width:min-content"])
                b = self.add(Node(i, "table", "table", st), parent)
                self.nodes[i + "c"] = b
                self.fill(b, depth + 1, r.randint(1, 3))
            elif t < 0.70:  # replaced box
                self.add(g.replaced(i), parent)
            elif t < 0.80:
                self.add(Node(i, "span", "text", "", text=self.text()), parent)
            else:  # block / shrink-to-fit root
                b = self.add(Node(i, "div", "box", g.block_style()), parent)
                if depth < 3 and r.random() < 0.6:
                    self.fill(b, depth + 1, r.randint(1, 3))
                elif r.random() < 0.5:
                    b.text = self.text()

    def containers(self):
        return list({id(n): n for n in self.nodes.values() if n.kind in ("box", "float", "table", "root")}.values())

    def is_desc(self, a, b):  # a inside b
        while a is not None:
            if a is b:
                return True
            a = a.parent
        return False

    def mutate(self):
        r = self.r
        g = self.g
        nodes = [n for n in self.nodes.values() if n.kind != "root" and n.id != "bin" and not (n.kind == "table" and n.id.endswith("c"))]
        nodes = list({id(n): n for n in nodes}.values())
        op = r.random()
        if op < 0.25:  # toggle or change a float
            fl = [n for n in nodes if n.kind == "float"]
            if fl and r.random() < 0.7:
                n = r.choice(fl)
                c = r.random()
                if c < 0.3:
                    n.style = g.float_style()
                elif c < 0.5:  # stop floating
                    n.style = ";".join(p for p in n.style.split(";") if not p.startswith("float"))
                    n.kind = "box"
                else:  # resize
                    n.style = ";".join(p for p in n.style.split(";") if not p.startswith("width")) + f";width:{g.px(10, 400)}"
                return n.id, n.style
            bl = [n for n in nodes if n.kind == "box"]
            if bl:
                n = r.choice(bl)
                n.style = (n.style + ";" if n.style else "") + g.float_style()
                n.kind = "float"
                return n.id, n.style
        if op < 0.45:  # keyword swap on width/min-width/max-width
            n = r.choice(nodes)
            prop = r.choice(["width", "min-width", "max-width", "min-width"])
            parts = [p for p in n.style.split(";") if p and not p.startswith(prop + ":")]
            if r.random() < 0.8:
                parts.append(f"{prop}:{r.choice(KW + ['auto', '50%', g.px(20, 200)])}")
            n.style = ";".join(parts)
            return n.id, n.style
        if op < 0.6:  # replaced attributes / style
            rp = [n for n in nodes if n.kind == "rep"]
            if rp:
                n = r.choice(rp)
                c = r.random()
                if c < 0.6:
                    k = r.choice(["width", "height"])
                    if r.random() < 0.15 and k in n.attrs:
                        del n.attrs[k]
                        return n.id, f"@{k}"
                    v = r.randrange(10, 400, 10) if k == "width" else r.randrange(5, 60, 5)
                    n.attrs[k] = v
                    return n.id, f"@{k}={v}"
                n.style = g.replaced(n.id).style
                return n.id, n.style
        if op < 0.72:  # display change on a container
            n = r.choice(nodes)
            if n.kind in ("box", "float"):
                n.style = ";".join(p for p in n.style.split(";") if p and not p.startswith("display")) + ";" + "display:" + r.choice(["block", "table", "inline-table", "flow-root", "inline-block", "none", "table-cell"])
                return n.id, n.style
        # move: append / insert before / hide
        n = r.choice(nodes)
        targets = [c for c in self.containers() if not self.is_desc(c, n)]
        if not targets:
            return n.id, n.style
        t = r.choice(targets)
        tid = t.id + "c" if t.kind == "table" else t.id
        n.parent.children.remove(n)
        if t.children and r.random() < 0.5:
            ref = r.choice(t.children)
            t.children.insert(t.children.index(ref), n)
            n.parent = t
            return tid, f"<{n.id},{ref.id}"
        t.children.append(n)
        n.parent = t
        return tid, f">{n.id}"

    def build(self):
        r = self.r
        root = Node("root", "div", "root", r.choice(["", "", f"width:{self.g.px(100, 500)}", "width:max-content", "display:inline-block", "float:left", "width:fit-content", "display:table", "display:flow-root"]))
        self.nodes["root"] = root
        self.fill(root, 0, r.randint(2, 6))
        bin_ = Node("bin", "div", "bin", "display:none")
        self.nodes["bin"] = bin_
        html = root.html() + "<div id=bin style=display:none></div>"
        muts = []
        for _ in range(r.randint(3, 8)):
            if r.random() < 0.07:
                cands = [n for n in self.nodes.values() if n.kind not in ("root", "bin") and n.parent is not None and not n.id.endswith("c")]
                n = r.choice(cands)
                n.parent.children.remove(n)
                n.parent = bin_
                bin_.children.append(n)
                muts.append(("bin", f">{n.id}"))
                continue
            m = self.mutate()
            if m:
                muts.append(m)
        return html + "".join("\t" + a + "\t" + b for a, b in muts)


def main():
    seed, count = int(sys.argv[1]), int(sys.argv[2])
    r = random.Random(seed)
    print(CSS)
    for _ in range(count):
        # The initial HTML is generated before the mutations change the model, so build the html first.
        c = Case(r)
        print(c.build())


if __name__ == "__main__":
    main()
