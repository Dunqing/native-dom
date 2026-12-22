#!/bin/bash
# cg.sh <tag> <node-binary>: one callgrind run of the width-change benchmark with that binding.
S=/tmp/claude-0/s/808571569587/scratchpad; N=/home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node
cp $2 $N; echo "$1 binding $(md5sum $N | cut -c1-8)"
mkdir -p $S/cg-$1; rm -f $S/cg-$1/*
cd /home/user/native-dom/packages/bench
CODSPEED_ENV=1 CODSPEED_RUNNER_MODE=simulation valgrind --tool=callgrind --trace-children=yes \
  --callgrind-out-file=$S/cg-$1/cg.%p --dump-before=instrument_hooks_start_benchmark --dump-before=instrument_hooks_stop_benchmark \
  /opt/node24/bin/node node_modules/vitest/vitest.mjs bench --run --config vitest.codspeed.config.ts -t "getBoundingClientRect after width change" > $S/cg-$1.log 2>&1
for f in $S/cg-$1/cg.*.3; do echo "$1 $f $(grep -m1 '^summary\|^totals' $f)"; done
