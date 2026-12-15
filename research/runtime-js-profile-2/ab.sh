#!/usr/bin/env bash
# usage: ab.sh <suite> <rounds> <out>   interleaved own-cost A/B, rotating order
S=/tmp/claude-0/s/016837869584/scratchpad; suite=$1; rounds=$2; out=$3; first=${4:-1}
cd /home/user/monitor-native-dom
for r in $(seq $first $((first + rounds - 1))); do
  if (( r % 2 )); then order="base head"; else order="head base"; fi
  for side in $order; do
    NATIVE_DOM_REALWORLD_INSTALL=$S/inst-$side pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --runs=1 --warmup=0 --own-cost --own-cost-runs=1 --json=$S/ab-$suite-$side-$r.json > $S/ab-$suite-$side-$r.log 2>&1
    rc=$?
    echo "$suite $side $r rc=$rc $(grep -o 'own cost profile:.*' $S/ab-$suite-$side-$r.log | grep -oE 'domCpu=[^ ]+ domSelfCpu=[^ ]+' | head -1)" >> $out
  done
done
