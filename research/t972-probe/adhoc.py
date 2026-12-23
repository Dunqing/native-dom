import sys
sys.path.insert(0,'/home/user/p972')
from minimize import *
css=sys.argv[1]; lines=[l for l in sys.stdin.read().split('\n') if l.strip()]
ch=Chrome(); H=native('head',css,lines); M=native('main',css,lines)
for i,line in enumerate(lines):
    c=geo(ch.run(css,line)); h=H.get(i,{}); m=M.get(i,{})
    print('#',i,line[:300])
    for k in c:
        flag=('H' if edist(c[k],h.get(k)) else '.')+('M' if edist(c[k],m.get(k)) else '.')
        if flag!='..' or len(c)<=4: print(f'  {k:5} {flag} chrome {c[k]} head {h.get(k)} main {m.get(k)}')
