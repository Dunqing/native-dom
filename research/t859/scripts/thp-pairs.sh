#!/usr/bin/env bash
# t859: interleaved default / MIMALLOC_ALLOW_THP=0 / default (A/A) runs, one DOM, rotating order.
set -u
out=$1; rounds=$2; shift 2
cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  for suite in "$@"; do
    sides=(def thp0 aa); n=3
    for i in 0 1 2; do
      side=${sides[$(( (i + r) % n ))]}
      extra=(); [ $side = thp0 ] && extra=(--env=MIMALLOC_ALLOW_THP=0)
      pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --runs=1 --warmup=0 "${extra[@]}" --json=$out/$suite-$side-r$r.json > $out/$suite-$side-r$r.log 2>&1
      echo "$suite $side r$r $(grep -o 'passed=[0-9/]* wall=[0-9.]*s peakPss=[0-9]*MB peakProcPss=[0-9]*MB anonHugeAtPeak=[0-9]*MB' $out/$suite-$side-r$r.log | head -1)"
    done
  done
done
