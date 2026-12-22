#!/bin/bash
# usage: probe.sh head|main cases out [extra env]
side=$1; cases=$2; out=$3
if [ $side = head ]; then dir=/home/user/wt-head; tgt=/home/user/tgt-head; elif [ $side = base ]; then dir=/home/user/wt-base; tgt=/home/user/tgt-head; else dir=/home/user/native-dom; tgt=/home/user/tgt-main; fi
cd $dir && PROBE=$cases PROBE_OUT=$out CARGO_TARGET_DIR=$tgt cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored >/dev/null 2>$out.err; echo "$side exit $?"
