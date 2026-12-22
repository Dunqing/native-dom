#!/bin/bash
cd /home/user/t970/fz
t0=$(date +%s)
for s in 1 2 3 4 5; do for side in main head; do echo "/home/user/t970/run.sh $side s$s.txt s$s.$side 1"; echo "/home/user/t970/run.sh $side s$s.txt s$s.$side.nv"; done; done | xargs -P 3 -I{} bash -c {}
echo native done $(( $(date +%s)-t0 ))s
for s in 1 2 3 4 5; do echo "node /home/user/t970/chrome970.cjs s$s.txt s$s.chrome"; done | xargs -P 2 -I{} bash -c {} >/dev/null
echo chrome done $(( $(date +%s)-t0 ))s
