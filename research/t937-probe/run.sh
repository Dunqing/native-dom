#!/bin/bash
# usage: run.sh <cases.txt> [sides]  -> <cases>.<side>
c=/home/user/rv/probe/$1; b=${c%.txt}
for s in ${2:-base head}; do
  (cd /home/user/rv/$s && CARGO_TARGET_DIR=/home/user/rv/tgt-$s PROBE=$c PROBE_OUT=$b.$s cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored > $b.$s.log 2>&1 || echo $s-fail)
done
