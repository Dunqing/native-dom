import re,sys,collections
pat=re.compile(r'^\[(\d+):(0x[0-9a-f]+)\]\s+(\d+) ms: ((?:Incremental )?(?:Scavenge|Mark-Compact|Minor Mark-Sweep|Mark-Sweep)(?: \(reduce\))?) ([\d.]+) \(([\d.]+)\) -> ([\d.]+) \(([\d.]+)\) MB.*?, ([\d.]+) / ([\d.]+) ms.*?current mu = [\d.]+\) ?(.*)$')
for f in sys.argv[1:]:
    iso=collections.defaultdict(lambda: collections.Counter()); reasons=collections.Counter(); mcpause=[]
    for line in open(f,errors='replace'):
        m=pat.match(line)
        if not m: continue
        pid,addr,t,kind,b,bc,a,ac,pause,ext,why=m.groups()
        k=kind.replace('Incremental ','').split(' (')[0]
        s=iso[addr]; s[k+'_n']+=1; s[k+'_ms']+=float(pause); s['maxcommitted']=max(s['maxcommitted'],float(bc)); s['last_t']=int(t)
        if k=='Mark-Compact':
            reasons[why.strip()[:60]]+=1; mcpause.append(float(pause)); s['mc_before_sum']+=float(b)
    tot=collections.Counter()
    for s in iso.values(): tot.update({k:v for k,v in s.items() if k.endswith(('_n','_ms'))})
    big=[s for s in iso.values() if s['last_t']>5000]
    mcpause.sort()
    print(f, 'isolates',len(iso),'(>5s lifetime: %d)'%len(big))
    print('  totals', {k:round(v,1) for k,v in sorted(tot.items())})
    if mcpause: print('  mark-compact pauses: n=%d median=%.1f p95=%.1f max=%.1f'%(len(mcpause),mcpause[len(mcpause)//2],mcpause[int(len(mcpause)*.95)],mcpause[-1]))
    print('  max committed heap per long isolate (MB):', sorted(round(s['maxcommitted']) for s in big))
    print('  mark-compact reasons:', reasons.most_common(6))
