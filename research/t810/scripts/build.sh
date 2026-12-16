#!/bin/bash
set -e
export CARGO_TARGET_DIR=/home/user/cargo-target CARGO_INCREMENTAL=0
cd /home/user/native-dom/packages/bench
for spec in "$@"; do
  name=${spec%%=*}; commit=${spec#*=}
  echo "== $name $commit $(date +%T)"
  pnpm exec tsx src/screen/side.ts --commit="$commit" --dir=/home/user/sides/$name --artifacts=/home/user/sides/artifacts/$name > /home/user/sides/$name.log 2>&1 || { echo "FAIL $name"; tail -20 /home/user/sides/$name.log; exit 1; }
  tail -1 /home/user/sides/$name.log
done
echo done $(date +%T)
