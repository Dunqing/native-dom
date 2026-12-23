#!/bin/bash
# t967 harness (zz_probe) on t967's s11-s18 and r1, head only: verify and fresh, 4 at a time
cd /home/user/p971
P=/home/user/d967/research/t967-probe
for f in $P/s1?.txt $P/r1.txt; do for m in verify fresh; do echo "$f $m"; done; done | \
  xargs -P4 -L1 bash -c 'b=$(basename $0 .txt); o=$PWD/out967/$b.head.$1; [ -s $o ] && exit 0; cd /home/user/wt-ph/packages/native-core; if [ $1 = fresh ]; then PROBE_FRESH=1 PROBE=$0 PROBE_OUT=$o /home/user/p971/bin-head --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1; else PROBE=$0 PROBE_OUT=$o /home/user/p971/bin-head --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1; fi'
