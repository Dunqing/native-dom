#!/bin/bash
# rounds.sh <suite> <rounds> <out dir> : interleaved sides with rotating order, one harness run each.
# Sides (all realmPool, same install and binding): base, aa (base again, the A/A control),
# share (T829_SHARE_DEPS=1, P3a), text (T694_TEXT=1, P2 per-worker module text map).
set -u
suite=$1; rounds=$2; out=$3; mkdir -p $out
sides=(base share aa text)
cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  n=${#sides[@]}; off=$(( (r - 1) % n ))
  for i in $(seq 0 $((n - 1))); do
    side=${sides[$(( (i + off) % n ))]}
    envs=(--env=ND_COMPARE_POOL=realm)
    case $side in share) envs+=(--env=T829_SHARE_DEPS=1);; text) envs+=(--env=T694_TEXT=1);; esac
    log=$out/$suite-$side-r$r.log
    if [ "$suite" = element-web ]; then
      timeout 2400 pnpm bench:real:raw -- --suite=element-web --dom=native-dom --runs=1 --warmup=0 "${envs[@]}" --json=$out/$suite-$side-r$r.json > $log 2>&1
    else
      timeout 2400 pnpm bench:browser -- --project=$suite --mode=native-dom --runs=1 --memory "${envs[@]}" --json=$out/$suite-$side-r$r.json > $log 2>&1
      cp tmp/browser-mode/$suite-native-dom-realm-1.log $out/$suite-$side-r$r.vitest.log
    fi
    echo "$(date -u +%H:%M:%S) $suite r$r $side: $(grep -E 'run 1' $log | sed 's/log=.*//' | cut -c1-260)" | tee -a $out/summary.txt
  done
done
