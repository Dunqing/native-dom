#!/usr/bin/env bash
# usage: run1.sh <out-prefix> <command...>; records wall, tree CPU by thread, harness JSON at <out-prefix>.json
p=$1; shift
s=$(date +%s.%N)
/tmp/claude-0/s/407142670295/scratchpad/sampled.sh $p.threads.json -- "$@" > $p.log 2>&1
rc=$?
e=$(date +%s.%N)
echo "{\"rc\":$rc,\"outerWallS\":$(echo "$e - $s" | bc)}" > $p.meta.json
