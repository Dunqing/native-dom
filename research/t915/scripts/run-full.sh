#!/usr/bin/env bash
# One timed run of the whole n8n suite on native-dom (n8n's own config), with
# CPU (cpu-wrap.py) and per-process memory samples. Usage: run-full.sh <out>
set -uo pipefail
out=$1
here=$(dirname "$(realpath "$0")")
export PATH=/opt/node24/bin:$PATH NATIVE_DOM_REALWORLD_ROOT=/tmp/native-dom-realworld
mkdir -p "$out"
cd /home/user/monitor-native-dom
CPU_WRAP_OUT=$out/cpu.jsonl python3 "$here/cpu-wrap.py" pnpm -s bench:real:raw -- --suite=n8n --dom=native-dom \
  --runs=1 --warmup=0 --json=$out/full.json \
  --env=T915_MEM_DIR=$out/mem-full --env="NODE_OPTIONS=${NODE_OPTIONS:-} --require=$here/mem-sampler.cjs" \
  > "$out/full.log" 2>&1
echo "full exit $?" >> "$out/status.txt"
