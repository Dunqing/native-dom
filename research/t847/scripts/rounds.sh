#!/bin/bash
# usage: rounds.sh <prefix> <rounds>; base=tri, new=tri-new, aa=tri-new again
P=$1; N=$2
for r in $(seq 1 $N); do
  case $((r % 3)) in 1) order="base new aa";; 2) order="new aa base";; 0) order="aa base new";; esac
  for side in $order; do T=/home/user/tri-new; [ $side = base ] && T=/home/user/tri
    /home/user/t847/run.sh $T ${P}r$r-$side; done
done
