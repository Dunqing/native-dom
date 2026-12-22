# Process-level comparison of wall.tsv: per-process median (and p10) per side, head/base and
# head2/head (A/A) ratios, paired by round, with a bootstrap 95% interval of the mean ratio.
import json, random, statistics as st
rows = [l.rstrip('\n').split('\t') for l in open('/home/user/t973/wall.tsv') if l.strip()]
by = {}
for r, side, md5, js in rows:
    by.setdefault(int(r), {})[side] = json.loads(js)
def ratios(a, b, key):
    return [by[r][a][key] / by[r][b][key] for r in sorted(by) if a in by[r] and b in by[r]]
def ci(xs):
    random.seed(1); m = []
    for _ in range(10000):
        s = [random.choice(xs) for _ in xs]; m.append(sum(s) / len(s))
    m.sort(); return m[250], m[9750]
for key in ('median', 'p10', 'mean'):
    for side in ('head', 'base', 'head2'):
        v = [by[r][side][key] for r in sorted(by)]
        print(f"{key:6} {side:5} median-of-processes {st.median(v):8.2f} us  sd {st.stdev(v):6.2f}  min {min(v):7.2f}")
    for a, b, lab in (('head', 'base', 'head/base'), ('head2', 'head', 'A/A head2/head'), ('head2', 'base', 'head2/base')):
        x = ratios(a, b, key); lo, hi = ci(x)
        print(f"   {lab:15} mean ratio {(st.mean(x)-1)*100:+6.2f}%  95% CI [{(lo-1)*100:+6.2f}%, {(hi-1)*100:+6.2f}%]  median {(st.median(x)-1)*100:+6.2f}%")
