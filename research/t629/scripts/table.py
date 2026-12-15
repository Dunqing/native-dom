import json,glob,os,sys,collections,re
rows=collections.defaultdict(list)
for d in sys.argv[1:]:
  for m in glob.glob(d+'/*.meta.json'):
    p=m[:-10]; n=os.path.basename(p); r,rest=n.split('-',1); key=rest
    try: h=json.load(open(p+'.json'))
    except Exception: continue
    t=json.load(open(p+'.threads.json'))
    res=h.get('results',h)
    def find(o,k):
      if isinstance(o,dict):
        if k in o and not isinstance(o[k],(dict,list)): return o[k]
        for v in o.values():
          x=find(v,k)
          if x is not None: return x
      if isinstance(o,list):
        for v in o:
          x=find(v,k)
          if x is not None: return x
    rows[key].append((r,find(h,'wallMs'),find(h,'peakPssMB'),find(h,'peakProcessPssMB'),t['totalCpuS']))
print('| config | wall s (r1, r2) | tree CPU s | peak PSS MB | peak process PSS MB |\n|---|---|---|---|---|')
for k in sorted(rows):
  v=sorted(rows[k])
  f=lambda i,s=1: ', '.join(f"{x[i]/s:.0f}" if x[i] is not None else '-' for x in v)
  print(f"| {k} | {f(1,1000)} | {f(4)} | {f(2)} | {f(3)} |")
