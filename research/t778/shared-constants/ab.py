# Summarizes ab.sh output: median of per-round medians per side, and head - base per round.
import json, statistics as st, collections, sys
for f in sys.argv[1:]:
    d = collections.defaultdict(list); node = ''
    for l in open(f):
        x = json.loads(l); d[x['root'].split('-')[-1]].append(x['setupVMMedianMs']); node = x['node']
    b, h = d['base'], d['head']; diff = [y - x for x, y in zip(b, h)]
    print(f"{node}: base {st.median(b):.2f} ms, head {st.median(h):.2f} ms, head-base median {st.median(diff):+.2f} ms, lower in {sum(x < 0 for x in diff)}/{len(diff)} rounds")
