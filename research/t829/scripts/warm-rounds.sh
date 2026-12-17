#!/bin/bash
# warm-rounds.sh <suite> <rounds> <out>: sides off (realm runtime window, today), on
# (NATIVE_DOM_T829_WARM_WINDOW=1, the worker's warm runtime builds each file's Window), aa (off again).
set -u
suite=$1; rounds=$2; out=$3; mkdir -p $out
sides=(off on aa)
cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  n=${#sides[@]}; off=$(( (r - 1) % n ))
  for i in $(seq 0 $((n - 1))); do
    side=${sides[$(( (i + off) % n ))]}
    envs=(--env=ND_COMPARE_POOL=realm)
    [ $side = on ] && envs+=(--env=NATIVE_DOM_T829_WARM_WINDOW=1)
    log=$out/$suite-$side-r$r.log
    if [ "$suite" = element-web ]; then
      timeout 2400 pnpm bench:real:raw -- --suite=element-web --dom=native-dom --runs=1 --warmup=0 "${envs[@]}" > $log 2>&1
      cp tmp/realworld/element-web-native-dom-1.log $out/$suite-$side-r$r.vitest.log
    else
      timeout 2400 pnpm bench:browser -- --project=$suite --mode=native-dom --runs=1 --memory "${envs[@]}" > $log 2>&1
      cp tmp/browser-mode/$suite-native-dom-realm-1.log $out/$suite-$side-r$r.vitest.log
    fi
    echo "$(date -u +%H:%M:%S) $suite r$r $side: $(grep -E 'run 1' $log | sed 's/log=.*//' | cut -c1-300)" | tee -a $out/summary.txt
  done
done
