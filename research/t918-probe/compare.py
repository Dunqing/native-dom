import sys
def load(p):
    d={}
    for l in open(p):
        f=l.split()
        if f[1]=='#ms': continue
        d[(int(f[0]),f[1])]=' '.join(f[2:]) if f[2]=='none' else tuple(round(float(x),2) for x in f[2:])
    return d
chrome=load(sys.argv[1]); others=[load(p) for p in sys.argv[2:]]
cases=open(sys.argv[1].replace('.chrome','.txt')).read().split('\n')[1:]
bad=set()
for k in sorted(chrome):
    vals=[o.get(k) for o in others]
    if any(v!=chrome[k] for v in vals):
        bad.add(k[0])
        print(k, 'chrome', chrome[k], ' | '.join(str(v) for v in vals))
print('mismatching cases:', sorted(bad))
