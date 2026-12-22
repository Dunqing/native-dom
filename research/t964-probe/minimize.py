import subprocess, sys
# usage: minimize.py casefile lineno(1-based, case index n -> line n+2) workdir
src, n, wd = sys.argv[1], int(sys.argv[2]), sys.argv[3]
lines = open(src).read().split('\n')
css, case = lines[0], lines[n + 1]
parts = case.split('\t'); html = parts[0]; muts = list(zip(parts[1::2], parts[2::2]))
def run(cands):
    f = f"{wd}/min.txt"; open(f, 'w').write(css + '\n' + '\n'.join(cands) + '\n')
    subprocess.run(['/home/user/probe.sh', 'head', f, f + '.out'], check=True, capture_output=True)
    res = {}
    for l in open(f + '.out'):
        k, rest = l.split(' ', 1)
        if rest.startswith('#panic incremental'): res[int(k)] = True
    return res
def enc(ms):
    ms = list(ms)
    if ms and ms[-1][0].startswith('+'): ms[-1] = (ms[-1][0][1:], ms[-1][1])
    return '\t'.join([html] + [x for p in ms for x in p])
changed = True
while changed:
    changed = False
    cands = [muts[:i] + muts[i+1:] for i in range(len(muts))]
    # also try unbatching
    cands += [muts[:i] + [(muts[i][0].lstrip('+'), muts[i][1])] + muts[i+1:] for i in range(len(muts)) if muts[i][0].startswith('+')]
    res = run([enc(c) for c in cands])
    for i, c in enumerate(cands):
        if res.get(i):
            muts = c; changed = True; break
print(enc(muts))
