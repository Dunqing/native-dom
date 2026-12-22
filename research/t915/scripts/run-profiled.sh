#!/usr/bin/env bash
# One timed and one CPU-profiled run (harness --own-cost) of each given n8n
# part on the given DOMs, keeping the profiles. Keeps the container's
# NODE_OPTIONS (the harness adds --cpu-prof to it for the profiled run).
# Usage: run-profiled.sh <out> <dom[,dom]> <parts...>
set -uo pipefail
out=$1 doms=$2; shift 2
here=$(dirname "$(realpath "$0")")
export PATH=/opt/node24/bin:$PATH NATIVE_DOM_REALWORLD_ROOT=/tmp/native-dom-realworld
mkdir -p "$out"
cd /home/user/monitor-native-dom
for p in "$@"; do
  tag=part$p-${doms//,/-}
  CPU_WRAP_OUT=$out/cpu.jsonl python3 "$here/cpu-wrap.py" pnpm -s bench:real:raw -- --suite=n8n --dom=$doms \
    --known-failures-for=native-dom,happy-dom,jsdom --runs=1 --warmup=0 --shard=$p/12 \
    --own-cost --save-profiles=$out/prof-$tag --json=$out/$tag.json > "$out/$tag.log" 2>&1
  echo "$tag exit $?" >> "$out/status.txt"
done
