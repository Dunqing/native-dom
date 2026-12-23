import sys,os,glob,json,collections
sys.path.insert(0,'/home/user/p972')
import minimize as M
M.BIN['patch']=open('/home/user/p972/binrel.patch').read().strip()
files=sorted(glob.glob('min/*.txt'))
groups=collections.defaultdict(list)
for f in files:
    css,line=open(f).read().split('\n')[:2]; groups[css].append((f,line))
ch=M.Chrome(); res={}
for css,items in groups.items():
    lines=[l for _,l in items]
    R={s:M.native(s,css,lines) for s in ('head','main','patch')}
    os.environ['P_C5']='1'; R['c5']=M.native('patch',css,lines); del os.environ['P_C5']
    for i,(f,line) in enumerate(items):
        c=M.geo(ch.run(css,line))
        off={s:sum(M.edist(v,R[s].get(i,{}).get(k))>0 for k,v in c.items()) for s in R}
        res[os.path.basename(f)[:-4]]=off
json.dump(res,open('patchcount.json','w'),indent=0)
w=lambda s:[k for k,o in res.items() if o[s]>o['main']]
json.dump(res,open('patchcount2.json','w'));print('worse head',len(w('head')),'c4',len(w('patch')),'c4+c5',len(w('c5')))
print('fixed by c4',[k for k in w('head') if k not in w('patch')])
print('fixed by c5',[k for k in w('patch') if k not in w('c5')])
print('new worse',[k for k in w('c5') if k not in w('head')])
