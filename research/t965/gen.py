#!/usr/bin/env python3
"""t965: random layout mutation sequences in probe4/chromium.js format.

usage: gen.py <seed> <count> > cases.txt
Line 1 is the CSS; each later line is `html\t(id\tmutation)*`. A mutation is a style
attribute, `@name=value` / `@name` (set/remove an attribute) or `>id` (append that
element to this one). Moves never put an element inside its own subtree.
"""
import random
import sys

CSS = ("body { margin: 0; font: 16px/1 Arial } i { display: inline-block; width: 60px; height: 10px; "
       "vertical-align: top } b { display: inline-block; width: 30px; height: 10px; vertical-align: top } "
       "legend, fieldset { margin: 0; padding: 0 } fieldset { border: 2px solid } p { margin: 0 }")


class Gen:
    def __init__(self, rng):
        self.r = rng
        self.n = 0
        self.parent = {}      # id -> parent id
        self.kind = {}        # id -> container | replaced | leaf | float | legend
        self.ids = []

    def nid(self, prefix):
        self.n += 1
        return f"{prefix}{self.n}"

    def px(self, lo, hi, step=10):
        return f"{self.r.randrange(lo, hi + 1, step)}px"

    def float_style(self):
        r = self.r
        if r.random() < 0.15:
            return "display:none"
        if r.random() < 0.1:
            return f"float:none;height:{self.px(0, 30, 5)}"
        side = r.choice(["left", "right"])
        s = f"float:{side};width:{self.px(10, 300)};height:{self.px(10, 120)}"
        if r.random() < 0.15:
            s += f";clear:{r.choice(['left', 'right', 'both'])}"
        return s

    def box_style(self):
        """A random style for any block-ish box."""
        r = self.r
        parts = []
        disp = r.choices(
            ["", "block", "flow-root", "inline-block", "none", "flex", "table", "inline", "list-item", "grid"],
            [6, 3, 4, 1, 1, 1, 1, 1, 0.5, 0.5])[0]
        if disp:
            parts.append(f"display:{disp}")
        if r.random() < 0.25:
            parts.append(f"overflow:{r.choice(['hidden', 'auto', 'clip'])}")
        if r.random() < 0.45:
            parts.append("min-width:" + r.choice(["min-content", "max-content", "fit-content", "auto",
                                                   self.px(0, 200), "50%"]))
        if r.random() < 0.4:
            parts.append("width:" + r.choice(["min-content", "max-content", "fit-content", "auto",
                                               self.px(10, 300), "50%", "100%"]))
        if r.random() < 0.15:
            parts.append("max-width:" + r.choice([self.px(20, 200), "100%", "none", "min-content"]))
        if r.random() < 0.1:
            parts.append(f"float:{r.choice(['left', 'right'])}")
        if r.random() < 0.08:
            parts.append(f"position:{r.choice(['absolute', 'relative', 'fixed'])}")
        if r.random() < 0.15:
            parts.append(f"margin:{self.px(0, 20, 4)}")
        if r.random() < 0.15:
            parts.append(f"padding:0 {r.choice(['10px', '10%', '0'])}")
        if r.random() < 0.1:
            parts.append("box-sizing:border-box")
        if r.random() < 0.1:
            parts.append(f"clear:{r.choice(['left', 'right', 'both', 'none'])}")
        return ";".join(parts)

    def content(self, pid, depth):
        """Leaf content: inline-blocks, some with ids to resize."""
        r = self.r
        out = []
        for _ in range(r.randint(0, 3)):
            if r.random() < 0.4:
                i = self.nid("x")
                self.reg(i, pid, "leaf")
                out.append(f"<{r.choice('ib')} id={i}></{'i'}>" if False else f"<i id={i}></i>")
            else:
                out.append(r.choice(["<i></i>", "<b></b>", "<b></b> <b></b>", "y"]))
        return "".join(out)

    def reg(self, i, pid, kind):
        self.parent[i] = pid
        self.kind[i] = kind
        self.ids.append(i)

    def element(self, pid, depth):
        r = self.r
        t = r.choices(["div", "float", "canvas", "img", "table", "fieldset", "span", "select", "p"],
                      [6, 3, 2, 1.5, 1, 1, 1, 0.5, 1])[0]
        if t == "float":
            i = self.nid("f")
            self.reg(i, pid, "float")
            return f"<div id={i} style='{self.float_style()}'></div>"
        if t == "canvas":
            i = self.nid("r")
            self.reg(i, pid, "replaced")
            attrs = ""
            if r.random() < 0.8:
                attrs += f" width={r.randrange(10, 320, 10)}"
            if r.random() < 0.8:
                attrs += f" height={r.randrange(0, 40, 5)}"
            st = r.choice(["display:block", "display:block", "display:block;max-width:100%", "", "display:block;width:auto",
                           "display:block;height:10%"])
            return f"<canvas id={i} style='{st}'{attrs}></canvas>"
        if t == "img":
            i = self.nid("r")
            self.reg(i, pid, "replaced")
            attrs = f" width={r.randrange(10, 320, 10)}" if r.random() < 0.8 else ""
            attrs += f" height={r.randrange(5, 40, 5)}" if r.random() < 0.8 else ""
            st = r.choice(["display:block", "display:block;max-width:100%", "", "display:block;min-width:min-content"])
            return f"<img id={i} style='{st}'{attrs}>"
        if t == "select":
            i = self.nid("r")
            self.reg(i, pid, "replaced")
            return f"<select id={i} size=2 style='display:block'><option>aaaa</select>"
        if t == "table":
            i = self.nid("t")
            self.reg(i, pid, "leaf")
            x = self.nid("x")
            self.reg(x, i, "leaf")
            return f"<table id={i} style='{r.choice(['', 'width:50px', 'min-width:min-content'])}'><tr><td><i id={x}></i></td></tr></table>"
        if t == "fieldset":
            i = self.nid("s")
            self.reg(i, pid, "container")
            inner = ""
            if r.random() < 0.85:
                g = self.nid("g")
                self.reg(g, i, "legend")
                inner += f"<legend id={g} style='{r.choice(['', 'min-width:min-content', 'float:left', 'width:max-content'])}'><b></b><b></b></legend>"
            if depth < 3:
                for _ in range(r.randint(0, 2)):
                    inner += self.element(i, depth + 1)
            return f"<fieldset id={i} style='{self.box_style() if r.random() < 0.3 else ''}'>{inner}</fieldset>"
        if t == "span":
            i = self.nid("n")
            self.reg(i, pid, "container")
            inner = "y"
            if depth < 3 and r.random() < 0.6:
                inner += self.element(i, depth + 1)
            return f"<span id={i}>{inner}</span>"
        i = self.nid("d")
        self.reg(i, pid, "container")
        inner = ""
        if depth < 3:
            for _ in range(r.randint(0, 3)):
                inner += self.element(i, depth + 1)
        inner += self.content(i, depth)
        tag = "p" if t == "p" else "div"
        return f"<{tag} id={i} style='{self.box_style()}'>{inner}</{tag}>"

    def subtree(self, i):
        out = {i}
        changed = True
        while changed:
            changed = False
            for k, p in self.parent.items():
                if p in out and k not in out:
                    out.add(k)
                    changed = True
        return out

    def mutation(self):
        r = self.r
        ids = self.ids
        m = r.choices(["float", "box", "move", "attr", "leaf", "container", "legend"], [4, 5, 3, 2, 2, 1, 1])[0]
        if m == "float":
            fl = [i for i in ids if self.kind[i] == "float"]
            if fl:
                return r.choice(fl), self.float_style()
            m = "box"
        if m == "legend":
            lg = [i for i in ids if self.kind[i] == "legend"]
            if lg:
                g = r.choice(lg)
                if r.random() < 0.5:
                    return g, r.choice(['', 'min-width:min-content', 'float:left', 'display:none', 'position:absolute',
                                        'width:max-content', 'display:inline'])
                targets = [i for i in ids if self.kind[i] == "container" and i not in self.subtree(g)] + ["c"]
                t = r.choice(targets)
                self.parent[g] = t
                return t, f">{g}"
            m = "move"
        if m == "attr":
            rp = [i for i in ids if self.kind[i] == "replaced"]
            if rp:
                i = r.choice(rp)
                k = r.choice(["width", "height"])
                if r.random() < 0.3:
                    return i, f"@{k}"
                return i, f"@{k}={r.randrange(0, 320, 10) if k == 'width' else r.randrange(0, 40, 5)}"
            m = "box"
        if m == "leaf":
            lf = [i for i in ids if self.kind[i] == "leaf" and i.startswith("x")]
            if lf:
                return r.choice(lf), f"width:{self.px(0, 300)}"
            m = "box"
        if m == "container":
            return "c", f"display:flow-root;width:{self.px(40, 400)}"
        if m == "move":
            movable = [i for i in ids if self.kind[i] != "leaf" or i.startswith("t")]
            if movable:
                x = r.choice(movable)
                targets = [i for i in ids if self.kind[i] == "container" and i not in self.subtree(x)] + ["c"]
                t = r.choice(targets)
                self.parent[x] = t
                return t, f">{x}"
            m = "box"
        boxes = [i for i in ids if self.kind[i] in ("container", "replaced", "float")] or ["c"]
        i = r.choice(boxes)
        if self.kind.get(i) == "replaced" and r.random() < 0.5:
            return i, r.choice(["display:block", "display:inline", "display:block;max-width:100%", "display:none",
                                "display:block;min-width:min-content", "display:block;width:auto;max-width:50px",
                                "float:left", "position:absolute"])
        return i, self.box_style()

    def case(self):
        r = self.r
        self.n = 0
        self.parent, self.kind, self.ids = {}, {}, []
        body = "".join(self.element("c", 1) for _ in range(r.randint(2, 6)))
        html = f"<div id=c style='display:flow-root;width:{self.px(60, 400)}'>{body}</div>"
        muts = []
        for _ in range(r.randint(2, 7)):
            i, s = self.mutation()
            muts += [i, s]
        return "\t".join([html] + muts)


def main():
    seed, count = int(sys.argv[1]), int(sys.argv[2])
    g = Gen(random.Random(seed))
    print(CSS)
    for _ in range(count):
        print(g.case())


if __name__ == "__main__":
    main()
