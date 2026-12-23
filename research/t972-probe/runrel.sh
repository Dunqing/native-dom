#!/bin/bash
# usage: run.sh <side> <pattern> [modes] : probe harness per 50-case chunk, 4 at a time
side=$1; pat=$2; modes=${3:-"fresh verify"}
B=$(cat /home/user/p972/binrel.$side)
cd /home/user/p972
for f in chunks/$pat*.txt; do for m in $modes; do echo "$f $m"; done; done | \
  xargs -P4 -L1 bash -c 'b=$(basename $0 .txt); [ -s outrel/$b.'$side'.$1 ] || T968_CASES=$PWD/$0 T968_OUT=$PWD/outrel/$b.'$side'.$1 NATIVE_DOM_LAYOUT_VERIFY=1 T968_MODE=$1 timeout 1200 '$B' --ignored --exact layout::tests::zz_t968 -q >/dev/null 2>&1'
echo done $side $pat
