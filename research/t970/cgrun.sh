#!/bin/bash
B=/home/user/t970/bind; out=/home/user/t970/perf.txt; NODE=native_dom_native_core.linux-x64-gnu.node
for prof in release dist; do for rep in 1 2; do for k in plain floats; do for n in main head; do
  cp $B/$n-$prof.node /home/user/native-dom/packages/native-core/$NODE
  o=/home/user/t970/cg/$prof$rep-$n.$k.out
  (cd /home/user/t970/cg && valgrind --tool=callgrind --callgrind-out-file=$o /opt/node22/bin/node /home/user/t953-data/research/t953-probe/blocks.mjs /home/user/native-dom $k 5 > $o.log 2>&1)
  echo "$prof$rep $n $k $(callgrind_annotate --inclusive=yes $o 2>/dev/null | grep -m1 'LayoutEngine>::update' | awk '{print $1}') $(tail -1 $o.log)" >> $out
done; done; done; done
cp $B/head-release.node /home/user/native-dom/packages/native-core/$NODE
echo done >> $out
