#!/usr/bin/env python3
"""t969: gen.py (t965) weighted to display:table anonymous-cell contexts and nested floats.

usage: gen2.py <seed> <count> > cases.txt  (same format as gen.py)
Adds an element type "tbox": a display:table (or inline-table) box without rows holding floats and
blocks, and a type "fbox": a float holding floats and blocks; box_style picks table/flow-root more often
and sometimes floats a container.
"""
import random
import sys
sys.path.insert(0, '/home/user/data/research/t965')
import gen


class Gen2(gen.Gen):
    def box_style(self):
        r = self.r
        s = super().box_style()
        if r.random() < 0.2:
            s += (";" if s else "") + r.choice(["display:table", "display:table", "display:inline-table", "display:flow-root"])
        if r.random() < 0.1:
            s += (";" if s else "") + f"float:{r.choice(['left', 'right'])}"
        return s

    def element(self, pid, depth):
        r = self.r
        t = r.random()
        if depth < 4 and t < 0.25:
            i = self.nid("d")
            self.reg(i, pid, "container")
            inner = ""
            for _ in range(r.randint(1, 4)):
                if r.random() < 0.4:
                    f = self.nid("f")
                    self.reg(f, i, "float")
                    inner += f"<div id={f} style='{self.float_style()}'></div>"
                else:
                    inner += self.element(i, depth + 1)
            inner += self.content(i, depth)
            if t < 0.15:
                w = r.choice(["", f";width:{self.px(40, 300)}", ";width:min-content", ";width:max-content"])
                return f"<div id={i} style='display:{r.choice(['table', 'table', 'inline-table'])}{w}'>{inner}</div>"
            w = r.choice(["", f";width:{self.px(40, 300)}"])
            return f"<div id={i} style='float:{r.choice(['left', 'right'])}{w}'>{inner}</div>"
        return super().element(pid, depth)


def main():
    seed, count = int(sys.argv[1]), int(sys.argv[2])
    g = Gen2(random.Random(seed))
    print(gen.CSS)
    for _ in range(count):
        print(g.case())


if __name__ == "__main__":
    main()
