import subprocess, sys, re
# usage: mini.py side casefile(css line + 1 case) workdir  -> prints minimized case
# predicate: debug verify panics with the same panic kind and box tag as the original
side, src, wd = sys.argv[1], sys.argv[2], sys.argv[3]
css, case = open(src).read().split('\n')[:2]
def sig(msg):
    m = re.search(r"#panic (.{0,60}?)(?: in the layout of box| at)?.*?Atom\('(\w+)'", msg)
    return (re.sub(r'\d+','N',msg[:80]), m.group(2) if m else None)
def run(cases):
    f = f"{wd}/min.txt"; open(f, 'w').write(css + '\n' + '\n'.join(cases) + '\n')
    subprocess.run(['/home/user/probe.sh', side, f, f + '.out'], check=True, capture_output=True)
    res = {}
    for l in open(f + '.out'):
        k, rest = l.split(' ', 1)
        if rest.startswith('#panic'): res[int(k)] = sig(rest)
    return res
target = run([case]).get(0)
assert target, 'no panic'
parts = case.split('\t'); html = parts[0]; muts = list(zip(parts[1::2], parts[2::2]))
def enc(h, ms):
    ms = list(ms)
    if ms and ms[-1][0].startswith('+'): ms[-1] = (ms[-1][0][1:], ms[-1][1])
    return '\t'.join([h] + [x for p in ms for x in p])
def ok(res, i): return res.get(i) == target
changed = True
while changed:
    changed = False
    cands = [muts[:i] + muts[i+1:] for i in range(len(muts))]
    cands += [muts[:i] + [(muts[i][0].lstrip('+'), muts[i][1])] + muts[i+1:] for i in range(len(muts)) if muts[i][0].startswith('+')]
    res = run([enc(html, c) for c in cands])
    for i, c in enumerate(cands):
        if ok(res, i): muts = c; changed = True; break
    if changed: continue
    used = {m[0].lstrip('+') for m in muts} | {m[1][1:] for m in muts if m[1].startswith('>')}
    hc = []
    # remove elements (balanced tags) not containing used ids
    for m in re.finditer(r"<(\w+)[^>]*>", html):
        tag = m.group(1); start = m.start(); depth = 0
        for t in re.finditer(r"<(/?)(\w+)[^>]*>", html[start:]):
            if t.group(2) != tag: continue
            depth += -1 if t.group(1) else 1
            if depth == 0:
                end = start + t.end(); seg = html[start:end]
                if not (set(re.findall(r'id=(\w+)', seg)) & used): hc.append(html[:start] + html[end:])
                # unwrap: keep content
                inner = re.sub(r"^<[^>]*>|</\w+>$", '', seg)
                hc.append(html[:start] + inner + html[end:]) if tag not in ('table','tbody','tr','td') else None
                break
    for m in re.finditer(r" (style|rowspan)=('[^']*'|\d+)", html): hc.append(html[:m.start()] + html[m.end():])
    for m in re.finditer(r";?[a-z-]+:[^;']*", html): hc.append(html[:m.start()] + html[m.end():])
    hc = [c for c in dict.fromkeys(hc) if c != html]
    res = run([enc(c, muts) for c in hc])
    for i, c in enumerate(hc):
        if ok(res, i): html = c; changed = True; break
print(enc(html, muts)); print('sig', target, file=sys.stderr)
