import sys,os
sys.path.insert(0,'/home/user/p972')
from minimize import *
files=sys.argv[1:]
css=open(files[0]).read().split('\n')[0]
lines=[open(f).read().split('\n')[1] for f in files]
ch=Chrome(); H=native('head',css,lines); M=native('main',css,lines)
for i,(f,line) in enumerate(zip(files,lines)):
    c=geo(ch.run(css,line)); h=H.get(i,{}); m=M.get(i,{})
    w=[e for e in c if edist(c[e],h.get(e))>edist(c[e],m.get(e))]
    out=[]
    for e in w[:2]:
        out.append(f"{e}:c{tuple(round(x,1) for x in c[e])} h{tuple(round(x,1) for x in h[e]) if h.get(e) else None} m{tuple(round(x,1) for x in m[e]) if m.get(e) else None}")
    print('#',os.path.basename(f)[:-4],line[:260].replace("style=",""),'||',' | '.join(out))
