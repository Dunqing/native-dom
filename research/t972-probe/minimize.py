#!/usr/bin/env python3
"""t972 minimizer: reduces a gen968-format case while head (rebased t971 head) has more boxes
off Chromium 159 (>1px) than main (18024db), or, with KEEP=<id>, while box <id> is off on head
and right on main. Candidates go to the release probe binaries in batches; Chromium runs in a
persistent page (chromesrv.js).

usage: minimize.py <css-file-or-cases.txt> <line-index> <out> [static]
"""
import json, os, re, subprocess, sys, tempfile
from html.parser import HTMLParser

P = '/home/user/p972'
BIN = {s: open(f'{P}/binrel.{s}').read().strip() for s in ('head', 'main')}
VOID = {'col', 'br', 'img', 'input', 'wbr', 'hr'}
KEEP = os.environ.get('KEEP')
CMP_ID = os.environ.get('CMP_ID')  # restrict the count to this id's subtree? (unused)


class Node:
    def __init__(self, tag, attrs):
        self.tag, self.attrs, self.kids = tag, attrs, []  # kids: Node or str


class Parser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.root = Node('#root', [])
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        n = Node(tag, attrs)
        self.stack[-1].kids.append(n)
        if tag not in VOID:
            self.stack.append(n)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].kids.append(Node(tag, attrs))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return

    def handle_data(self, d):
        self.stack[-1].kids.append(d)

    def handle_entityref(self, name):
        self.stack[-1].kids.append(f'&{name};')


def ser(n):
    if isinstance(n, str):
        return n
    if n.tag == '#root':
        return ''.join(ser(k) for k in n.kids)
    a = ''.join(f" {k}" if v is None else (f" {k}={v}" if re.fullmatch(r'[\w.%-]+', v) else f" {k}='{v}'") for k, v in n.attrs)
    if n.tag in VOID:
        return f'<{n.tag}{a}>'
    return f'<{n.tag}{a}>' + ''.join(ser(k) for k in n.kids) + f'</{n.tag}>'


def parse(html):
    p = Parser()
    p.feed(html)
    return p.root


def nid(n):
    return dict(n.attrs).get('id') if not isinstance(n, str) else None


def walk(n, parent=None):
    if isinstance(n, str):
        return
    yield n, parent
    for k in n.kids:
        yield from walk(k, n)


def ids_of(n):
    return {nid(x) for x, _ in walk(n) if nid(x)}


def geo(s):
    return {k: (tuple(float(x) for x in v.split(', ')) if v else None)
            for k, _, v in re.findall(r'(\w+)=(None|Some\(\(([^)]*)\)\))', s)}


def edist(v, w):
    if v is None or w is None:
        return 0. if v == w else 100.
    return sum(abs(x - y) for x, y in zip(v, w) if abs(x - y) > 1)


class Chrome:
    def __init__(self):
        self.p = subprocess.Popen(['node', f'{P}/chromesrv.js'], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, text=True, cwd=P)

    def run(self, css, line):
        self.p.stdin.write(json.dumps({'css': css, 'line': line}) + '\n')
        self.p.stdin.flush()
        return self.p.stdout.readline().rstrip('\n')


