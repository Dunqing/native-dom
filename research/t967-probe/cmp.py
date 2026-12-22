import sys, re, collections
# usage: cmp.py seedname... ; per seed, cases with verify panics / fresh diffs on head vs main
def ids(path, tag):
    out = {}
    for l in open(path):
        p = l.split(' ', 2)
        if len(p) > 1 and p[1] == tag: out.setdefault(int(p[0]), l.strip())
    return out
def final(path):
    g = collections.defaultdict(dict)
    for l in open(path):
        p = l.split()
        if len(p) >= 2 and not p[1].startswith('#'): g[int(p[0])][p[1]] = tuple(p[2:])
    return g
tot = collections.Counter()
for s in sys.argv[1:]:
    hv, mv = ids(f'out/{s}.head.verify', '#panic'), ids(f'out/{s}.main.verify', '#panic')
    hf, mf = ids(f'out/{s}.head.fresh', '#diff'), ids(f'out/{s}.main.fresh', '#diff')
    hd = set(hv) | set(hf); md = set(mv) | set(mf)
    head_only = sorted(hd - md); main_only = sorted(md - hd)
    print(s, 'head verify', len(hv), 'main verify', len(mv), 'head fresh', len(hf), 'main fresh', len(mf), 'head-only', head_only, 'main-only', main_only)
    tot['head'] += len(hd); tot['main'] += len(md); tot['both'] += len(hd & md); tot['head_only'] += len(head_only)
    tot['verify_head_only'] += len(set(hv)-set(mv)); tot['fresh_head_only'] += len(set(hf)-set(mf))
print(dict(tot))
