#!/bin/bash
# usage: run.sh <side> : runs every chunk in verify and fresh mode, 4 at a time
side=$1
B=$(ls /home/user/tgt-$side/debug/deps/native_dom_native_core-* | grep -v '\.d$' | head -1)
cd /home/user/probe
for f in chunks/*.txt; do for m in verify fresh; do echo "$f $m"; done; done | \
  xargs -P4 -L1 bash -c 'b=$(basename $0 .txt); [ -s out/$b.'$side'.$1 ] || T968_CASES=$PWD/$0 T968_OUT=$PWD/out/$b.'$side'.$1 T968_MODE=$1 '$B' --ignored --exact layout::tests::zz_t968 -q >/dev/null 2>&1'
