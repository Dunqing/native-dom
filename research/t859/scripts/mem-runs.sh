#!/usr/bin/env bash
# t859: one DOM per harness invocation so each process file in T859_MEM_DIR belongs to one run.
# usage: mem-runs.sh <outdir> <rounds> <suite:doms[:pool]>...   (doms comma-separated; pool "realm" sets ND_COMPARE_POOL)
set -u
out=$1; rounds=$2; shift 2
SAMPLER=/tmp/claude-0/s/615217142733/scratchpad/t859/scripts/mem-sampler.cjs
cd /home/user/monitor-native-dom
for r in $(seq ${START:-0} $((rounds-1))); do
  for spec in "$@"; do
    IFS=: read -r suite doms pool <<<"$spec"
    IFS=, read -ra list <<<"$doms"
    n=${#list[@]}
    for i in $(seq 0 $((n-1))); do
      dom=${list[$(( (i + r) % n ))]}
      tag="$suite-$dom${pool:+-$pool}-r$r"
      dir=$out/$tag; mkdir -p "$dir"
      extra=(); [ "$pool" = realm ] && extra=(--env=ND_COMPARE_POOL=realm)
      start=$(date +%s)
      pnpm -s bench:real:raw -- --suite="$suite" --dom="$dom" --runs=1 --warmup=0 "${extra[@]}" \
        --env=NODE_OPTIONS=--require=$SAMPLER --env=T859_MEM_DIR=$dir/procs --json=$dir/report.json > $dir/log.txt 2>&1
      echo "$tag exit=$? $(( $(date +%s) - start ))s $(grep -o 'peakPss=[0-9.]*[A-Za-z]*\|peakProcPss=[0-9.]*[A-Za-z]*\|passed[^,]*' $dir/log.txt | head -3 | tr '\n' ' ')"
    done
  done
done
