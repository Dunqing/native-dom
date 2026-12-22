#!/bin/bash
# Interleaved callgrind runs: head base head base (2 each)
for r in 1 2; do for side in head base; do echo "== $side-$r"; /home/user/t973/scripts/cg.sh $side $r; done; done
