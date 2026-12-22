#!/usr/bin/env bash
# usage: run.sh <outdir> <rounds> <config>... ; config = commit:node:pool  (pool = forks|realm)
set -u
out=$1; rounds=$2; shift 2
mkdir -p "$out"
cd /home/user/monitor-native-dom
cfgs=("$@"); n=${#cfgs[@]}
for ((r=0; r<=rounds; r++)); do   # round 0 = warmup
  for ((i=0; i<n; i++)); do
    c=${cfgs[$(( (i + r) % n ))]}
    IFS=: read -r commit node pool <<<"$c"
    tag="$commit-$node-$pool"
    extra=(); [ "$pool" = realm ] && extra=(--env=ND_COMPARE_POOL=realm)
    start=$(date +%s.%N)
    PATH=/home/user/nodes/node-v$node-linux-x64/bin:$PATH NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst/$commit \
      pnpm -s bench:real --suite=directus --dom=native-dom --runs=1 --warmup=0 \
      --runner-arg=--fsModuleCachePath=/home/user/inst/$commit/fs-cache/$tag --runner-arg=--no-cache \
      "${extra[@]}" --json="$out/$tag-r$r.json" > "$out/$tag-r$r.log" 2>&1
    rc=$?
    end=$(date +%s.%N)
    echo "$r $tag rc=$rc wall=$(echo "$end - $start" | bc)" | tee -a "$out/summary.txt"
  done
done
