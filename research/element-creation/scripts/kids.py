import sys,collections
f,target=sys.argv[1],sys.argv[2]
ch=collections.Counter(); tot=0; selfn=0
for line in open(f):
    stack,_,n=line.rstrip().rpartition(' '); n=int(n)
    fr=stack.split(';'); names=[x.split(' ')[0] for x in fr]
    if target not in names: continue
    i=names.index(target); tot+=n
    if i==len(fr)-1: selfn+=n
    else: ch[names[i+1]]+=n
print(target,'incl %.0fms self %.0fms'%(tot/1e3,selfn/1e3))
for k,v in ch.most_common(12): print(f"  {v/1e3:8.0f}ms {k}")
