#!/usr/bin/env bash
# Interleaved timed runs of one n8n part on native-dom, happy-dom and jsdom
# (same tests: --known-failures-for all three), rotating the order each round,
# with CPU per run (cpu-wrap.py: user and sys of the whole process tree).
# Usage: run-ab.sh <out> <part> <rounds>
set -uo pipefail
out=$1 part=$2 rounds=$3
here=$(dirname "$(realpath "$0")")
export PATH=/opt/node24/bin:$PATH NATIVE_DOM_REALWORLD_ROOT=/tmp/native-dom-realworld
mkdir -p "$out"
cd /home/user/monitor-native-dom
doms=(native-dom happy-dom jsdom)
for r in $(seq 1 "$rounds"); do
  for i in 0 1 2; do
    dom=${doms[$(( (i + r - 1) % 3 ))]}
    tag=r$r-$dom
    CPU_WRAP_OUT=$out/cpu.jsonl python3 "$here/cpu-wrap.py" pnpm -s bench:real:raw -- --suite=n8n --dom=$dom \
      --known-failures-for=native-dom,happy-dom,jsdom --runs=1 --warmup=0 --shard=$part/12 --json=$out/$tag.json \
      --env=T915_MEM_DIR=$out/mem-$tag --env="NODE_OPTIONS=${NODE_OPTIONS:-} --require=$here/mem-sampler.cjs" \
      > "$out/$tag.log" 2>&1
    echo "$tag exit $?" >> "$out/status.txt"
  done
done
