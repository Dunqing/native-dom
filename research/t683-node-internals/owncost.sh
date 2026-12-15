#!/bin/bash
# Usage: owncost.sh <suite> <rounds> <outdir> <variant>... ; variant = name of $S/inst-<name>; rotates order each round.
S=/tmp/claude-0/s/315184415373/scratchpad
suite=$1; rounds=$2; out=$3; shift 3; vars=("$@"); n=${#vars[@]}
mkdir -p $out; cd /home/user/monitor-native-dom
for r in $(seq 1 $rounds); do
  for i in $(seq 0 $((n-1))); do v=${vars[$(( (i + r) % n ))]}
    NATIVE_DOM_REALWORLD_INSTALL=$S/inst-$v pnpm bench:real:raw -- --suite=$suite --dom=native-dom --runs=0 --own-cost --own-cost-runs=1 --json=$out/$suite-$v-r$r.json > $out/$suite-$v-r$r.log 2>&1
    echo "$suite $v r$r exit $?"
  done
done
