#!/usr/bin/env bash
# Interleaved timing: rounds of sides over timing-files.txt; results appended to timing/times.jsonl.
# Usage: timing.sh <rounds> <side>...   side = dom:pool (pool: threads, realm, vmThreads); a repeated side is the A/A control.
set -u
rounds=$1; shift
export PATH=/home/user/node24/node-v24.24.0-linux-x64/bin:$PATH
cd /home/user/langgenius/dify/web
out=${OUT:-/home/user/t978/timing}; mkdir -p $out
for r in $(seq 1 $rounds); do
  sides=("$@"); n=${#sides[@]}
  for j in $(seq 0 $((n-1))); do
    # Rotate the order each round so no side always runs first.
    idx=$(( (j + r - 1) % n )); k=$((idx+1)); side=${sides[$idx]}; dom=${side%%:*}; pool=${side##*:}
    label="r$r-s$k-$dom-$pool"
    [ -s $out/$label.json ] && continue
    TEST_DOM=$dom TEST_POOL=$pool python3 /home/user/t978/runm.py $label $out/times.jsonl -- \
      ../node_modules/.bin/vp test run --project unit --reporter=json --outputFile=$out/$label.json $(cat /home/user/t978/timing-files.txt) > $out/$label.log 2>&1
  done
  /home/user/t978/push.sh "timing round $r" || true
done
