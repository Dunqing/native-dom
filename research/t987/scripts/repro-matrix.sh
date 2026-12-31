#!/usr/bin/env bash
# t987: runs minimal/ or css-repro/ copies once per mode and bundle setting, and prints pass/fail
# counts and the first error. Extra environment (prototypes) comes from the caller.
#   repro-matrix.sh <project copy> <modes, e.g. "native chromium jsdom happy-dom"> [label]
set -uo pipefail
dir=$1 modes=$2 label=${3:-}
# the image presets PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers, which lacks the revisions these Playwrights expect
export PLAYWRIGHT_BROWSERS_PATH=${T987_PW:-/home/user/pw}
cd "$dir"
for mode in $modes; do
  for bundle in 0 1; do
    out=$(MODE=$mode BUNDLE=$bundle timeout 300 node node_modules/vitest/vitest.mjs run --reporter=json --outputFile=/tmp/t987-repro.json 2>&1)
    rc=$?
    counts=$(node -e "try{const r=require('/tmp/t987-repro.json');console.log('pass='+r.numPassedTests+' fail='+r.numFailedTests+' files_failed='+r.testResults.filter(f=>f.status==='failed').length)}catch{console.log('no-report')}")
    err=$(printf '%s\n' "$out" | grep -m1 -E "Error:|Error |error:" | cut -c1-160)
    echo "$label $(basename "$dir") mode=$mode bundle=$bundle rc=$rc $counts ${err:+| $err}"
    [ -n "${T987_DEBUG:-}" ] && printf "%s\n" "$out" > /tmp/t987-dbg-$mode-$bundle.txt
    rm -f /tmp/t987-repro.json
  done
done
