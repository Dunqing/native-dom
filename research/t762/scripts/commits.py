import json,difflib,subprocess,os,sys
S='/tmp/claude-0/s/996126189626/scratchpad/'
R='/home/user/native-dom/'
old=json.load(open(S+'manifest-old.json')); new=json.load(open(S+'manifest-new.json'))
F=old['folders']
def fo(e): return next(f for f in F if e['file'].startswith(f+'/'))
k=lambda e:(e['file'],e.get('subtest'))
ok=[k(e) for e in old['realGaps']]; nk=[k(e) for e in new['realGaps']]
merged=[]
for tag,i1,i2,j1,j2 in difflib.SequenceMatcher(None,ok,nk,autojunk=False).get_opcodes():
    if tag=='equal':
        for a,b in zip(range(i1,i2),range(j1,j2)): merged.append((old['realGaps'][a],new['realGaps'][b]))
    else:
        for a in range(i1,i2): merged.append((old['realGaps'][a],None))
        for b in range(j1,j2): merged.append((None,new['realGaps'][b]))
def build(P):
    out=[]
    for o,n in merged:
        e=o or n
        if fo(e) in P:
            if n: out.append(n)
        elif o: out.append(o)
    m=dict(old); m['realGaps']=out; return m
assert build(set())==old and build(set(F))==new
cur=a=json.load(open(S+'deltas.json'))
order=json.load(open(S+'commit-order.json'))
env=dict(os.environ,GIT_AUTHOR_NAME='Dunqing',GIT_AUTHOR_EMAIL='dengqing0821@gmail.com',GIT_COMMITTER_NAME='Dunqing',GIT_COMMITTER_EMAIL='dengqing0821@gmail.com')
P=set()
for folder in order:
    P.add(folder)
    open(R+'tests/compat/wpt/manifest.json','w').write(json.dumps(build(P),indent=2,ensure_ascii=False)+'\n')
    msg=open(S+f'msgs/{folder.replace("/","_")}.txt').read()
    subprocess.check_call(['git','add','tests/compat/wpt/manifest.json'],cwd=R)
    subprocess.run(['git','commit','-q','-F','-'],cwd=R,input=msg.encode(),env=env,check=True)
assert json.load(open(R+'tests/compat/wpt/manifest.json'))==new
print('ok')
