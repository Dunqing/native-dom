#!/usr/bin/env bash
# One run of one side of one suite through monitor-native-dom's harness, as the
# Benchmark workflow's sides run (src/benchmark.ts suiteSides):
#   side.sh <suite> <side> <out.json> [extra harness args...]
# sides: realm (native-dom, realmPool), project (native-dom, project's pool),
#        happy-off (happy-dom, --no-isolate), happy (happy-dom, isolated),
#        native-off (native-dom, project pool, --no-isolate)
set -euo pipefail
suite=$1 side=$2 out=$3; shift 3
MON=${MON:-/home/user/monitor-native-dom}
SKIP=$MON/benchmarks/benchmark-skip-tests.json
case $side in
  realm) args=(--dom=native-dom --env=ND_COMPARE_POOL=realm) ;;
  project) args=(--dom=native-dom) ;;
  happy-off) args=(--dom=happy-dom --runner-arg=--no-isolate) ;;
  happy) args=(--dom=happy-dom) ;;
  native-off) args=(--dom=native-dom --runner-arg=--no-isolate) ;;
  *) echo "unknown side $side" >&2; exit 2 ;;
esac
cd "$MON"
exec pnpm -s bench:real:raw -- --suite="$suite" "${args[@]}" \
  --known-failures-for=native-dom,happy-dom,jsdom --skip-tests="$SKIP" \
  --runner-arg=--fsModuleCachePath=/tmp/native-dom-realworld/.native-dom-install/fs-cache/"$suite-$side" \
  --runner-arg=--reporter="$MON/src/benchmark-reporter.mjs" \
  --runner-arg=--no-cache --runs=1 --warmup=0 --json="$out" "$@"
