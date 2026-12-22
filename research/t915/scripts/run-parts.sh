#!/usr/bin/env bash
# Timed pass over n8n's 12 parts on native-dom (n8n's own config: Vitest's
# default forks pool), one harness run each, with CPU (cpu-wrap.py) and per-
# process memory samples (mem-sampler.cjs). Keeps the caller's NODE_OPTIONS
# (the container sets --max-old-space-size=8192; replacing it left workers at
# V8's 2240 MB default, and WorkflowSettings.test.ts runs out of heap there on
# every DOM). Usage: run-parts.sh <out> [parts...]
set -uo pipefail
out=$1; shift
parts=${*:-1 2 3 4 5 6 7 8 9 10 11 12}
here=$(dirname "$(realpath "$0")")
export PATH=/opt/node24/bin:$PATH NATIVE_DOM_REALWORLD_ROOT=/tmp/native-dom-realworld
mkdir -p "$out"
cd /home/user/monitor-native-dom
for p in $parts; do
  tag=part$p${TAG:-}
  CPU_WRAP_OUT=$out/cpu.jsonl python3 "$here/cpu-wrap.py" pnpm -s bench:real:raw -- --suite=n8n --dom=native-dom \
    --runs=1 --warmup=0 --shard=$p/12 --json=$out/$tag.json \
    --env=T915_MEM_DIR=$out/mem-$tag --env="NODE_OPTIONS=${NODE_OPTIONS:-} --require=$here/mem-sampler.cjs" \
    > "$out/$tag.log" 2>&1
  echo "$tag exit $?" >> "$out/status.txt"
done
