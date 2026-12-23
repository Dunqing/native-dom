import sys,collections
sys.argv=['x','fresh']+sys.argv[1:]
exec(open('/home/user/p972/cmp.py').read().split("mode = sys.argv[1]")[0])
import glob,re
def loadr(pre,side,mode):
    d,st={},{}
    for p in sorted(glob.glob(f'outrel/{pre}.[0-9][0-9].{side}.{mode}')):
        base=int(re.search(r'\.(\d\d)\.',p).group(1))*50
        for l in open(p):
            f=l.rstrip('\n').split('\t')
            if len(f)<2: continue
            d[base+int(f[0])]=geo(f[2]) if len(f)>2 else {}; st[base+int(f[0])]=f[1]
    return d,st
for pre in sys.argv[2:]:
    c=load_chrome(pre); h,hs=loadr(pre,'head','fresh'); m,ms=loadr(pre,'main','fresh')
    _,hv=loadr(pre,'head','verify'); _,mv=loadr(pre,'main','verify')
    t=collections.Counter(); notes=[]
    for n in c:
        oh=sum(edist(v,h[n].get(k))>0 for k,v in c[n].items()); om=sum(edist(v,m[n].get(k))>0 for k,v in c[n].items())
        t['exact_head']+=oh==0; t['exact_main']+=om==0
        t['worse' if oh>om else 'better' if oh<om else 'same']+=1
        for side,s in (('head-fresh',hs),('main-fresh',ms),('head-verify',hv),('main-verify',mv)):
            if s.get(n)!='ok': t['fail_'+side]+=1; notes.append(f'{side} {n} {s.get(n,"missing")[:140]}')
        if oh>om: notes.append(f'worse {n} head {oh} main {om}')
    print(pre,len(c),dict(t))
    for x in notes: print('   ',x)
