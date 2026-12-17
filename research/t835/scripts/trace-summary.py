#!/usr/bin/env python3
"""t835: summarizes VITEST_T835_TRACE output (one JSONL per worker process).

usage: trace-summary.py <trace dir> [--json]
Repeat share: a module load repeats earlier work when the same module id was
already loaded by an earlier file of the run (run-wide) or of the same worker
process (in-worker). Order-free: repeats = loads - distinct modules.
"""
import json, os, sys
from collections import Counter, defaultdict

d = sys.argv[1]
rows = []
for f in os.listdir(d):
    if f.endswith('.jsonl'):
        for line in open(os.path.join(d, f)):
            rows.append(json.loads(line))
# thread pools: the trace can't see the file path, but each isolated worker thread
# runs one file, so a worker thread's row stands for its file (thread 0 is the main one)
files0 = [r for r in rows if r['file'] != '<none>' or (isinstance(r['pid'], str) and not r['pid'].endswith('-0'))]
# debounced flushes split one file into several rows: merge by (worker, file)
merged = {}
for r in files0:
    k = (r['pid'], r['file'])
    if k not in merged:
        merged[k] = dict(r, fetch=list(r['fetch']), inline=list(r['inline']), external=list(r['external']))
    else:
        m = merged[k]
        m['fetch'] += r['fetch']; m['inline'] += r['inline']; m['external'] += r['external']
        m['resolveCount'] += r['resolveCount']; m['resolveMs'] += r['resolveMs']
files = list(merged.values())
n = len(files)
src = Counter()
src_bytes = Counter()
inline_loads = 0; inline_bytes = 0; ext_loads = 0
read = wrap = compile_ = resolve = fetch_wall = ext_wall = 0.0
resolve_n = 0; hits = 0
run_inline = Counter(); run_inline_bytes = {}
run_ext = Counter()
per_worker = defaultdict(lambda: [Counter(), Counter()])
pids = set()
for r in files:
    pids.add(r['pid'])
    resolve += r['resolveMs']; resolve_n += r['resolveCount']
    for id_, s, b, wall, rd in r['fetch']:
        src[s] += 1; src_bytes[s] += b; fetch_wall += wall; read += rd
    for id_, b, w, c, h in r['inline']:
        inline_loads += 1; inline_bytes += b; wrap += w; compile_ += c; hits += h
        run_inline[id_] += 1; run_inline_bytes[id_] = b
        per_worker[r['pid']][0][id_] += 1
    for id_, wall in r['external']:
        ext_loads += 1; ext_wall += wall; run_ext[id_] += 1
        per_worker[r['pid']][1][id_] += 1

def share(total, distinct):
    return round(100 * (1 - distinct / total), 1) if total else None

rep_bytes = sum(b * (run_inline[i] - 1) for i, b in run_inline_bytes.items())
w_inline_total = sum(sum(c.values()) for c, _ in per_worker.values())
w_inline_distinct = sum(len(c) for c, _ in per_worker.values())
w_ext_total = sum(sum(e.values()) for _, e in per_worker.values())
w_ext_distinct = sum(len(e) for _, e in per_worker.values())
out = {
    'files': n,
    'workers': len(pids),
    'per_file': {
        'fetches': round(sum(src.values()) / n, 1),
        'inlined_modules': round(inline_loads / n, 1),
        'inlined_kb': round(inline_bytes / n / 1024, 1),
        'external_imports': round(ext_loads / n, 1),
        'resolve_rpcs': round(resolve_n / n, 1),
    },
    'fetch_sources': {k: v for k, v in src.most_common()},
    'sum_ms': {
        'fs_cache_read_and_split (sync)': round(read),
        'wrap (sync)': round(wrap),
        'compile vm.Script/runInThisContext (sync)': round(compile_),
        'resolve RPC (wall, overlapping)': round(resolve),
        'fetch (wall, overlapping)': round(fetch_wall),
        'external import() (wall, inclusive of Node loading and evaluation)': round(ext_wall),
    },
    'per_file_ms': {
        'read': round(read / n, 2), 'wrap': round(wrap / n, 2), 'compile': round(compile_ / n, 2),
    },
    'vm_script_cache_hits': hits,
    'distinct_inlined_modules': len(run_inline),
    'repeat_pct_run': {
        'inlined_loads': share(inline_loads, len(run_inline)),
        'inlined_bytes': round(100 * rep_bytes / inline_bytes, 1) if inline_bytes else None,
        'external_imports': share(ext_loads, len(run_ext)),
    },
    'repeat_pct_in_worker': {
        'inlined_loads': share(w_inline_total, w_inline_distinct),
        'external_imports': share(w_ext_total, w_ext_distinct),
    },
}
print(json.dumps(out, indent=None if '--json' in sys.argv else 1))
