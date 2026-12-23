import re,sys,json,collections
exec(open('/home/user/p972/feat.py').read().split("c=collections.Counter")[0])
def cls(n,f,s):
    g=f-{'nested_or_move','incremental'}
    html,*steps=s.split('\t'); st='\t'.join(steps)
    if 'notrepro' in f: return 'NR'
    tdblock=re.search(r"<t[dh][^>]*display:(inline-block|block|flex)", s) or re.search(r"\|s\|e\d+\|display:(inline-block|block)", st)
    moved_into_rowish=re.search(r"(ap|ib)\|e\d+\|e\d+", st)
    if 'collapse' in g and 'colspan' in g and not ({'nonpart','anon_in_row_or_group','anon_in_table'}&g) and not tdblock: return 'C4'
    if 'collapse' in g and (({'nonpart','anon_in_row_or_group','anon_in_table'}&g) or tdblock or moved_into_rowish): return 'C1'
    if 'aligncell' in g and 'nested' in g: return 'C2'
    if 'aligncell' in g and ('overflowline' in g or re.search(r"display:(flex|grid)", s)): return 'C3'
    return '?'
out=collections.defaultdict(list)
for n,f,s in rows: out[cls(n,f,s)].append(n)
for k,v in sorted(out.items()): print(k,len(v))
json.dump(out,open('classes.json','w'))
