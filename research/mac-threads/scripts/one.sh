#!/bin/bash
set -eu
# Run from the monitor checkout. "observe" must be on PATH.
here=$(cd "$(dirname "$0")" && pwd)
suite=$1 side=$2
export MAC_OUT=$3
unset RAYON_NUM_THREADS RAYON_RS_NUM_CPUS TOKIO_WORKER_THREADS ROLLDOWN_WORKER_THREADS ROLLDOWN_MAX_BLOCKING_THREADS MAC_MAX MAC_DIAG NODE_OPTIONS
case $side in
  default|aa) ;;
  diag|diag-cold|diag-warm|diag-ps) export MAC_DIAG=$side ;;
  diag-1) export MAC_DIAG=$side RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 ROLLDOWN_WORKER_THREADS=1 ;;
  half) export MAC_MAX=${4:?half worker count} ;;
  four-workers) export MAC_MAX=4 ;;
  canvas) export TOKIO_WORKER_THREADS=1 ROLLDOWN_WORKER_THREADS=24 ;;
  generic) export RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 ;;
  1|2|4) export RAYON_NUM_THREADS=$side TOKIO_WORKER_THREADS=$side ROLLDOWN_WORKER_THREADS=$side ;;
  *) exit 2 ;;
esac
case $suite in
  preact|vuetify) args=(src/browser-mode.ts --project="$suite" --mode=native-dom) ;;
  directus|element-web) args=(src/realworld.ts --suite="$suite" --dom=native-dom --runs=1 --warmup=0) ;;
  *) exit 2 ;;
esac
exec node --import tsx --import "$here/measure.mjs" "${args[@]}" --env=ND_COMPARE_POOL=realm --json="$MAC_OUT.json"
