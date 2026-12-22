#!/bin/bash
# Run probe spec $1 (under src/dbg) in Chromium and native-dom; print both outputs (test-output/probe.json).
S=/tmp/claude-0/s/452058936335/scratchpad; cd $S/tri/packages/ckeditor5; mkdir -p test-output $S/probe-out; rm -f test-output/probe.json
case $1 in */*) P=$1;; *) P=src/dbg/$1;; esac; B=$(basename $1 .spec.ts)
PLAYWRIGHT_BROWSERS_PATH=/tmp/claude-0/s/452058936335/scratchpad/pw npx vitest run --config vitest.config.ts --reporter=dot $P > $S/probe-out/chromium.log 2>&1 || grep -E "Error|FAIL" $S/probe-out/chromium.log | head -5
mv test-output/probe.json $S/probe-out/$B-chromium.json 2>/dev/null
ND_JSON=/dev/null npx vitest run --config vitest.native.config.ts --reporter=dot $P > $S/probe-out/nd.log 2>&1 || grep -E "Error|FAIL" $S/probe-out/nd.log | head -5
mv test-output/probe.json $S/probe-out/$B-nd.json 2>/dev/null
python3 - $S/probe-out/$B-chromium.json $S/probe-out/$B-nd.json <<'PY'
import json,sys
a=json.load(open(sys.argv[1])); b=json.load(open(sys.argv[2]))
for k in a:
    if a[k]==b.get(k): print("same ", k, json.dumps(a[k])[:200])
    else: print("DIFF ", k, "\n  chromium:", json.dumps(a[k])[:400], "\n  nd:      ", json.dumps(b.get(k))[:400])
PY