def native(side, css, lines):
    with tempfile.TemporaryDirectory(dir='/tmp/claude-0/s/026717486614/scratchpad') as d:
        open(f'{d}/c.txt', 'w').write(css + '\n' + '\n'.join(lines) + '\n')
        subprocess.run([BIN[side], '--ignored', '--exact', 'layout::tests::zz_t968', '-q'],
                       env={**os.environ, 'T968_CASES': f'{d}/c.txt', 'T968_OUT': f'{d}/o.txt',
                            'T968_MODE': 'plain'},
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
        out = {}
        if os.path.exists(f'{d}/o.txt'):
            for l in open(f'{d}/o.txt'):
                f = l.rstrip('\n').split('\t')
                if len(f) >= 3 and f[1] == 'ok':
                    out[int(f[0])] = geo(f[2])
        return out


def score(c, h, m):
    """(head off count, main off count, keep-ok)"""
    oh = sum(edist(v, h.get(k)) > 0 for k, v in c.items())
    om = sum(edist(v, m.get(k)) > 0 for k, v in c.items())
    keep = True
    if KEEP:
        keep = KEEP in c and edist(c[KEEP], m.get(KEEP)) == 0 and edist(c[KEEP], h.get(KEEP)) > 0
    return oh, om, keep


def holds(chrome, css, cands):
    """index of the first candidate line that holds, else None"""
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(2) as ex:
        fh = ex.submit(native, 'head', css, cands)
        fm = ex.submit(native, 'main', css, cands)
        cg = []
        for line in cands:
            cg.append(chrome.run(css, line))
        h, m = fh.result(), fm.result()
    for i, line in enumerate(cands):
        if i not in h or i not in m or cg[i] == 'ERR':
            continue
        oh, om, keep = score(geo(cg[i]), h[i], m[i])
        if oh > om and keep:
            return i
    return None


def op_ids(op):
    f = op.split('|')
    k = f[0]
    if k in ('s', 'a', 'r', 'rm', 'tx'):
        return [f[1]]
    if k == 'ap':
        return [f[1], f[2]]
    if k == 'ib':
        return [f[1], f[2], f[3]]
    return []


def join(html, steps):
    return html + ('\t' + '\t'.join(steps) if steps else '')


def candidates(html, steps):
    """yield (html, steps) reductions, biggest first"""
    # drop steps
    for i in range(len(steps) - 1, -1, -1):
        yield html, steps[:i] + steps[i + 1:]
    # drop ops
    for i, st in enumerate(steps):
        ops = st.split(' ;; ')
        if len(ops) > 1:
            for j in range(len(ops)):
                yield html, steps[:i] + [' ;; '.join(ops[:j] + ops[j + 1:])] + steps[i + 1:]
    root = parse(html)
    nodes = [(n, p) for n, p in walk(root) if p is not None]

    def without(gone):
        st2 = []
        for st in steps:
            ops = [o for o in st.split(' ;; ') if o and not (set(op_ids(o)) & gone)]
            st2.append(' ;; '.join(ops))
        return [s for s in st2 if s]
    # remove subtrees
    for n, p in nodes:
        i = p.kids.index(n)
        p.kids.pop(i)
        yield ser(root), without(ids_of(n))
        p.kids.insert(i, n)
    # unwrap
    for n, p in nodes:
        if n.tag in VOID:
            continue
        i = p.kids.index(n)
        p.kids[i:i + 1] = n.kids
        yield ser(root), without({nid(n)} if nid(n) else set())
        p.kids[i:i + len(n.kids)] = [n]
    # attributes and style declarations
    for n, p in nodes:
        for ai, (k, v) in enumerate(list(n.attrs)):
            if k == 'id':
                continue
            if k == 'style' and v and ';' in v:
                decls = v.split(';')
                for di in range(len(decls)):
                    n.attrs[ai] = (k, ';'.join(decls[:di] + decls[di + 1:]))
                    yield ser(root), steps
                n.attrs[ai] = (k, v)
            n.attrs.pop(ai)
            yield ser(root), steps
            n.attrs.insert(ai, (k, v))
    # text
    for n, p in nodes:
        for ki, k in enumerate(n.kids):
            if isinstance(k, str) and len(k) > 1:
                n.kids[ki] = k[:1] if k.strip() else ''
                yield ser(root), steps
                n.kids[ki] = 'x'
                yield ser(root), steps
                n.kids[ki] = k
    # declarations in s ops
    for i, st in enumerate(steps):
        ops = st.split(' ;; ')
        for j, o in enumerate(ops):
            f = o.split('|')
            if f[0] == 's' and ';' in f[2]:
                decls = f[2].split(';')
                for di in range(len(decls)):
                    o2 = '|'.join(f[:2] + [';'.join(decls[:di] + decls[di + 1:])])
                    yield html, steps[:i] + [' ;; '.join(ops[:j] + [o2] + ops[j + 1:])] + steps[i + 1:]


def minimize(css, line, chrome, batch=24):
    html, *steps = line.split('\t')
    if holds(chrome, css, [line]) is None:
        return None
    while True:
        progressed = False
        gen = candidates(html, steps)
        while True:
            chunk = []
            for c in gen:
                cand = join(*c)
                if len(cand) < len(join(html, steps)):
                    chunk.append(c)
                if len(chunk) >= batch:
                    break
            if not chunk:
                break
            i = holds(chrome, css, [join(*c) for c in chunk])
            if i is not None:
                html, steps = chunk[i]
                progressed = True
                break
        if not progressed:
            return join(html, steps)


if __name__ == '__main__':
    src, idx, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    L = [l for l in open(src).read().split('\n')]
    css, cases = L[0], [l for l in L[1:] if l.strip()]
    ch = Chrome()
    r = minimize(css, cases[idx], ch)
    open(out, 'w').write(css + '\n' + (r or 'NOT-REPRODUCED') + '\n')
    print(out, len(r) if r else None)
