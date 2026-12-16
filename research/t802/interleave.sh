#!/usr/bin/env bash
# interleave.sh <rounds> <suite> : alternates base/new own-cost runs on separate install roots
set -uo pipefail
export PATH=/opt/node24/bin:$PATH
S=/tmp/claude-0/s/389121051833/scratchpad
cd /home/user/monitor-native-dom
for side in base new; do
  if [ ! -f /home/user/inst-$side/.done ]; then
    NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side pnpm -s bench:real:install --tarballs=$S/pack-$side > $S/inst-$side.log 2>&1 && touch /home/user/inst-$side/.done
  fi
done
for r in $(seq 1 $1); do
  order="base new"; [ $((r % 2)) -eq 0 ] && order="new base"
  for side in $order; do
    NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side pnpm -s bench:real:raw -- --suite=$2 --dom=native-dom --runs=1 --warmup=0 --own-cost --own-cost-runs=1 --json=$S/il2-$2-$side-$r.json > $S/il2-$2-$side-$r.log 2>&1
    echo "$2 $side $r exit $? $(grep -o 'domCpu=[0-9.]*s' $S/il2-$2-$side-$r.log | tail -1)"
  done
done
