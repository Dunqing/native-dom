import sys
pre,n=sys.argv[1],int(sys.argv[2]); sys.argv=['x','fresh']
exec(open('chromecmp.py').read().split("mode=sys.argv[1]")[0])
c=load_chrome(pre)[n]; h=load_side(pre,'head','fresh')[n]; b=load_side(pre,'base','fresh')[n]; m=load_side(pre,'main','fresh')[n]
print(open(pre+'.txt').read().split('\n')[n+1][:2500])
for k in c:
    if h.get(k)!=b.get(k): print('  ',k,'chrome',c[k],'head',h.get(k),'base',b.get(k),'main',m.get(k))
