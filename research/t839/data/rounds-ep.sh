#!/bin/bash
# Element Plus under realmPool: base, client pre-bundling of lodash-unified (bundle), base again (aa).
cd /home/user/monitor-native-dom
OUT=/tmp/claude-0/s/988502647831/scratchpad/rounds-ep.txt
run() { # side round
  local env=(--env=ND_COMPARE_POOL=realm); [ "$1" = bundle ] && env+=(--env=ND_BUNDLE_DEPS=client)
  local line=$(pnpm bench:real --suite=element-plus --dom=native-dom --runs=1 --warmup=0 "${env[@]}" 2>&1 | grep 'run 1:' | cut -c1-160)
  echo "$(date +%T) $2 $1: $line" >> $OUT
}
run base warm; run bundle warm
for order in "base bundle aa" "bundle aa base" "aa base bundle"; do r=$((r+1)); for s in $order; do run $s r$r; done; done
echo done >> $OUT
