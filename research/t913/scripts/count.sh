#!/bin/bash
set -u
cd /home/user/monitor-native-dom
for side in ${SIDES:-base-cnt head-cnt}; do
  export NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side
  pnpm bench:real:install --tarballs=/home/user/pk-$side > /home/user/t913/data/install-$side.log 2>&1 || { echo "install $side failed"; continue; }
  for suite in antd mantine; do
    out=/home/user/t913/data/$suite-$side; rm -rf $out; mkdir -p $out
    pnpm bench:real:raw --suite=$suite --dom=native-dom --runs=1 --warmup=0 \
      --env=NODE_OPTIONS=--require=/home/user/t913/count-preload.cjs --env=T913_OUT=$out \
      --env=T913_BINDING=$NATIVE_DOM_REALWORLD_INSTALL/suites/$suite/node_modules/@native-dom/native-core \
      > /home/user/t913/data/$suite-$side.run.txt 2>&1
    node /home/user/t913/agg.mjs $out > /home/user/t913/data/$suite-$side.txt 2>&1
  done
done
echo DONE
