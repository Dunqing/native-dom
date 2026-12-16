#!/bin/bash
# Interleaved: A = base install, B = head install, A2 = base again (A/A), rotating order.
OUT=${OUT:-/home/user/fx779/ab}; ROUNDS=${ROUNDS:-8}; mkdir -p $OUT
run() { (cd $1 && T779_ENV=name T779_LABEL=$2 T779_FILE=$OUT/files.jsonl T779_OUT=$OUT/runs.jsonl npx vitest run >/dev/null 2>&1) || echo "FAIL $2 round $r"; }
(cd /home/user/fx779 && npx vitest run >/dev/null 2>&1); (cd /home/user/fx779-head && npx vitest run >/dev/null 2>&1)
for r in $(seq 1 $ROUNDS); do
  case $((r % 3)) in 0) order="A B A2";; 1) order="B A2 A";; 2) order="A2 A B";; esac
  for s in $order; do case $s in B) run /home/user/fx779-head B;; *) run /home/user/fx779 $s;; esac; done
done
