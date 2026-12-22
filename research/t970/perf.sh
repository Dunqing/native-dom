#!/bin/bash
# perf.sh: JS packages in native-dom (head), release+dist bindings of main (fz-main) and head (fz-head),
# then two callgrind runs per profile/kind/side of LayoutEngine::update on t953's blocks.mjs.
NAPI=/home/user/native-dom/packages/native-core/node_modules/.bin/napi
B=/home/user/t970/bind; out=/home/user/t970/perf.txt; : > $out
(cd /home/user/native-dom && pnpm exec vp run --filter './packages/*' --filter '!@native-dom/native-core' build > /home/user/t970/jsbuild.log 2>&1) || echo "js build fail" >> $out
for prof in release dist; do for n in main head; do
  (cd /home/user/fz-$n/packages/native-core && rm -f *.node && if [ $prof = release ]; then CARGO_TARGET_DIR=/home/user/tgt-$n-rel $NAPI build --platform --release; else CARGO_PROFILE_DIST_STRIP=none CARGO_TARGET_DIR=/home/user/tgt-$n-dist $NAPI build --platform --profile dist; fi > /home/user/t970/bperf-$n-$prof.log 2>&1) || echo "build $prof $n fail" >> $out
  cp /home/user/fz-$n/packages/native-core/*.node $B/$n-$prof.node; echo "$prof $n $(md5sum < $B/$n-$prof.node | cut -c1-8)" >> $out
done; done
NODE=$(cd /home/user/fz-head/packages/native-core && ls *.node); echo "node file $NODE" >> $out
for prof in release dist; do for rep in 1 2; do for k in plain floats; do for n in main head; do
  cp $B/$n-$prof.node /home/user/native-dom/packages/native-core/$NODE
  o=/home/user/t970/cg/$prof$rep-$n.$k.out
  (cd /home/user/t970/cg && valgrind --tool=callgrind --callgrind-out-file=$o /opt/node22/bin/node /home/user/t953-data/research/t953-probe/blocks.mjs /home/user/native-dom $k 5 > $o.log 2>&1)
  echo "$prof$rep $n $k $(callgrind_annotate --inclusive=yes $o 2>/dev/null | grep -m1 'LayoutEngine>::update' | awk '{print $1}') $(tail -1 $o.log)" >> $out
done; done; done; done
cp $B/head-release.node /home/user/native-dom/packages/native-core/$NODE
echo done >> $out
