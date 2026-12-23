import sys
sys.argv=['x','fresh']+sys.argv[1:]
src=open('/home/user/p972/cmp.py').read().split("mode = sys.argv[1]")[0]
exec(src)
import collections
t=collections.Counter(); worse=[]
for pre in sys.argv[2:]:
    c=load_chrome(pre); h,_=load(pre,'head','fresh'); m,_=load(pre,'main','fresh')
    for n in c:
        oh=sum(edist(v,h[n].get(k))>0 for k,v in c[n].items()); om=sum(edist(v,m[n].get(k))>0 for k,v in c[n].items())
        t['worse' if oh>om else 'better' if oh<om else 'same']+=1
        if oh>om: worse.append((pre,n,oh,om))
print(dict(t))
open('worse.count.txt','w').write('\n'.join(f'{a} {b} {c} {d}' for a,b,c,d in worse)+'\n')
