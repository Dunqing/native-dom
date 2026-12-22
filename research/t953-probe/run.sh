#!/bin/bash
# usage: run.sh <cases.txt> <side...>   side: base (nd-base) | head (native-dom)
P=/tmp/claude-0/s/662753052089/scratchpad/probe; c=$P/$1; b=${c%.txt}; shift
for s in "$@"; do
  case $s in base) d=/home/user/nd-base; t=/home/user/nd-base/target;; head) d=/home/user/native-dom; t=/home/user/tgt-head-dbg;; esac
  (cd $d && CARGO_TARGET_DIR=$t PROBE=$c PROBE_OUT=$b.$s cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored > $b.$s.log 2>&1 || echo $s-fail)
done
