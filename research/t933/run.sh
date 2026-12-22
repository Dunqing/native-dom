#!/bin/bash
# usage: run.sh cases.json tag
set -e
C=$(realpath $1); T=$2; D=/home/user/probe
node $D/chromium.mjs $C $D/$T.chromium.json &
trap "rm -f /home/user/native-dom/packages/runtime/src/editing/probe-t933.test.ts /home/user/nd-base/packages/runtime/src/editing/probe-t933.test.ts" EXIT
for side in head:/home/user/native-dom base:/home/user/nd-base; do
  n=${side%%:*}; dir=${side#*:}
  cp $D/probe-t933.test.ts $dir/packages/runtime/src/editing/
  (cd $dir/packages/runtime && PROBE_CASES=$C PROBE_OUT=$D/$T.$n.json pnpm exec vp test run src/editing/probe-t933.test.ts > $D/$T.$n.log 2>&1 || { echo "$n failed"; tail -20 $D/$T.$n.log; }) &
done
wait
node $D/compare.mjs $T
