import json,glob,os,sys
rows={}
for side in ('base','head'):
    for f in glob.glob(f'/tmp/claude-0/s/004737308261/scratchpad/cmp/{side}/*.json'):
        name=os.path.basename(f)[:-5]
        d=json.load(open(f)); r=d['results'][0] if d['results'] else {}
        t=r.get('tests') or {}
        rows.setdefault(name,{})[side]=(r.get('exitCode'),t.get('passed'),t.get('failed'),t.get('skipped'),t.get('total'),sorted(r.get('failedTests') or []),r.get('unhandledErrors'))
print('| suite-pool | v0.0.13 exit/pass/fail/skip | head exit/pass/fail/skip | new failures at head | fixed at head |')
print('|---|---|---|---|---|')
for k in sorted(rows):
    b=rows[k].get('base'); h=rows[k].get('head')
    fmt=lambda x: '-' if not x else f'{x[0]}/{x[1]}/{x[2]}/{x[3]}'+(' unhandled' if x[6] else '')
    new=sorted(set(h[5])-set(b[5])) if b and h else []
    fixed=sorted(set(b[5])-set(h[5])) if b and h else []
    print(f'| {k} | {fmt(b)} | {fmt(h)} | {len(new)} | {len(fixed)} |')
    for n in new: print('  NEW:',k,n, file=sys.stderr)
    for n in fixed: print('  FIXED:',k,n, file=sys.stderr)
