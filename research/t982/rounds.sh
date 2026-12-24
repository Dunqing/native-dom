#!/usr/bin/env bash
# t982: rounds.sh <outdir> <rounds> <list> <side>...  side = label:dom:pool ; order rotates each round.
set -u
outdir=$1 rounds=$2 list=$3; shift 3
for r in $(seq 1 $rounds); do
  sides=("$@"); n=${#sides[@]}
  for j in $(seq 0 $((n-1))); do
    idx=$(( (j + r - 1) % n )); IFS=: read -r name dom pool <<< "${sides[$idx]}"
    label="r$r-$name"
    [ -s $outdir/$label.json ] && continue
    /home/user/t982/run.sh $outdir $label $dom $pool $list
  done
  /home/user/t982/push.sh "$outdir round $r" >/dev/null 2>&1 || true
done
