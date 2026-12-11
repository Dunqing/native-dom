#!/bin/bash
# 3 interleaved rounds of default, realm, happy-dom vmThreads, plus an A/A realm run per round.
# CPU = user+sys of the whole harness process tree (bash `time`).
cd /home/user/native-dom
D=/home/user/board/research/t590/data
TIMEFORMAT="%U %S"
for r in 1 2 3; do
  for side in default realm happy realm-aa; do
    case $side in
      default) args="--dom=native-dom";;
      realm|realm-aa) args="--dom=native-dom --pool=vmThreads";;
      happy) args="--dom=happy-dom --pool=vmThreads";;
    esac
    { time pnpm --filter @native-dom/bench bench:real:raw -- --suite=tldraw-editor $args --runs=1 --warmup=0 --json=$D/r$r-$side.json > $D/r$r-$side.log 2>&1 ; } 2> $D/r$r-$side.cpu
  done
done
