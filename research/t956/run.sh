#!/bin/bash
# usage: run.sh tag   (expects $P/tag.cases.json and tag.chromium.json)
P=/tmp/claude-0/s/710503255681/scratchpad/probe; T=$1; C=$P/$T.cases.json
for side in head:/home/user/nd-head base:/home/user/nd-main; do
  n=${side%%:*}; dir=${side#*:}
  cp $P/probe-t933.test.ts $dir/packages/runtime/src/editing/
  (cd $dir/packages/runtime && PROBE_CASES=$C PROBE_OUT=$P/$T.$n.json pnpm exec vp test run src/editing/probe-t933.test.ts > $P/$T.$n.log 2>&1 || { echo "$n failed"; tail -20 $P/$T.$n.log; }) &
done
wait
rm -f /home/user/nd-head/packages/runtime/src/editing/probe-t933.test.ts /home/user/nd-main/packages/runtime/src/editing/probe-t933.test.ts
PROBE_DIR=$P node $P/compare.mjs $T
