#!/usr/bin/env python3
"""t835: summarizes node-load-count.mjs output: modules Node's loader loaded per
worker (process or thread), bytes, sync hook-timed resolve/load ms, and the share
that repeats a module an earlier worker of the run already loaded."""
import json, os, sys
from collections import Counter
d = sys.argv[1]
ws = []
for f in os.listdir(d):
    j = json.load(open(os.path.join(d, f)))
    if 'vitest/dist/workers' not in (j.get('argv1') or '') and not f.endswith(tuple(f'-{i}.json' for i in range(1, 100000))) :
        pass
    ws.append((f, j))
# keep Vitest workers: forks (argv1 is a worker entry) or worker threads (tid > 0)
ws = [(f, j) for f, j in ws if 'vitest/dist/workers' in (j.get('argv1') or '') or not f.endswith('-0.json')]
seen = Counter(); size = {}
loads = resolves = 0; lms = rms = 0.0
for f, j in ws:
    resolves += j['resolveN']; rms += j['resolveMs']
    for url, (b, ms) in j['loads']:
        seen[url] += 1; size[url] = b; loads += 1; lms += ms
n = len(ws)
kinds = Counter()
for u, c in seen.items():
    k = 'vitest' if '/vitest/' in u or '/@vitest/' in u else 'vite' if '/vite/' in u else 'native-dom' if 'native-dom' in u and 'realworld/' not in u.split('node_modules')[0][-20:] and '@native-dom' in u else 'happy-dom' if 'happy-dom' in u else 'node:' if u.startswith('node:') else 'deps' if 'node_modules' in u else 'project'
    kinds[k] += c
print(json.dumps({
    'workers': n,
    'modules_per_worker': round(loads / n, 1),
    'kb_per_worker': round(sum(size[u] * c for u, c in seen.items()) / n / 1024, 1),
    'resolves_per_worker': round(resolves / n, 1),
    'hook_timed_ms_per_worker': {'resolve': round(rms / n, 1), 'load': round(lms / n, 1)},
    'distinct_modules_run': len(seen),
    'repeat_pct_run': round(100 * (1 - len(seen) / loads), 1),
    'loads_per_worker_by_kind': {k: round(v / n, 1) for k, v in kinds.most_common()},
}))
