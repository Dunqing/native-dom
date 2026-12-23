#!/usr/bin/env bash
# Usage: full.sh <dom> <nshards> ; runs shards sequentially, skips finished ones, pushes after each.
set -u
dom=$1; n=$2
export PATH=/home/user/node24/node-v24.24.0-linux-x64/bin:$PATH
cd /home/user/langgenius/dify/web
out=/home/user/t978/full; mkdir -p $out
for i in $(seq 1 $n); do
  lab=${LABEL:-$dom}; f=$out/$lab-$i-of-$n.json
  [ -s $f ] && continue
  TEST_DOM=$dom python3 /home/user/t978/runm.py full-$lab-$i/$n $out/times.jsonl -- \
    ../node_modules/.bin/vp test run --project unit --shard=$i/$n --reporter=json --outputFile=$f > $out/$lab-$i-of-$n.log 2>&1
  /home/user/t978/push.sh "data: full $lab shard $i/$n" || true
done
