#!/usr/bin/env bash
# measure.sh <label> <packdir>
set -uo pipefail
export PATH=/opt/node24/bin:$PATH
S=/tmp/claude-0/s/389121051833/scratchpad
cd /home/user/monitor-native-dom
pnpm -s bench:real:install --tarballs="$2" > $S/install-$1.log 2>&1 || { echo INSTALL FAIL; exit 1; }
for suite in tldraw-ui radix-ui; do
  pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --runs=3 --warmup=1 --own-cost --own-cost-runs=2 --json=$S/own-$1-$suite.json > $S/own-$1-$suite.log 2>&1
  echo "$suite exit $?"
done
