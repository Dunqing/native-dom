# List runtime (index.script.js) IC sites that went megamorphic (new state N) in a --log-ic log.
import sys,bisect,re,collections
codes=[]  # (start,size,name)
ics=[]
for line in open(sys.argv[1],errors='replace'):
  if line.startswith('code-creation,'):
    p=line.rstrip('\n').split(',',6)
    try: start=int(p[4],16); size=int(p[5])
    except: continue
    codes.append((start,size,p[6] if len(p)>6 else ''))
  elif 'IC,' in line[:24] and line.split(',',1)[0].endswith('IC'):
    p=line.rstrip('\n').split(',')
    if len(p)>=9 and p[6]=='N': ics.append((p[0],int(p[1],16),p[3],p[4],p[8],len(codes)))
codes_sorted=sorted(codes); starts=[c[0] for c in codes_sorted]
out=collections.Counter()
for typ,pc,l,c,key,_ in ics:
  i=bisect.bisect_right(starts,pc)-1
  if i<0: continue
  s,sz,name=codes_sorted[i]
  if not (s<=pc<s+sz): continue
  if 'index.script.js' not in name: continue
  fn=re.sub(r'^.*?,','',name); fn=fn.split(' ')[0] if fn else fn
  m=re.search(r'([^ ]*) [^ ]*index.script.js',name)
  out[(m.group(1) if m else name[:40], int(l), typ, key)]+=1
for (fn,l,typ,key),n in sorted(out.items(), key=lambda x:x[0][1]): print(f"{l:6d} {typ:16s} {key[:40]:40s} {fn[:50]}")
print(len(out),'megamorphic runtime IC sites', file=sys.stderr)
