#!/bin/bash
# Interleaved V8 flag sweep of factory-bench.mjs on Node 22/24/26.
# Usage: flags.sh <runtime dist> <out.jsonl> <rounds> <flags...> ("" = no flag)
D=$1; OUT=$2; R=$3; shift 3
B=$(dirname "$0")/factory-bench.mjs
NODES="node /home/user/nodes/node-v24.24.0-linux-x64/bin/node /home/user/nodes/node-v26.15.0-linux-x64/bin/node"
for r in $(seq $R); do for f in "$@"; do for n in $NODES; do
  $n --expose-gc $f $B $D 200 --shared >> $OUT || echo "{\"fail\":\"$n $f\"}" >> $OUT
done; done; done
