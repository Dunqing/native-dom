import json,sys
d=json.load(open(sys.argv[1]))
out={}
for f in d['testResults']:
    name=f['name'].split('packages/ckeditor5/')[-1]
    fails=[a['fullName'] for a in f['assertionResults'] if a['status']=='failed']
    passed=sum(1 for a in f['assertionResults'] if a['status']=='passed')
    if fails or f.get('status')=='failed': out[name]={'passed':passed,'failed':len(fails),'tests':fails,'msg':(f.get('message') or '')[:150]}
print(json.dumps({'total':{'passed':d['numPassedTests'],'failed':d['numFailedTests'],'files_failed':d['numFailedTestSuites']},'files':out},indent=1))
