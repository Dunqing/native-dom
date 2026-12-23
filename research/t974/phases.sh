#!/bin/bash
# Rotating single runs of one suite per native-dom install, printing the harness's phase line.
# usage: phases.sh SUITE ROUNDS side...   (side = /home/user/inst-<side>)
suite=$1; rounds=$2; shift 2; sides=("$@")
export PATH=/opt/devtools/node-26.15.0/bin:$PATH
cd /home/user/dunqing/monitor-native-dom
for ((r=0; r<=rounds; r++)); do
  n=${#sides[@]}; k=$((r % n))
  for ((i=0; i<n; i++)); do
    s=${sides[$(((i + k) % n))]}
    line=$(NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$s pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --runs=1 --warmup=0 2>&1 | grep -m1 '\[native-dom\] run 1:')
    echo "r$r $s ${line#*run 1: }"
  done
done
