#!/bin/bash
# usage: rounds-cpu.sh <prefix> <rounds>; base=tri, new=tri-new, aa=tri-new again; worker CPU via cpu-preload.cjs
P=$1; N=$2
for r in $(seq 1 $N); do
  case $((r % 3)) in 1) order="base new aa";; 2) order="new aa base";; 0) order="aa base new";; esac
  for side in $order; do T=/home/user/tri-new; [ $side = base ] && T=/home/user/tri
    L=${P}r$r-$side; rm -f /home/user/runs/$L.cpu
    T847_CPU_LOG=/home/user/runs/$L.cpu NODE_OPTIONS="--require=/home/user/monitor-native-dom/src/realworld-cpu-prof-exit.cjs --require=/home/user/t847/cpu-preload.cjs" /home/user/t847/run.sh $T $L | tr '\n' ' '
    awk '/workers\/forks.js/{s+=$3;n++} END{printf "workerCPU %.2f s (%d workers)\n", s/1000, n}' /home/user/runs/$L.cpu
  done
done
