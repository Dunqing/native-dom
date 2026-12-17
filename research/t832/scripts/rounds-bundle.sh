#!/bin/bash
# rounds-bundle.sh <rounds> <out dir>: Element Web realmPool on one install, sides base (current config),
# safe (ND_BUNDLE_DEPS=safe) and aa (base again), in rotating order.
set -u
rounds=$1; out=$2; mkdir -p $out; sides=(base safe aa)
cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  for i in 0 1 2; do
    side=${sides[$(( (i + r - 1) % 3 ))]}
    envs=(--env=ND_COMPARE_POOL=realm); [ $side = safe ] && envs+=(--env=ND_BUNDLE_DEPS=safe)
    log=$out/element-web-$side-r$r.log
    NATIVE_DOM_REALWORLD_INSTALL=/home/user/prof/install-head timeout 2400 pnpm bench:real:raw -- --suite=element-web --dom=native-dom --runs=1 --warmup=0 "${envs[@]}" --json=$out/element-web-$side-r$r.json > $log 2>&1
    echo "$(date -u +%H:%M:%S) r$r $side: $(grep -E 'run 1' $log | cut -c1-200)" | tee -a $out/summary.txt
  done
done
