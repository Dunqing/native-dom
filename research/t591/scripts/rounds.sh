#!/bin/bash
# Interleaved rounds: r0 eligibility (discarded), r1-r3 timed, rotating side order. Realm twice (A/A).
export NATIVE_DOM_REALWORLD_ROOT=/tmp/nd-rw
OUT=${1:-/home/user/board/research/t591/data}; MAIN=/home/user/main
sides=(native-dom realm happy-dom-vm realm-aa)
args_native_dom="--dom=native-dom"; args_realm="--dom=native-dom --pool=vmThreads"
args_happy_dom_vm="--dom=happy-dom --pool=vmThreads"; args_realm_aa="--dom=native-dom --pool=vmThreads"
args_jsdom_vm="--dom=jsdom --pool=vmThreads"
for r in ${ROUNDS:-0 1 2 3}; do
  for i in 0 1 2 3; do
    s=${sides[$(( (i + r) % 4 ))]}
    f=$OUT/r$r-$s.json; [ -s "$f" ] && continue
    v=args_${s//-/_}; cd $MAIN
    pnpm --filter @native-dom/bench bench:real:raw -- --suite=radix-ui ${!v} --runs=1 --warmup=0 --json=$f > $OUT/r$r-$s.log 2>&1
    rc=$?; times > $OUT/r$r-$s.times; tail -1 $OUT/r$r-$s.times > $OUT/r$r-$s.time; echo "r$r $s exit=$rc cpu(user sys children)=$(cat $OUT/r$r-$s.time)"
  done
done
