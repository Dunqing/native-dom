#!/bin/bash
# fuzz.sh <side> <prefix...>  runs in parallel (max 4)
s=$1; shift
for p in "$@"; do /home/user/data/run.sh $s $p.txt $p.$s & 
  while [ $(jobs -r | wc -l) -ge 4 ]; do sleep 1; done; done; wait
