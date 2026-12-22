#!/bin/bash
# Interleaved wall-time runs: each round runs head, base and head2 (a byte copy of head: the A/A
# control) in a rotated order, one process each. Swaps the binding by atomic rename.
set -e
rounds=${1:-12}; iters=${2:-3000}; warm=${3:-300}
B=/home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node
out=/home/user/t973/wall.tsv
cp /home/user/t973/bin/head.node /home/user/t973/bin/head2.node
sides=(head base head2)
for r in $(seq 1 $rounds); do
  for k in 0 1 2; do
    side=${sides[$(( (r + k) % 3 ))]}
    cp /home/user/t973/bin/$side.node $B.tmp && mv $B.tmp $B
    res=$(/opt/node24/bin/node /home/user/t973/scripts/wall.mjs $iters $warm)
    printf '%s\t%s\t%s\t%s\n' "$r" "$side" "$(md5sum $B | cut -c1-8)" "$res" | tee -a $out
  done
done
