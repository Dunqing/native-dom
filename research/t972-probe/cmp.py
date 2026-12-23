import sys, glob, re, collections, json
# usage: cmp.py <mode> <prefix>... : per case, distance of head's and main's final geometry from
# Chromium 159 (sum over ids of |d| for coordinates off by more than 1px, missing box 100),
# head-only incremental failures, and per element of each worse case the ids head gets
# further from Chromium than main. Writes worse.json.


def geo(s):
    return {k: (tuple(float(x) for x in v.split(', ')) if v else (0., 0., 0., 0.))
            for k, _, v in re.findall(r'(\w+)=(None|Some\(\(([^)]*)\)\))', s)}


def load(pre, side, mode):
    d, st = {}, {}
    for p in sorted(glob.glob(f'out/{pre}.[0-9][0-9].{side}.{mode}')):
        base = int(re.search(r'\.(\d\d)\.', p).group(1)) * 50
        for l in open(p):
            f = l.rstrip('\n').split('\t')
            if len(f) < 3:
                continue
            d[base + int(f[0])] = geo(f[2])
            st[base + int(f[0])] = f[1]
    return d, st


def load_chrome(pre):
    d = {}
    for l in open(f'chrome/{pre}.chrome'):
        f = l.rstrip('\n').split('\t')
        if len(f) >= 3:
            d[int(f[0])] = geo(f[2])
    return d


def edist(v, w):
    if w is None:
        return 100.
    return sum(abs(x - y) for x, y in zip(v, w) if abs(x - y) > 1)


mode = sys.argv[1]
tot = collections.Counter()
worse = []
for pre in sys.argv[2:]:
    c = load_chrome(pre)
    h, hs = load(pre, 'head', mode)
    m, ms = load(pre, 'main', mode)
    for n in c:
        if n not in h or n not in m:
            tot['missing'] += 1
            continue
        tot['cases'] += 1
        hf, mf = hs[n] != 'ok', ms[n] != 'ok'
        tot['head_fail'] += hf
        tot['main_fail'] += mf
        if hf and not mf:
            tot['head_only_fail'] += 1
            print('head-only', pre, n, hs[n][:160])
        dh = sum(edist(v, h[n].get(k)) for k, v in c[n].items())
        dm = sum(edist(v, m[n].get(k)) for k, v in c[n].items())
        tot['head_off'] += sum(edist(v, h[n].get(k)) > 0 for k, v in c[n].items())
        tot['main_off'] += sum(edist(v, m[n].get(k)) > 0 for k, v in c[n].items())
        if dh > dm + 1:
            tot['head_worse'] += 1
            els = [(k, c[n][k], h[n].get(k), m[n].get(k)) for k in c[n]
                   if edist(c[n][k], h[n].get(k)) > edist(c[n][k], m[n].get(k)) + 1]
            worse.append(dict(pre=pre, n=n, dh=round(dh, 1), dm=round(dm, 1), els=els))
        elif dm > dh + 1:
            tot['head_better'] += 1
        else:
            tot['same'] += 1
print(dict(tot))
json.dump(worse, open(f'worse.{mode}.{sys.argv[2][0]}.json', 'w'))
for w in worse:
    print('worse', w['pre'], w['n'], w['dh'], w['dm'], len(w['els']), [e[0] for e in w['els']][:8])
