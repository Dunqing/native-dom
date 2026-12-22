#!/bin/bash
# usage: run-side.sh <side-label>  — runs each suite once per vm pool on the installed native-dom
side=$1; out=/tmp/claude-0/s/004737308261/scratchpad/rwres/$side; mkdir -p $out
export PATH=/opt/node24/bin:$PATH NATIVE_DOM_REALWORLD_ROOT=/tmp/native-dom-realworld
cd /home/user/monitor-native-dom
for suite in ${SUITES:-tanstack-query-core tanstack-react-query tanstack-solid-query tanstack-lit-query vueuse react-hook-form radix-ui reka-ui-core element-plus nuxt-ui lexical mantine}; do
  for pool in ${POOLS:-vmThreads vmForks}; do
    start=$(date +%s)
    pnpm -s bench:real --suite=$suite --dom=native-dom --pool=$pool --runs=1 --warmup=0 --json=$out/$suite-$pool.json > $out/$suite-$pool.log 2>&1
    code=$?
    echo "$suite $pool exit=$code $(( $(date +%s) - start ))s" | tee -a $out/summary.txt
  done
done
