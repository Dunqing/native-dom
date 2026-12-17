#!/bin/bash
# usage: bits.sh <node22|node26> <label>; bits-ui browser project on native-dom, as bench:browser runs it (default workers)
V=$1; LABEL=$2
case $V in node22) NODE=/opt/node22/bin/node;; node26) NODE=/opt/devtools/node-26.15.0/bin/node;; esac
cd /tmp/native-dom-realworld/bits-ui/tests
PAT='^(?!(?:should handle ArrowLeft navigation correctly|should correctly replace characters when navigating back with ArrowLeft and typing|should respect the `interactOutsideBehavior` prop|should open nested context menus|singleton: should support imperative tether open/close|singleton: controlled mode should support programmatic trigger changes|singleton: should use instant-open state \(no enter animation\) when sliding between triggers within skipDelayDuration window|Hidden Until Found Behavior > should call onValueChange when beforematch event opens the accordion|Collapsible  > Hidden Until Found Behavior > should call onOpenChange when beforematch event opens the collapsible)$)'
VT=$(/opt/node22/bin/node -e "console.log(require('path').dirname(require.resolve('vitest/package.json')))")
export ND_BROWSER_PACKAGE=/tmp/native-dom-realworld/.native-dom-install/suites/browser-bits-ui/node_modules/@native-dom/vitest/dist/browser/index.js ND_FS_CACHE=/tmp/native-dom-realworld/.native-dom-install/fs-cache/bits-ui PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
export T846_CPU_FILE=/home/user/runs/$LABEL.cpu; rm -f $T846_CPU_FILE
S=$(date +%s.%N)
TIMEFORMAT="%U %S"; { time NODE_OPTIONS="--require /home/user/research-t846/scripts/cpu-mark.cjs $EXTRA_NODE_OPTIONS" $NODE $VT/vitest.mjs run --config vitest.package.config.ts --testNamePattern "$PAT" --reporter=json --outputFile=/home/user/runs/$LABEL.json $BITS_ARGS > /home/user/runs/$LABEL.log 2>&1 ; } 2> /home/user/runs/$LABEL.time
E=$(date +%s.%N)
python3 - "$LABEL" "$S" "$E" <<'PY'
import json,sys,os
l,s,e=sys.argv[1],float(sys.argv[2]),float(sys.argv[3])
d=json.load(open(f'/home/user/runs/{l}.json'))
t=sum((a.get('duration') or 0) for r in d['testResults'] for a in r['assertionResults'] if a['status']=='passed')
w=[json.loads(x) for x in open(f'/home/user/runs/{l}.cpu')] if os.path.exists(f'/home/user/runs/{l}.cpu') else []
u,sy=map(float,open(f'/home/user/runs/{l}.time').read().split()[-2:])
print(l,'pass',d['numPassedTests'],'fail',d['numFailedTests'],'testms %.0f'%t,'workercpu %.0f'%sum(x['user']+x['sys'] for x in w),'nworkers',len(w),'totalcpu %.0f'%((u+sy)*1000),'wall %.1f'%(e-s), 'nodes', sorted({x['node'] for x in w}))
PY
