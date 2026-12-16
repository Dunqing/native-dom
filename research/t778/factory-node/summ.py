# Median of factoryMedianMs per (node, flags) over rounds. Usage: summ.py <jsonl>
import json, sys, collections, statistics as st
d = collections.defaultdict(list); w = collections.defaultdict(list)
for l in open(sys.argv[1]):
    x = json.loads(l)
    if 'fail' in x: print('FAIL', x['fail']); continue
    k = (x['flags'] or '-', x['node']); d[k].append(x['factoryMedianMs']); w[k].append(x['windowMedianMs'])
for k in sorted(d): print(f'{k[0]:40s} {k[1]:9s} factory {st.median(d[k]):6.2f} ms {d[k]}  window {st.median(w[k]):5.2f}')
