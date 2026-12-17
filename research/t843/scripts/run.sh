#!/bin/bash
# usage: run.sh <side: chromium|nd> <label> [extra vitest args...]
SIDE=$1; LABEL=$2; shift 2
cd /home/user/tri/packages/ckeditor5
export PLAYWRIGHT_BROWSERS_PATH=/home/user/pw-browsers
CFG=vitest.config.ts; [ "$SIDE" = nd ] && CFG=vitest.native.config.ts
S=$(date +%s.%N)
pnpm exec vitest run --config $CFG --reporter=json --outputFile=/home/user/runs/$LABEL.json "$@" > /home/user/runs/$LABEL.log 2>&1
E=$(date +%s.%N)
python3 -c "
import json;d=json.load(open('/home/user/runs/$LABEL.json'))
print('$LABEL', 'pass',d['numPassedTests'],'fail',d['numFailedTests'],'wall %.1f'%($E-$S))"
