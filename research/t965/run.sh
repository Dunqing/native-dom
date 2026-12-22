#!/bin/bash
# usage: run.sh <test> <side> <cases...>   side: head | main | t953
P=/tmp/claude-0/s/090652480817/scratchpad/probe; test=$1; s=$2; shift 2
case $s in head) d=/home/user/native-dom;; main) d=/home/user/nd-main;; t953) d=/home/user/nd-t953;; esac
for c in "$@"; do b=${c%.txt}
  (cd $d && CARGO_TARGET_DIR=/home/user/tgt-$s-dbg PROBE=$P/$c PROBE_OUT=$P/$b.$s cargo test -q -p native_dom_native_core --lib $test -- --ignored --exact layout::tests::$test > $P/$b.$s.log 2>&1 || echo "$s $c fail")
done
