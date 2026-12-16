#!/usr/bin/env bash
S=/tmp/claude-0/s/866242900010/scratchpad
cd /tmp/native-dom-realworld/lexical
export PATH=/opt/devtools/node-26.15.0/bin:$PATH
ND=/tmp/native-dom-realworld/.native-dom-install/suites/lexical/node_modules/@native-dom/vitest/dist/index.js
HD=/home/user/monitor-native-dom/src/happy-dom-vitest-environment.ts
for v in hd nd ndlim; do
  case $v in hd) E=$HD; X=;; nd) E=$ND; X=;; ndlim) E=$ND; X=--vmMemoryLimit=200MB;; esac
  start=$(date +%s.%N)
  NATIVE_DOM_REALWORLD_ENVIRONMENT=$E node --trace-gc node_modules/vitest/vitest.mjs run --config vitest.native-dom.config.ts --reporter=dot $X > $S/gc/$v.log 2>&1
  echo "$v exit=$? wall=$(echo "$(date +%s.%N) - $start" | bc)" >> $S/gc/summary.txt
done
