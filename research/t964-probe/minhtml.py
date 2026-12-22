import subprocess, sys, re
from html.parser import HTMLParser
# usage: minhtml.py cssfile casefile(one line) workdir [side]
css = open(sys.argv[1]).readline().rstrip('\n'); case = open(sys.argv[2]).read().strip('\n'); wd = sys.argv[3]
VOID = {'br','img','input','hr','col'}
def spans(h):
    class P(HTMLParser):
        def __init__(s): super().__init__(convert_charrefs=False); s.st=[]; s.out=[]
        def handle_starttag(s, t, a):
            pos = s.getpos(); off = s.rawdata and s._off()
            s.st.append((t, off))
            if t in VOID: s.st.pop()
        def _off(s):
            l, c = s.getpos(); return c  # single-line input
        def handle_endtag(s, t):
            for k in range(len(s.st)-1, -1, -1):
                if s.st[k][0] == t:
                    start = s.st[k][1]; del s.st[k:]
                    end = s.getpos()[1] + len(f"</{t}>")
                    s.out.append((start, end)); break
    p = P(); p.feed(h); return p.out
def run(cands):
    f = f"{wd}/minh.txt"; open(f, 'w').write(css + '\n' + '\n'.join(cands) + '\n')
    subprocess.run(['/home/user/probe.sh', 'head', f, f + '.out'], check=True, capture_output=True)
    return {int(l.split(' ',1)[0]) for l in open(f + '.out') if '#panic incremental' in l}
parts = case.split('\t'); html, muts = parts[0], parts[1:]
used = set(muts[0::2]) | {m[1:] for m in muts[1::2] if m.startswith('>')}
used = {u.lstrip('+') for u in used}
changed = True
while changed:
    changed = False
    cands = []
    for (a, b) in spans(html):
        seg = html[a:b]
        ids = set(re.findall(r'id=([\w]+)', seg))
        if ids & used:
            # try unwrapping only inner content removal: skip
            continue
        cands.append(html[:a] + html[b:])
    for m in re.finditer(r" style='[^']*'", html):
        cands.append(html[:m.start()] + html[m.end():])
    for m in re.finditer(r";?[a-z-]+:[^;']*", html):
        cands.append(html[:m.start()] + html[m.end():])
    cands = [c for c in dict.fromkeys(cands) if c != html]
    res = run(['\t'.join([c] + muts) for c in cands])
    for i, c in enumerate(cands):
        if i in res:
            html = c; changed = True; break
print('\t'.join([html] + muts))
