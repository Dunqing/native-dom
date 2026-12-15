#!/bin/bash
# One realmPool() run of a suite through monitor-native-dom's harness.
# usage: one.sh <suite> <out-prefix> [maxWorkers|default] [time|probe|prof] [shard]
set -eu
here=$(cd "$(dirname "$0")" && pwd)
suite=$1
export RW_OUT=$2 RW_MODE=${4:-time}
unset RW_MAX NODE_OPTIONS RAYON_NUM_THREADS TOKIO_WORKER_THREADS ROLLDOWN_WORKER_THREADS
[ "${3:-default}" = default ] || export RW_MAX=$3
shard=${5:-}
case $suite in
  preact|vuetify) args=(src/browser-mode.ts --project="$suite" --mode=native-dom) ;;
  directus|element-web|n8n) args=(src/realworld.ts --suite="$suite" --dom="${RW_DOM:-native-dom}" --runs=1 --warmup=0 ${shard:+--shard=$shard}) ;;
  *) exit 2 ;;
esac
if [ -n "${RW_INSTALL:-}" ]; then export NATIVE_DOM_REALWORLD_INSTALL="$RW_INSTALL"; else unset NATIVE_DOM_REALWORLD_INSTALL; fi
rm -f "$2".snap-* "$2".start-* "$2".snapshot-pid "$2".start-pid
cd "$M"
# RW_DOM=happy-dom|jsdom runs that environment on the suite's pool, or the one RW_EXTRA names.
if [ -n "${RW_DOM:-}" ]; then pool=(); else pool=(--env=ND_COMPARE_POOL=realm); fi
exec node --import tsx --import "$here/measure.mjs" "${args[@]}" ${pool[@]+"${pool[@]}"} --json="$RW_OUT.json"
