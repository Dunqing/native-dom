#!/bin/bash
# usage: run.sh <side> <bin> <pattern> : t968 harness, verify and fresh, 4 at a time
side=$1; B=$2; pat=$3
cd /home/user/p971
for f in chunks/$pat*.txt; do for m in verify fresh; do echo "$f $m"; done; done | \
  xargs -P4 -L1 bash -c 'b=$(basename $0 .txt); [ -s out/$b.'$side'.$1 ] || T968_CASES=$PWD/$0 T968_OUT=$PWD/out/$b.'$side'.$1 T968_MODE=$1 '$B' --ignored --exact layout::tests::zz_t968 -q >/dev/null 2>&1'
