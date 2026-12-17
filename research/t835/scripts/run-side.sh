#!/usr/bin/env bash
# run-side.sh <label> <mode: prof|nodeloads|plain> <harness: real|browser> <suite> [harness args...]
# Runs one harness pass with the t835 switch set; outputs under $OUT/<label>/.
set -uo pipefail
extra=()
label=$1; mode=$2; harness=$3; suite=$4; shift 4
OUT=${OUT:-/home/user/t835/data}; d=$OUT/$label; rm -rf "$d"; mkdir -p "$d"
case $mode in
  prof) echo "{\"trace\":\"$d/trace\",\"prof\":\"$d/prof\"}" > /home/user/t835/switch.json ;;
  nodeloads) echo "{}" > /home/user/t835/switch.json; extra=(--env=T835_NODE_LOADS=$d/nodeloads --env=NODE_OPTIONS=--import=/home/user/t835/scripts/node-load-count.mjs) ;;
  plain) echo "{}" > /home/user/t835/switch.json ;;
  # module counts only: the Vitest trace plus Node's own loader (no profiler)
  counts) echo "{\"trace\":\"$d/trace\"}" > /home/user/t835/switch.json; extra=(--env=T835_NODE_LOADS=$d/nodeloads --env=NODE_OPTIONS=--import=/home/user/t835/scripts/node-load-count.mjs) ;;
  # whole-process --cpu-prof (forks pools), with the harness's exit preload so SIGTERM'd workers write it
  cpuprof) echo "{\"trace\":\"$d/trace\"}" > /home/user/t835/switch.json; extra=("--env=NODE_OPTIONS=--require=/home/user/monitor-native-dom/src/realworld-cpu-prof-exit.cjs --cpu-prof --cpu-prof-dir=$d/prof --cpu-prof-interval=500") ;;
esac
cd /home/user/monitor-native-dom
if [ "$harness" = real ]; then
  pnpm bench:real:raw --suite=$suite --warmup=0 --runs=1 --json=$d/report.json "${extra[@]}" "$@" > $d/harness.log 2>&1
else
  pnpm bench:browser --project=$suite --mode=native-dom --runs=1 --json=$d/report.json "${extra[@]}" "$@" > $d/harness.log 2>&1
fi
rc=$?
echo "{}" > /home/user/t835/switch.json
grep -E 'exit=|passed=' $d/harness.log | tail -2 | cut -c1-300
echo "$label rc=$rc"
