import random, sys
# usage: gen.py seed ncases steps > file
seed, ncases, steps = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
R = random.Random(seed)
CSS = "body { margin: 0; font: 16px/1 monospace } td, th { padding: 1px } i { display: inline-block; width: 30px; height: 10px; vertical-align: top } u { display: inline-block; width: 10px; height: 40px; vertical-align: top }"
VA = ['baseline','middle','bottom','top','baseline','baseline']
def content(k):
    c = R.randrange(7)
    if c == 0: return f"<span id=s{k}>x</span>"
    if c == 1: return f"<div id=s{k} style='height:10px;font-size:30px'>A</div>"
    if c == 2: return f"<u id=s{k}></u>"
    if c == 3: return f"<span id=s{k} style='font-size:{R.choice([8,10,20,30])}px'>b</span>"
    if c == 4: return f"<div style='height:5px'><div id=s{k} style='height:10px;font-size:30px'>A</div></div>"
    if c == 5: return f"<div id=s{k}><table><tr><td style='vertical-align:baseline'><div style='height:8px;font-size:20px'>n</div></td><td style='vertical-align:baseline'>m</td></tr></table></div>"
    return f"<i id=s{k}></i>x"
def case():
    # tree: parent map for ids
    parent = {}
    html = "<div id=d0></div><div id=d1 style='display:flex'></div>"
    parent['d0'] = 'body'; parent['d1'] = 'body'
    cells, rows, groups, tables, spans = [], [], [], [], []
    k = 0
    for t in range(2):
        tid = f"t{t}"; tables.append(tid); parent[tid]='body'
        coll = " style='border-collapse:collapse'" if R.random()<0.3 else ""
        h = f"<table id={tid}{coll}>"
        gid = f"g{t}"; groups.append(gid); parent[gid]=tid
        h += f"<tbody id={gid}>"
        for r in range(R.randrange(1,3)):
            rid = f"r{t}{r}"; rows.append(rid); parent[rid]=gid
            h += f"<tr id={rid}>"
            for c in range(R.randrange(1,4)):
                cid = f"c{t}{r}{c}"; cells.append(cid); parent[cid]=rid
                st = f"vertical-align:{R.choice(VA)}"
                if R.random()<0.2: st += ";border:2px solid"
                span = " rowspan=2" if R.random()<0.1 else ""
                h += f"<td id={cid} style='{st}'{span}>{content(k)}</td>"; spans.append(f"s{k}"); parent[f"s{k}"]=cid; k+=1
            h += "</tr>"
        h += "</tbody></table>"
        html += h
    def anc(x, y):  # is x ancestor-or-self of y
        while y in parent:
            if y == x: return True
            y = parent[y]
        return y == x
    muts = []
    for _ in range(steps):
        m = R.randrange(12)
        if m == 0:
            c = R.choice(cells); dest = R.choice(rows + ['d0','d1'])
        elif m == 1:
            c = R.choice(rows); dest = R.choice(groups + tables + ['d0','d1'])
        elif m == 2:
            c = R.choice(groups); dest = R.choice(tables + ['d0'])
        elif m == 3:
            muts.append((R.choice(rows), R.choice(['display:block','','display:none','display:flex','vertical-align:top']))); continue
        elif m == 4:
            muts.append((R.choice(tables), R.choice(['display:block','','display:flex','border-collapse:collapse','display:inline-table','width:300px']))); continue
        elif m == 5:
            muts.append((R.choice(cells), R.choice(['vertical-align:'+R.choice(VA),'display:block','vertical-align:baseline;border:3px solid','vertical-align:middle;height:50px']))); continue
        elif m in (6,7):
            muts.append((R.choice(spans), R.choice(['@name=q','@name=z','@value=1','@width=3']))); continue
        elif m == 8:
            muts.append((R.choice(spans), R.choice(['font-size:20px','height:10px;font-size:30px','height:30px','display:block','']))); continue
        elif m == 9:
            muts.append((R.choice(groups), R.choice(['display:block','','display:table-footer-group']))); continue
        elif m == 10:
            c = R.choice(spans); dest = R.choice(cells)
        else:
            muts.append((R.choice(cells), R.choice(['@name=q','@rowspan=2','@colspan=2','@width=40']))); continue
        if anc(c, dest): continue
        parent[c] = dest; muts.append((dest, '>' + c))
    out = [html]
    for (i, v) in muts:
        if R.random() < 0.3: i = '+' + i
        out += [i, v]
    # never end with a batched one
    if len(out) > 1 and out[-2].startswith('+'): out[-2] = out[-2][1:]
    return '\t'.join(out)
print(CSS)
for _ in range(ncases): print(case())
