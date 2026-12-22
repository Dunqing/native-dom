#!/bin/bash
# run.sh <side> <in> <out> [verify]: verify=1 sets NATIVE_DOM_LAYOUT_VERIFY=1 (panics recorded as #verify)
s=$1; bin=$(cat /home/user/t970/bin-$s)
if [ "$4" = 1 ]; then export NATIVE_DOM_LAYOUT_VERIFY=1; else unset NATIVE_DOM_LAYOUT_VERIFY; fi
T970_IN=$2 T970_OUT=$3 $bin --ignored --exact layout::tests::zz_t970 -q > $3.log 2>&1 || echo "$s $2 fail"
