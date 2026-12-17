#!/bin/bash
# usage: bits-rounds.sh <prefix> <rounds>; sides n22, n26, aa (= n22 again), order rotated
P=$1; N=$2; cd /home/user/research-t846/scripts
for r in $(seq 1 $N); do
  case $((r % 3)) in 1) order="n22 n26 aa";; 2) order="n26 aa n22";; 0) order="aa n22 n26";; esac
  for side in $order; do V=node22; [ $side = n26 ] && V=node26; ./bits.sh $V ${P}r$r-$side; done
done
