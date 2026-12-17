#!/usr/bin/env bash
# mem.sh <build> <label> <filter> [VAR=value...]: one Element Web run (native-dom, its threads
# pool) on a file filter, sampling the Vitest process's PSS and thread count every 0.5 s.
set -uo pipefail
build=$1; label=$2; filter=$3; shift 3
out=/home/user/t844/data/mem; mkdir -p $out
/home/user/t844/scripts/swap.sh /tmp/native-dom-realworld/element-web 5.1.2 $build
cd /tmp/native-dom-realworld/element-web/apps/web
env NATIVE_DOM_REALWORLD_DOM=native-dom NATIVE_DOM_REALWORLD_EXCLUDE='[]' \
  NATIVE_DOM_REALWORLD_ENVIRONMENT=/tmp/native-dom-realworld/.native-dom-install/suites/element-web/node_modules/@native-dom/vitest/dist/index.js \
  "$@" pnpm exec vitest run --config vitest.native-dom.config.ts --reporter=dot $filter > $out/$label.log 2>&1 &
sh=$!; max=0; maxT=0; : > $out/$label.samples
while kill -0 $sh 2>/dev/null; do
  for p in $(pgrep -f 'vitest.mjs run --config vitest.native-dom' ; pgrep -f 'vitest run --config vitest.native-dom'); do
    [ -r /proc/$p/smaps_rollup ] || continue
    pss=$(awk '/^Pss:/{print int($2/1024)}' /proc/$p/smaps_rollup 2>/dev/null); t=$(awk '/^Threads:/{print $2}' /proc/$p/status 2>/dev/null)
    [ -n "$pss" ] && echo "$(date +%s.%N | cut -c1-14) $p pss=$pss threads=$t" >> $out/$label.samples
  done
  sleep 0.5
done
wait $sh; echo "exit=$?"
echo "$label: $(grep -oE 'Tests +[^(]+' $out/$label.log | tail -1) maxPss=$(grep -oE 'pss=[0-9]+' $out/$label.samples | cut -d= -f2 | sort -n | tail -1)MB maxThreads=$(grep -oE 'threads=[0-9]+' $out/$label.samples | cut -d= -f2 | sort -n | tail -1)" | tee -a $out/summary.txt
