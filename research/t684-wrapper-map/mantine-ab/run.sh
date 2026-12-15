#!/usr/bin/env bash
# Interleaved A/B on mantine: base=cde837f, head=38d3d32 runtime JS, same release binding (md5 12f3b92d).
S=/tmp/claude-0/s/882833431377/scratchpad
export NATIVE_DOM_REALWORLD_ROOT=/home/user/rw
cd /home/user/monitor-native-dom
for r in 1 2 3 4 5 6; do
  if (( r % 2 )); then order="base head"; else order="head base"; fi
  for side in $order; do
    NATIVE_DOM_REALWORLD_INSTALL=$S/install-$side pnpm -s bench:real:raw -- --suite=mantine --dom=native-dom --runs=1 --warmup=0 --own-cost --own-cost-runs=1 --json=$S/ab/r$r-$side.json > $S/ab/r$r-$side.log 2>&1
    echo "r$r $side $(grep -o 'wall=[0-9.]*s' $S/ab/r$r-$side.log | head -1) $(grep -o 'domSelfCpu=[0-9.]*s' $S/ab/r$r-$side.log)"
  done
done
