#!/usr/bin/env bash
# run_suite.sh <suite> [extra bench:real args...]: realmPool with the t985 patch, then forks.
set -u
suite=$1; shift
D=/tmp/claude-0/s/373636333140/scratchpad/data/$suite
mkdir -p $D; rm -rf $D/t985
cd /home/user/monitor-native-dom
s=$(date +%s)
NATIVE_DOM_T985_OUT=$D/t985 pnpm -s bench:real --suite=$suite --dom=native-dom --runs=1 --warmup=0 --env=ND_COMPARE_POOL=realm --json=$D/realm.json "$@" > $D/realm.log 2>&1
echo "realm exit=$? $(( $(date +%s)-s ))s" >> $D/status
s=$(date +%s)
pnpm -s bench:real --suite=$suite --dom=native-dom --runs=1 --warmup=0 --runner-arg=--pool=forks --json=$D/forks.json "$@" > $D/forks.log 2>&1
echo "forks exit=$? $(( $(date +%s)-s ))s" >> $D/status
