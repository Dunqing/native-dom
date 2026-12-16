#!/bin/bash
# Interleaved rounds: name (A), path (B), name again (A'), rotating order each round.
cd /home/user/fx779
OUT=${OUT:-out}; ROUNDS=${ROUNDS:-8}
T779_ENV=name T779_LABEL=warm npx vitest run >/dev/null 2>&1
for r in $(seq 1 $ROUNDS); do
  case $((r % 3)) in 0) order="A B A2";; 1) order="B A2 A";; 2) order="A2 A B";; esac
  for s in $order; do
    case $s in A|A2) e=name;; B) e=path;; esac
    T779_ENV=$e T779_LABEL=$s T779_FILE=$OUT/files.jsonl T779_OUT=$OUT/runs.jsonl npx vitest run >/dev/null 2>&1 || echo "FAIL $s round $r"
  done
done
