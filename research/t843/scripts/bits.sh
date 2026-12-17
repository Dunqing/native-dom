#!/bin/bash
# usage: bits.sh <nd|chromium> <label> [NODE_OPTIONS extra]
SIDE=$1; LABEL=$2; NO=$3
cd /tmp/native-dom-realworld/bits-ui/tests
PAT='^(?!(?:should handle ArrowLeft navigation correctly|should correctly replace characters when navigating back with ArrowLeft and typing|should respect the `interactOutsideBehavior` prop|should open nested context menus|singleton: should support imperative tether open/close|singleton: controlled mode should support programmatic trigger changes|singleton: should use instant-open state \(no enter animation\) when sliding between triggers within skipDelayDuration window|Hidden Until Found Behavior > should call onValueChange when beforematch event opens the accordion|Collapsible  > Hidden Until Found Behavior > should call onOpenChange when beforematch event opens the collapsible)$)'
VT=$(node -e "console.log(require('path').dirname(require.resolve('vitest/package.json')))")
if [ "$SIDE" = nd ]; then
  ARGS=(--config vitest.package.config.ts)
  export ND_BROWSER_PACKAGE=/tmp/native-dom-realworld/.native-dom-install/suites/browser-bits-ui/node_modules/@native-dom/vitest/dist/browser/index.js ND_FS_CACHE=/tmp/native-dom-realworld/.native-dom-install/fs-cache/bits-ui PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers
else
  ARGS=(--project browser --browser chromium --retry=0)
  export PLAYWRIGHT_BROWSERS_PATH=/tmp/native-dom-realworld/.playwright-browsers
fi
export PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
S=$(date +%s.%N)
NODE_OPTIONS="$NO" node $VT/vitest.mjs run "${ARGS[@]}" --testNamePattern "$PAT" --reporter=json --outputFile=/home/user/runs/$LABEL.json > /home/user/runs/$LABEL.log 2>&1
E=$(date +%s.%N)
python3 -c "
import json;d=json.load(open('/home/user/runs/$LABEL.json'))
print('$LABEL','pass',d['numPassedTests'],'fail',d['numFailedTests'],'wall %.1f'%($E-$S))"
