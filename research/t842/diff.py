import json,sys,os
def load(p):
    d=json.load(open(p)); r={}
    for f in d['testResults']:
        fn=os.path.relpath(f['name'], '/tmp/claude-0/s/879604320993/scratchpad/tri/packages/ckeditor5')
        for a in f['assertionResults']:
            r[(fn,a['fullName'])]=(a['status'], (a.get('failureMessages') or [''])[0][:160].replace('\n',' '))
        if not f['assertionResults'] and f.get('status')=='failed':
            r[(fn,'<file>')]=('failed', f.get('message','')[:160])
    return r
a=load(sys.argv[1]); b=load(sys.argv[2])
for k in sorted(set(a)|set(b)):
    sa=a.get(k,('missing',''))[0]; sb=b.get(k,('missing',''))[0]
    if sa!=sb: print(f"{sa:>7} -> {sb:<7} {k[0]} :: {k[1][:90]} :: {b.get(k,('',''))[1][:150]}")
