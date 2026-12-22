import random, sys
# t967: t964's gen.py extended: border-collapse toggles, rowspan/colspan, vertical-align,
# row/cell/group display changes, attribute-only changes inside cells, moves between tables.
# usage: gen2.py seed ncases steps > file
seed, ncases, steps = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
R = random.Random(seed)
CSS = "body { margin: 0; font: 16px/1 monospace } td, th { padding: 1px } i { display: inline-block; width: 30px; height: 10px; vertical-align: top } u { display: inline-block; width: 10px; height: 40px; vertical-align: top }"
VA = ['baseline','middle','bottom','top','baseline','baseline']
BORDERS = ['2px solid','6px solid','3px dotted','4px double','hidden','1px solid']
def content(k):
    c = R.randrange(8)
    if c == 0: return f"<span id=s{k}>x</span>"
    if c == 1: return f"<div id=s{k} style='height:10px;font-size:30px'>A</div>"
    if c == 2: return f"<u id=s{k}></u>"
    if c == 3: return f"<span id=s{k} style='font-size:{R.choice([8,10,20,30])}px'>b</span>"
    if c == 4: return f"<div style='height:5px'><div id=s{k} style='height:10px;font-size:30px'>A</div></div>"
    if c == 5: return f"<div id=s{k}><table style='border-collapse:{R.choice(['collapse','separate'])}'><tr><td style='vertical-align:baseline;border:2px solid'><div style='height:8px;font-size:20px'>n</div></td><td style='vertical-align:baseline'>m</td></tr></table></div>"
    if c == 6: return f"<input id=s{k} size=2>"
    return f"<i id=s{k}></i>x"
def case():
    parent = {}
    html = "<div id=d0></div><div id=d1 style='display:flex'></div>"
    parent['d0'] = 'body'; parent['d1'] = 'body'
    cells, rows, groups, tables, spans = [], [], [], [], []
    k = 0
    for t in range(R.choice([2, 2, 3])):
        tid = f"t{t}"; tables.append(tid); parent[tid]='body'
        st = []
        if R.random() < 0.5: st.append('border-collapse:collapse')
        if R.random() < 0.3: st.append('border:' + R.choice(BORDERS))
        h = f"<table id={tid} style='{';'.join(st)}'>"
        for g in range(R.choice([1, 1, 2])):
            gid = f"g{t}{g}"; groups.append(gid); parent[gid]=tid
            gtag = R.choice(['tbody','tbody','thead','tfoot'])
            gst = "border:" + R.choice(BORDERS) if R.random() < 0.15 else ""
            h += f"<{gtag} id={gid} style='{gst}'>"
            for r in range(R.randrange(1,3)):
                rid = f"r{t}{g}{r}"; rows.append(rid); parent[rid]=gid
                rst = []
                if R.random() < 0.1: rst.append('display:block')
                if R.random() < 0.15: rst.append('border:' + R.choice(BORDERS))
                h += f"<tr id={rid} style='{';'.join(rst)}'>"
                for c in range(R.randrange(1,4)):
                    cid = f"c{t}{g}{r}{c}"; cells.append(cid); parent[cid]=rid
                    cst = f"vertical-align:{R.choice(VA)}"
                    if R.random()<0.3: cst += ";border:" + R.choice(BORDERS)
                    span = ""
                    if R.random()<0.12: span += f" rowspan={R.choice([0,2,3])}"
                    if R.random()<0.12: span += f" colspan={R.choice([2,3])}"
                    h += f"<td id={cid} style='{cst}'{span}>{content(k)}</td>"; spans.append(f"s{k}"); parent[f"s{k}"]=cid; k+=1
                h += "</tr>"
            h += f"</{gtag}>"
        h += "</table>"
        html += h
    def anc(x, y):
        while y in parent:
            if y == x: return True
            y = parent[y]
        return y == x
    muts = []
    for _ in range(steps):
        m = R.randrange(15)
        if m == 0:
            c = R.choice(cells); dest = R.choice(rows + rows + groups + ['d0','d1'])
        elif m == 1:
            c = R.choice(rows); dest = R.choice(groups + groups + tables + ['d0','d1'])
        elif m == 2:
            c = R.choice(groups); dest = R.choice(tables + tables + ['d0'])
        elif m == 3:
            muts.append((R.choice(rows), R.choice(['display:block','','display:none','display:flex','vertical-align:top','display:table-row','display:inline-block','border:5px solid','vertical-align:bottom;border:2px solid']))); continue
        elif m == 4:
            muts.append((R.choice(tables), R.choice(['display:block','','display:flex','border-collapse:collapse','border-collapse:separate','border-collapse:collapse;border:4px solid','display:inline-table','width:300px','display:none','border-collapse:collapse;direction:rtl']))); continue
        elif m == 5:
            muts.append((R.choice(cells), R.choice(['vertical-align:'+R.choice(VA),'display:block','vertical-align:baseline;border:3px solid','vertical-align:middle;height:50px','display:none','display:inline-block','display:table-cell;border:4px dotted','border:hidden','vertical-align:bottom;border:6px solid']))); continue
        elif m in (6,7):
            muts.append((R.choice(spans), R.choice(['@name=q','@name=z','@value=1','@width=3','@title=t']))); continue
        elif m == 8:
            muts.append((R.choice(spans), R.choice(['font-size:20px','height:10px;font-size:30px','height:30px','display:block','']))); continue
        elif m == 9:
            muts.append((R.choice(groups), R.choice(['display:block','','display:table-footer-group','display:table-header-group','display:flex','border:5px solid','display:none']))); continue
        elif m == 10:
            c = R.choice(spans); dest = R.choice(cells)
        elif m in (11, 12):
            muts.append((R.choice(cells), R.choice(['@name=q','@rowspan=2','@colspan=2','@width=40','@rowspan=0','@rowspan=3','@colspan=3','@rowspan','@colspan']))); continue
        elif m == 13:
            muts.append((R.choice(rows + groups), R.choice(['@name=q','@title=x']))); continue
        else:
            c = R.choice(cells); dest = R.choice(rows)
        if anc(c, dest): continue
        parent[c] = dest; muts.append((dest, '>' + c))
    out = [html]
    for (i, v) in muts:
        if R.random() < 0.3: i = '+' + i
        out += [i, v]
    if len(out) > 1 and out[-2].startswith('+'): out[-2] = out[-2][1:]
    return '\t'.join(out)
print(CSS)
for _ in range(ncases): print(case())
