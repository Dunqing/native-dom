#!/bin/bash
B=$(ls /home/user/tgt-nr/debug/deps/native_dom_native_core-* | grep -v '\.d$' | grep -v '\.o$' | head -1)
cd /home/user/probe
for f in chunks/*.txt; do for m in verify fresh; do echo "$f $m"; done; done | \
  xargs -P3 -L1 bash -c 'b=$(basename $0 .txt); [ -s outnr/$b.$1 ] || T968_NORESTORE=1 T968_CASES=$PWD/$0 T968_OUT=$PWD/outnr/$b.$1 T968_MODE=$1 '$B' --ignored --exact layout::tests::zz_t968 -q >/dev/null 2>&1'
echo done > /home/user/probe/nr.status
