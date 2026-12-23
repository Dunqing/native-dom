#!/bin/bash
set -euo pipefail
. /opt/devtools/lib.sh
pin node 26.15.0
echo "node26 at $OPT/node-26.15.0"
M=/home/user/dunqing/monitor-native-dom
for s in a b; do
  export CARGO_TARGET_DIR=/home/user/target-$s
  echo "=== build $s $(date +%T)"
  bash $M/scripts/build-native-dom.sh /home/user/nd-$s /home/user/pack-$s > /home/user/build-$s.log 2>&1 || { echo "FAILED $s"; tail -30 /home/user/build-$s.log; exit 1; }
  echo "=== done $s $(date +%T)"
done
