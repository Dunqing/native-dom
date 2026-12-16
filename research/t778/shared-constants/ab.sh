#!/bin/bash
# Interleaved A/B of realm-bench.mjs: <rounds> <iters> <out.jsonl> <node> <sideA> <sideB>
R=$1; I=$2; OUT=$3; N=$4; A=$5; B=$6
for r in $(seq $R); do
  if (( r % 2 )); then order="$A $B"; else order="$B $A"; fi
  for s in $order; do
    $N --expose-gc --experimental-vm-modules --no-warnings $(dirname "$0")/realm-bench.mjs $s $I >> $OUT
  done
done
