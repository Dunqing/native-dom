import sys
sys.path.insert(0,'/home/user/p972')
from minimize import *
f=sys.argv[1]; L=open(f).read().split('\n'); css=L[0]; line=L[1]
ch=Chrome(); c=geo(ch.run(css,line)); h=native('head',css,[line]).get(0,{}); m=native('main',css,[line]).get(0,{})
print(line[:600])
for k in c:
    flag=('H' if edist(c[k],h.get(k)) else '.')+('M' if edist(c[k],m.get(k)) else '.')
    print(f'  {k:5} {flag} chrome {c[k]} head {h.get(k)} main {m.get(k)}')
