#!/bin/bash
# warmup-rounds.sh <out dir> <rounds>: interleaved processes, rotating order; each process 60 runs x 1 rep.
out=$1; rounds=${2:-6}; mkdir -p $out; D=/home/user/native-dom/packages/runtime/dist
sides=(realm realm-hostwl window same window-aa)
for r in $(seq 1 $rounds); do
  n=${#sides[@]}; off=$(( (r - 1) % n ))
  for i in $(seq 0 $((n - 1))); do
    side=${sides[$(( (i + off) % n ))]}
    mode=${side%%-*}; wl=realm; [ $side = realm-hostwl ] && wl=host
    WL=$wl node --expose-gc --no-compilation-cache /home/user/t829/scripts/warmup-bench.mjs $D $mode 60 1 > $out/$side-r$r.json
  done
done
