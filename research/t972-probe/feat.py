import glob,re,os,collections,sys
VA=r"(vertical-align:(baseline|sub|super|text-top|text-bottom|-?\d+px)|valign=baseline)"
def feats(s):
    f=set()
    html,*steps=s.split('\t'); st='\t'.join(steps)
    if 'border-collapse:collapse' in s: f.add('collapse')
    if re.search(r"<t[dh][^>]*"+VA, s) or re.search(r"\|(e\d+)\|[^\t]*"+VA, st): f.add('aligncell')
    if re.search(r"<t[dh][^>]*>(?:(?!</t[dh]>).)*<table", html) or re.search(r'ap\|e\d+\|e\d+|ib\|', st): f.add('nested_or_move')
    if re.search(r"<t[dh][^>]*>(?:(?!</t[dh]>).)*<table", html): f.add('nested')
    if re.search(r"<(tr|tbody|thead|tfoot)[^>]*display:(block|flex|grid|inline|inline-block|flow-root)", s) or re.search(r"\|s\|e\d+\|[^|]*display:(block|flex)", st): f.add('nonpart')
    if re.search(r"<table[^>]*>(\s*<(canvas|b |b>|span|div|b id))", html) or re.search(r"<table[^>]*>[^<]+", html): f.add('anon_in_table')
    if re.search(r"<tr[^>]*>(<table|<canvas|<b |<div|[^<])", html) or re.search(r"<(tbody|thead|tfoot)[^>]*>(<td|<th|<table|<canvas|<b |<div)", html): f.add('anon_in_row_or_group')
    if 'class=tall' in s or 'class=ovf' in s: f.add('overflowline')
    if 'rowspan' in s: f.add('rowspan')
    if 'colspan' in s: f.add('colspan')
    if '<caption' in s: f.add('caption')
    if 'inline-table' in s: f.add('inline-table')
    if steps and any(x for x in steps): f.add('incremental')
    return f
rows=[]
for p in sorted(glob.glob('min/*.txt')):
    s=open(p).read().split('\n')[1]
    if s=='NOT-REPRODUCED': rows.append((os.path.basename(p)[:-4],{'notrepro'},s)); continue
    rows.append((os.path.basename(p)[:-4],feats(s),s))
c=collections.Counter(frozenset(f-{'nested_or_move','incremental'}) for _,f,_ in rows)
for k,v in c.most_common(40): print(v,sorted(k))
