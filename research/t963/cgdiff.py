import re,subprocess,sys
def load(f, incl=False):
    args=['callgrind_annotate','--threshold=100']+(['--inclusive=yes'] if incl else [])+[f]
    out=subprocess.run(args,capture_output=True,text=True).stdout
    d={}
    for l in out.splitlines():
        m=re.match(r"\s*([\d,]+) \([ \d.]+%\)\s+\S*?:(.*?)( \[.*)?$",l)
        if m:
            name=re.sub(r"'\d+","",m.group(2))[:160]
            d[name]=d.get(name,0)+int(m.group(1).replace(',',''))
    return d
a=load(sys.argv[1], len(sys.argv)>3); b=load(sys.argv[2], len(sys.argv)>3)
keys=sorted(set(a)|set(b), key=lambda k: -abs(b.get(k,0)-a.get(k,0)))
for k in keys[:int(sys.argv[3]) if len(sys.argv)>3 else 30]:
    if 'PROGRAM' in k: continue
    print(f"{a.get(k,0):>12,} {b.get(k,0):>12,} {b.get(k,0)-a.get(k,0):>+12,} {k[:150]}")
