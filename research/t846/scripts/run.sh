#!/bin/bash
# usage: run.sh <node22|node26> <label> [extra vitest args...]; native-dom side only
V=$1; LABEL=$2; shift 2
case $V in node22) NODE=/opt/node22/bin/node;; node26) NODE=/opt/devtools/node-26.15.0/bin/node;; esac
cd /home/user/tri/packages/ckeditor5
export T846_CPU_FILE=/home/user/runs/$LABEL.cpu; rm -f $T846_CPU_FILE
export NODE_OPTIONS="--require /home/user/research-t846/scripts/cpu-mark.cjs $EXTRA_NODE_OPTIONS"
S=$(date +%s.%N)
TIMEFORMAT="%U %S"; { time $NODE /home/user/tri/node_modules/vitest/vitest.mjs run --config vitest.native.config.ts --reporter=json --outputFile=/home/user/runs/$LABEL.json "$@" > /home/user/runs/$LABEL.log 2>&1 ; } 2> /home/user/runs/$LABEL.time
E=$(date +%s.%N)
python3 - "$LABEL" "$S" "$E" <<'PY'
import json,sys
l,s,e=sys.argv[1],float(sys.argv[2]),float(sys.argv[3])
d=json.load(open(f'/home/user/runs/{l}.json'))
t=sum((a.get('duration') or 0) for r in d['testResults'] for a in r['assertionResults'] if a['status']=='passed')
w=[json.loads(x) for x in open(f'/home/user/runs/{l}.cpu')] if __import__('os').path.exists(f'/home/user/runs/{l}.cpu') else []
u,sy=map(float,open(f'/home/user/runs/{l}.time').read().split()[-2:])
print(l,'pass',d['numPassedTests'],'fail',d['numFailedTests'],'testms %.0f'%t,'workercpu %.0f'%sum(x['user']+x['sys'] for x in w),'nworkers',len(w),'totalcpu %.0f'%((u+sy)*1000),'wall %.1f'%(e-s))
PY
