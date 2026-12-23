#!/bin/bash
# t971 after rebase on 18024db: rh = rebased head 1e1a302, m2 = main 18024db
cd /home/user/p971
./run.sh rh ./bin-rh ""   ; echo "RH968 $(date +%H:%M)"
./run.sh m2 ./bin-m2 ""   ; echo "M2968 $(date +%H:%M)"
P=/home/user/d967/research/t967-probe
for side in rh m2; do
  case $side in rh) wt=wt-ph;; m2) wt=wt-main;; esac
  for f in $P/s1?.txt $P/r1.txt; do for m in verify fresh; do echo "$f $m $side $wt"; done; done | \
  xargs -P4 -L1 bash -c 'b=$(basename $0 .txt); o=$PWD/out967/$b.$2.$1; [ -s $o ] && exit 0; cd /home/user/$3/packages/native-core; if [ $1 = fresh ]; then PROBE_FRESH=1 PROBE=$0 PROBE_OUT=$o /home/user/p971/bin-$2 --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1; else PROBE=$0 PROBE_OUT=$o /home/user/p971/bin-$2 --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1; fi'
  echo "${side}967 $(date +%H:%M)"
done
echo SWEEPDONE
