#!/bin/bash
# usage: cg.sh <side> <run>   side = head|base (binding in /home/user/t973/bin/<side>.node)
set -e
side=$1; run=$2
out=/home/user/t973/cg/cache-$side-$run; rm -rf $out; mkdir -p $out
B=/home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node
cp /home/user/t973/bin/$side.node $B; md5sum $B > $out/md5.txt
cd /home/user/native-dom/packages/bench
CODSPEED_ENV=1 CODSPEED_RUNNER_MODE=simulation \
  valgrind --tool=callgrind --cache-sim=yes --trace-children=yes --callgrind-out-file=$out/cg.%p \
  --dump-before=instrument_hooks_start_benchmark --dump-before=instrument_hooks_stop_benchmark \
  /opt/node24/bin/node node_modules/vitest/vitest.mjs bench --run --config vitest.codspeed.config.ts \
  -t "type 22 characters into an input" > $out/log.txt 2>&1
for f in $out/cg.*; do printf '%s\t%s\t%s\n' "$(basename $f)" "$(grep -m1 '^summary:' $f | cut -d' ' -f2)" "$(grep -m1 '^cmd:\|^desc: Trigger' $f | head -c 150)"; done
