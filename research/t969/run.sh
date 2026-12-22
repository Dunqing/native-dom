#!/bin/bash
# run.sh <side> <in> <out> [NOVERIFY]
s=$1; bin=$(cat /home/user/data/bin-$s); 
if [ -n "$4" ]; then export NOVERIFY=1; fi
PROBE=$2 PROBE_OUT=$3 $bin --ignored --exact layout::tests::zz_fuzz -q > $3.log 2>&1 || echo "$s $2 fail"
