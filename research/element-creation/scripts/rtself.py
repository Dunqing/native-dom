# self time per runtime function (leaf frames in @native-dom/runtime), and inclusive for listed names
import sys,collections
selfc=collections.Counter(); tot=0
for line in open(sys.argv[1]):
    stack,_,n=line.rstrip().rpartition(' '); n=int(n)
    leaf=stack.split(';')[-1]
    if '@native-dom/runtime' in leaf: selfc[leaf.split(' ')[0]+' '+leaf.split('/')[-1]]+=n; tot+=n
print('runtime self total', tot/1e6,'s')
for k,v in selfc.most_common(int(sys.argv[2])): print(f"{v/1e3:9.0f}ms {k}")
