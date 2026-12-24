#!/usr/bin/env python3
"""t982: summarize one run's probes: forks, files per fork, per-file wall, RSS/heap at teardown, GC."""
import json, sys, statistics as st
def load(p):
    try: return [json.loads(x) for x in open(p)]
    except FileNotFoundError: return []
for base in sys.argv[1:]:
    P = load(base + '.procs.jsonl'); F = load(base + '.files.jsonl')
    starts = {p['pid']: p for p in P if p['ev'] == 'start' and p['role'] == 'child'}
    exits = {p['pid']: p for p in P if p['ev'] == 'exit' and p['role'] == 'child'}
    main = [p for p in P if p['ev'] == 'exit' and p['role'] == 'main']
    byproc = {}
    for f in F: byproc.setdefault((f['pid'], f['tid']), []).append(f)
    fdur = [f['end'] - f['start'] for f in F]
    ex = list(exits.values())
    def med(xs): return round(st.median(xs)) if xs else None
    out = {
      'run': base.split('/')[-1], 'files': len(F), 'child_forks': len(starts), 'workers_with_files': len(byproc),
      'files_per_worker_med': med([len(v) for v in byproc.values()]),
      'file_ms_med': med(fdur), 'file_ms_sum_s': round(sum(fdur) / 1000),
      'teardown_rss_med': med([f['rss_mb'] for f in F]), 'teardown_rss_max': max([f['rss_mb'] for f in F] or [0]),
      'teardown_heap_med': med([f['heap_mb'] for f in F]), 'teardown_heap_max': max([f['heap_mb'] for f in F] or [0]),
      'fork_cpu_s_sum': round(sum(e['cpu_ms'] for e in ex) / 1000), 'fork_life_ms_med': med([e['life_ms'] for e in ex]),
      'fork_gc_s_sum': round(sum(e['gc_ms'] for e in ex) / 1000, 1), 'fork_gc_major_s_sum': round(sum(e['gc_major_ms'] for e in ex) / 1000, 1),
      'main_cpu_s': round(sum(e['cpu_ms'] for e in main) / 1000), 'main_gc_s': round(sum(e['gc_ms'] for e in main) / 1000, 1),
    }
    print(json.dumps(out))
