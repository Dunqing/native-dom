#!/usr/bin/env python3
"""t835: Phase 1 table per suite: ms per file and % of busy worker CPU per step.

usage: table.py <data dir> <label>... ; reads <label>/prof (classified with
prof-steps.mjs) and <label>/trace (file count). Writes markdown to stdout and
<label>/split.json.
"""
import json, os, subprocess, sys

data = sys.argv[1]
labels = sys.argv[2:]
here = os.path.dirname(os.path.abspath(__file__))
ROWS = [
    ('worker start (Node bootstrap, Vitest worker runtime)', ['@start']),
    ('resolve: Node ESM', ['load: resolve (Node ESM)']),
    ('resolve: Node CJS', ['load: resolve (Node CJS)']),
    ('resolve: Vitest runner (RPC)', ['load: resolve (Vitest runner)']),
    ('read: fs module cache, Node load', ['load: read']),
    ('fetch: RPC and IPC', ['load: rpc']),
    ('compile: vm (inlined, vm externals)', ['load: compile (vm: inlined modules, vm-pool externals)']),
    ('compile: Node ESM', ['load: compile (Node ESM)']),
    ('compile: Node CJS', ['load: compile (Node CJS)']),
    ('link: Node ESM, vm modules', ['load: link (Node ESM)', 'load: link (vm modules)']),
    ('runner glue (wrap, request, interop)', ['load: runner glue']),
    ('evaluate: dependencies', ['eval: deps']),
    ('evaluate: Vitest runtime', ['eval: vitest']),
    ('evaluate: DOM library', ['eval: native-dom', 'eval: happy-dom']),
    ('evaluate: setup files', ['eval: setup files']),
    ('evaluate: project modules', ['eval: project']),
    ('environment setup (outside module bodies)', ['environment']),
    ('tests', ['tests', 'tests: native-dom', 'tests: happy-dom']),
    ('teardown', ['teardown']),
    ('garbage collector', ['gc']),
    ('other', ['other', 'program']),
]
LOADING = {r for r, _ in ROWS if r.split(':')[0] in ('resolve', 'read', 'fetch', 'compile', 'link', 'runner glue', 'evaluate')}

res = {}
for l in labels:
    d = os.path.join(data, l)
    out = subprocess.run(['node', f'{here}/prof-steps.mjs', '--json', f'{d}/prof'], capture_output=True, text=True).stdout
    p = json.loads(out)
    files = 0
    if os.path.isdir(f'{d}/trace') and os.listdir(f'{d}/trace'):
        files = json.loads(subprocess.run(['python3', f'{here}/trace-summary.py', f'{d}/trace', '--json'], capture_output=True, text=True).stdout)['files']
    if os.path.exists(f'{d}/files.txt'):  # file count from a separate trace run of the same side
        files = int(open(f'{d}/files.txt').read())
    cats = {k: v['ms'] for k, v in p['categories'].items()}
    # worker start: busy before the first environment sample, plus CPU spent before an
    # in-process profiler started (realm/threads sides; 0 for --cpu-prof sides)
    start = sum(v for k, v in cats.items() if k.startswith('start: ')) + p['preProfileCpuMs']
    busy = p['busyMs'] + p['preProfileCpuMs']
    rows = {}
    for name, keys in ROWS:
        ms = start if keys == ['@start'] else sum(cats.get(k, 0) for k in keys)
        rows[name] = ms
    start_split = {k[7:]: v for k, v in cats.items() if k.startswith('start: ')}
    res[l] = {'files': files, 'busyMs': busy, 'rows': rows, 'profiles': p['profiles'], 'startSplit': start_split}
    json.dump(res[l], open(f'{d}/split.json', 'w'))

print('| step | ' + ' | '.join(f'{l} ms/file | {l} %' for l in labels) + ' |')
print('|---|' + '---:|---:|' * len(labels))
for name, _ in ROWS:
    cells = []
    for l in labels:
        r = res[l]; ms = r['rows'][name]
        cells += [f"{ms / max(r['files'], 1):.1f}", f"{100 * ms / r['busyMs']:.1f}"]
    print(f'| {name} | ' + ' | '.join(cells) + ' |')
cells = []
for l in labels:
    r = res[l]; ms = sum(v for k, v in r['rows'].items() if k in LOADING)
    cells += [f"{ms / max(r['files'], 1):.1f}", f"{100 * ms / r['busyMs']:.1f}"]
print('| **module loading (resolve..evaluate)** | ' + ' | '.join(cells) + ' |')
print('| busy worker CPU, s (files) | ' + ' | '.join(f"{res[l]['busyMs']/1000:.1f} ({res[l]['files']}) | " for l in labels) + ' |')
