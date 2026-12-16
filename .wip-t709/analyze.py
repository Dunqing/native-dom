import re,sys,collections
lines=open(sys.argv[1]).read().split('----')[-2 if len(sys.argv)<3 else int(sys.argv[2])].strip().split('\n')
rel={};col={};gcs=[];inc=[];warn=[]
for l in lines:
    m=re.match(r'released f(\S+?)\.test\.js t=([\d.]+)',l)
    if m: rel[m.group(1)]=float(m.group(2))
    m=re.match(r'collected \d+ (\S+) t=([\d.]+)',l)
    if m: col[m.group(1)]=float(m.group(2))
    m=re.match(r'gc (\d+) (\d+) t=([\d.]+) d=([\d.]+)',l)
    if m and m.group(1)=='4': gcs.append((float(m.group(3)),m.group(2)))
    if m and m.group(1)=='8': inc.append(float(m.group(3)))
    if l.startswith('warn'): warn.append(l.split()[2])
need=collections.Counter()
for n,r in rel.items():
    if n not in col: need['never']+=1; continue
    c=col[n]
    k=sum(1 for t,f in gcs if r<t<c)
    # GCs whose incremental marking started after release
    need[(n.split('-',1)[1],k)]+=1
for k,v in sorted(need.items(),key=str): print(k,v)
print('warned',warn)
