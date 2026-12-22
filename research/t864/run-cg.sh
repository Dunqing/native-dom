#!/bin/bash
# usage: run-cg.sh <outdir> <bench files...>
out=$1; shift
rm -rf "$out"; mkdir -p "$out"
cd /home/user/native-dom/packages/bench
CODSPEED_ENV=1 CODSPEED_RUNNER_MODE=simulation valgrind --tool=callgrind --trace-children=yes --dump-before=instrument_hooks_start_benchmark --dump-before=instrument_hooks_stop_benchmark \
  --dump-instr=no --dump-line=no --compress-strings=no --callgrind-out-file="$out/cg.%p.out" \
  --log-file="$out/vg.%p.log" \
  /opt/node22/bin/node node_modules/vitest/vitest.mjs bench --run --config vitest.codspeed.config.ts "$@" > "$out/vitest.log" 2>&1
echo "exit $?"
