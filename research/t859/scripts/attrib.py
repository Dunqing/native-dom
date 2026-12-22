# t859: per-run, per-process memory attribution from mem-sampler files. usage: attrib.py <data/mem> [suite-filter]
import json, os, sys, statistics, glob, collections
root = sys.argv[1]; flt = sys.argv[2] if len(sys.argv) > 2 else ''
M = lambda x: (x or 0) / 2**20
def procs(d):
    out = {}
    for f in glob.glob(f'{d}/procs/*.json'):
        try: j = json.load(open(f))
        except Exception: continue
        if j.get('thread'): THREADS.setdefault(d, []).append(j); continue
        out[j['pid']] = j
    return out
THREADS = {}
def split(p):
    s = p.get('peak', {}); sm = s.get('smaps') or {}
    mi = sm.get('anon-mimalloc?', 0); code = sum(v for k, v in sm.items() if k in ('node-binary', 'shared-libs', 'other-file') or k.startswith('binding:'))
    rust = s.get('rustLive') or 0
    return dict(pss=M(s.get('pss')), v8=M(s.get('v8Physical')), v8used=M(s.get('v8Used')), rust=M(rust), mislack=M(max(mi - rust, 0)) if mi else 0.0,
                mi=M(mi), code=M(code), brk=M(sm.get('brk-heap', 0)), anonOther=M(sm.get('anon', 0) - s.get('v8Physical', 0)), glibcArena=M(sm.get('anon-glibc-arena?', 0)),
                ctx=s.get('contexts'), detached=s.get('detached'), smaps=bool(sm))
rows = collections.defaultdict(list)
for d in sorted(glob.glob(f'{root}/*')):
    tag = os.path.basename(d)
    if not os.path.isdir(d) or flt not in tag or (tag.endswith('-r0') and not os.environ.get('R0')): continue
    ps = procs(d)
    rootp = [p for p in ps.values() if any('vitest' in a or 'jest' in a for a in p['argv'][:2]) and not p['worker']]
    rootpid = {p['pid'] for p in rootp}
    workers = [p for p in ps.values() if p['ppid'] in rootpid or (p['worker'] and p['pid'] not in rootpid)]
    try: rep = json.load(open(f'{d}/report.json')); summ = rep['summaries'][0] if isinstance(rep.get('summaries'), list) else None
    except Exception: rep, summ = None, None
    ws = [split(w) for w in workers if (w.get('peak') or {}).get('smaps')]
    main = [split(p) for p in rootp]
    key = tag.rsplit('-r', 1)[0]
    rows[key].append(dict(tag=tag, n=len(ws), main=main, ws=ws, dir=d))
def med(xs): return statistics.median(xs) if xs else 0
print('threads pool: thread v8 = sum and max of per-thread peak V8 physical MB')
print(f"{'run':38} {'nW':>3} | worker median MB: {'pss':>5} {'v8':>5} {'rust':>5} {'miSlk':>5} {'code':>5} {'brk':>5} {'anonOt':>6} | max-worker pss v8 rust | main pss v8")
for key, runs in rows.items():
    for r in runs:
        ws = r['ws']; f = lambda k: med([w[k] for w in ws])
        mx = max(ws, key=lambda w: w['pss']) if ws else None
        mn = max(r['main'], key=lambda w: w['pss']) if r['main'] else None
        print(f"{r['tag']:38} {r['n']:>3} | {f('pss'):>23.0f} {f('v8'):>5.0f} {f('rust'):>5.1f} {f('mislack'):>5.1f} {f('code'):>5.1f} {f('brk'):>5.1f} {f('anonOther'):>6.1f} | "
              + (f"{mx['pss']:>5.0f} {mx['v8']:>4.0f} {mx['rust']:>5.1f}" if mx else '-') + ' | ' + (f"{mn['pss']:>5.0f} {mn['v8']:>4.0f} anon {mn['anonOther']+mn['v8']:>5.0f} mi {mn['mi']:>5.1f} rust {mn['rust']:>5.1f} brk {mn['brk']:>5.1f} code {mn['code']:>5.1f}" if mn else '-')
              + (lambda t: f" | threads {len(t)} v8 sum {sum(M(x['peak']['v8Physical']) for x in t):.0f} max {max(M(x['peak']['v8Physical']) for x in t):.0f}" if t else '')(THREADS.get(r['dir'], [])))
