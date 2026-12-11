#!/usr/bin/env bash
# t594: chatwoot, native-dom default / realm / happy-dom vmThreads / jsdom vmThreads (+A/A).
# Each run = one `bench:real:raw` call (warmup 0, 1 run) wrapped in mem-run.mjs for CPU; wall and
# peak PSS come from the harness JSON. Rotating order. Usage: bm.sh <outdir> <first round> <last round>
set -uo pipefail
out=$(readlink -f "$1"); r0=$2; r1=$3; mkdir -p "$out"
S=$(dirname "$(readlink -f "$0")")
export NATIVE_DOM_REALWORLD_ROOT=/home/user/rw
sides=(nd ndAA rm rmAA hv jv); n=${#sides[@]}
args_of() { case $1 in
  nd|ndAA) echo "--dom=native-dom";;
  rm|rmAA) echo "--dom=native-dom --pool=vmThreads";;
  hv) echo "--dom=happy-dom --pool=vmThreads";;
  jv) echo "--dom=jsdom --pool=vmThreads";; esac; }
cd /home/user/main-nd/packages/bench
for ((i = r0; i <= r1; i++)); do for ((j = 0; j < n; j++)); do
  side=${sides[$(((i + j) % n))]}; f=$out/r$i-$side
  [ -s $f.json ] && continue
  node $S/mem-run.mjs $out/bm.jsonl "r$i $side" -- pnpm exec tsx src/realworld.ts --suite=chatwoot $(args_of $side) --runs=1 --warmup=0 --json=$f.json > $f.log 2>&1
  echo "r$i $side exit $? $(date +%T)"
done; done
echo BM-DONE
