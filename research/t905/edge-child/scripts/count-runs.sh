#!/usr/bin/env bash
# RESEARCH t905: one counted run of antd and Mantine per side (base, head).
set -uo pipefail
R=/home/user/research-t905
cd /home/user/monitor-native-dom
for side in base head; do
  if [ $side = base ]; then src=/home/user/nd-base; else src=/home/user/native-dom; fi
  inst=/tmp/nd-install-$side-cnt
  NATIVE_DOM_REALWORLD_INSTALL=$inst pnpm -s bench:real:install --native-dom=$src > $R/data/install-$side-cnt.log 2>&1 || { echo "$side install failed"; continue; }
  for suite in antd mantine; do
    O=$R/data/edge-$side-$suite; rm -rf $O; mkdir -p $O
    NATIVE_DOM_REALWORLD_INSTALL=$inst pnpm bench:real:raw -- --suite=$suite --dom=native-dom --runs=1 --warmup=0 \
      --env=NODE_OPTIONS=--require=$R/scripts/count-preload.cjs --env=T905_OUT=$O \
      --env=T905_BINDING=$inst/suites/$suite/node_modules/@native-dom/native-core > $O.run.txt 2>&1
    echo "$side $suite exit $? $(grep -o 'passed=[0-9/]*' $O.run.txt | head -1)"
    node $R/scripts/agg.mjs $O > $O.txt
  done
done
