#!/bin/bash
# Usage: runpoly.sh <out.jsonl> <rounds> <variants...>; interleaves variants, rotating the order each round.
out=$1; rounds=$2; shift 2; vars=("$@")
N22=/opt/node22/bin/node; N24=/opt/node24/bin/node; N26=/tmp/claude-0/s/315184415373/scratchpad/node-v26.15.0-linux-x64/bin/node
for r in $(seq 1 $rounds); do
  for node in $N22 $N24 $N26; do for K in 1 16; do
    n=${#vars[@]}
    for i in $(seq 0 $((n-1))); do v=${vars[$(( (i + r) % n ))]}
      RT=$v $node poly2.mjs $K >> $out
    done
  done; done
done
