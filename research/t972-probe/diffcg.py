import sys,re,subprocess
def load(f):
    out=subprocess.run(['callgrind_annotate','--threshold=100',f],capture_output=True,text=True).stdout
    d={}
    for l in out.splitlines():
        m=re.match(r'\s*([\d,]+) \([ \d.]+%\)\s+(?:\* )?\s*\?\?\?:(.*?) \[(.*)\]$',l)
        if m and 'native_dom_native_core' in m.group(3):
            d[m.group(2)]=d.get(m.group(2),0)+int(m.group(1).replace(',',''))
    return d
a,b=load(sys.argv[1]),load(sys.argv[2])
rows=[(b.get(k,0)-a.get(k,0),k) for k in set(a)|set(b)]
rows.sort()
for dlt,k in rows[:8]+rows[-14:]:
    if dlt: print(f"{dlt:+12,} {a.get(k,0):>13,} {b.get(k,0):>13,} {k[:110]}")
print('total native', sum(b.values())-sum(a.values()))
