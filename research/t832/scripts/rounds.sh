#!/bin/bash
# rounds.sh <suite> <rounds> <out dir>: realmPool runs of base, head and aa (base again) in rotating order.
set -u
suite=$1; rounds=$2; out=$3; mkdir -p $out
sides=(base head aa)
cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  n=${#sides[@]}; off=$(( (r - 1) % n ))
  for i in $(seq 0 $((n - 1))); do
    side=${sides[$(( (i + off) % n ))]}
    inst=/home/user/prof/install-base; [ $side = head ] && inst=/home/user/prof/install-head
    log=$out/$suite-$side-r$r.log
    if [ "$suite" = element-web ]; then
      NATIVE_DOM_REALWORLD_INSTALL=$inst timeout 2400 pnpm bench:real:raw -- --suite=element-web --dom=native-dom --runs=1 --warmup=0 --env=ND_COMPARE_POOL=realm --json=$out/$suite-$side-r$r.json > $log 2>&1
    else
      NATIVE_DOM_REALWORLD_INSTALL=$inst timeout 2400 pnpm bench:browser -- --project=$suite --mode=native-dom --runs=1 --env=ND_COMPARE_POOL=realm --json=$out/$suite-$side-r$r.json > $log 2>&1
    fi
    echo "$(date -u +%H:%M:%S) $suite r$r $side: $(grep -E 'run 1' $log | sed 's/log=.*//' | cut -c1-200)" | tee -a $out/summary.txt
  done
done
