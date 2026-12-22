# t859: diff two V8 heap snapshots by (type, name): count and self size. usage: snapdiff.py a b [top]
import json, sys, collections
def load(p):
    d = json.load(open(p)); m = d['snapshot']['meta']; f = m['node_fields']; n = len(f)
    types = m['node_types'][0]; strings = d['strings']; nodes = d['nodes']
    ti, ni, si = f.index('type'), f.index('name'), f.index('self_size')
    agg = collections.defaultdict(lambda: [0, 0])
    for i in range(0, len(nodes), n):
        t = types[nodes[i + ti]]; name = strings[nodes[i + ni]]
        if t in ('string', 'concatenated string', 'sliced string'): name = '(string)'
        elif t == 'code': name = '(code)'
        elif t in ('number', 'hidden', 'array') and len(name) > 40: name = name[:40]
        a = agg[(t, name[:80])]; a[0] += 1; a[1] += nodes[i + si]
    return agg
a, b = load(sys.argv[1]), load(sys.argv[2]); top = int(sys.argv[3]) if len(sys.argv) > 3 else 30
rows = [(k, b[k][0] - a.get(k, [0, 0])[0], b[k][1] - a.get(k, [0, 0])[1]) for k in b]
rows.sort(key=lambda r: -r[2])
print(f"total self-size delta {sum(r[2] for r in rows)}")
for k, c, s in rows[:top]: print(f"{s:>10} {c:>7}  {k[0]:<12} {k[1]}")
