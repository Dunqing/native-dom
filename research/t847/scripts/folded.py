import sys,collections,re,glob
tot=0; byEntry=collections.Counter(); leafc=collections.Counter()
for f in sys.argv[1:]:
  for line in open(f):
    stack,_,n=line.rstrip().rpartition(' '); n=int(n); tot+=n
    fr=stack.split(';')
    ours=[x for x in fr if 'native_dom_native_core' in x]
    if ours:
      e=ours[0]; e=re.sub(r'<.*?>','',e); e=e.split('::')[-2:]; byEntry['::'.join(e)]+=n
    else:
      leafc[fr[-1][:60]]+=n
print('total samples',tot,'in our crate',sum(byEntry.values()))
for k,v in byEntry.most_common(30): print(v,k)
print('--- other leaves'); 
for k,v in leafc.most_common(8): print(v,k)
