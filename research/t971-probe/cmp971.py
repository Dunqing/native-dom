import sys,glob,re,collections
# usage: cmp971.py <prefix>... : per seed prefix (c1, n101, ...), cases with a verify panic/diff
# or a fresh diff on head vs main, and the head-only ones.
def bad(paths):
    s=set()
    for p in paths:
        base=int(re.search(r'\.(\d\d)\.(head|main)',p).group(1))*50
        for l in open(p):
            f=l.split('\t')
            if len(f)>1 and f[1].split(' ')[0]!='ok': s.add(base+int(f[0]))
    return s
tot=collections.Counter(); ho_all=[]
for pre in sys.argv[1:]:
    r={}
    for side in ('head','main'):
        for m in ('verify','fresh'):
            ps=sorted(glob.glob(f'out/{pre}.[0-9][0-9].{side}.{m}'))
            r[side,m]=(bad(ps),len(ps))
    hd=r['head','verify'][0]|r['head','fresh'][0]; md=r['main','verify'][0]|r['main','fresh'][0]
    ho=sorted(hd-md); mo=sorted(md-hd)
    print(pre,'chunks',[r[k][1] for k in r],'head',len(hd),'main',len(md),'head-only',ho,'main-only',mo)
    tot['head']+=len(hd); tot['main']+=len(md); tot['head_only']+=len(ho); tot['main_only']+=len(mo)
    ho_all+= [f'{pre}:{x}' for x in ho]
print(dict(tot)); print('head-only cases', ho_all)
