#!/bin/bash
# perf.sh: builds release and dist bindings of main 1950207 (nd-main) and head, then two callgrind runs per side/kind
NAPI=/home/user/native-dom/packages/native-core/node_modules/.bin/napi
B=/home/user/data/bindings; mkdir -p $B; out=/home/user/data/perf.txt; : > $out
(cd /home/user/native-dom && git log --oneline -1 >> $out; git status --short | grep -v '^??' >> $out)
for prof in release dist; do
  for side in main:/home/user/nd-main head:/home/user/native-dom; do IFS=: read n d <<< "$side"
    (cd $d/packages/native-core && rm -f *.node && if [ $prof = release ]; then CARGO_TARGET_DIR=/home/user/tgt-$n-rel $NAPI build --platform --release; else CARGO_PROFILE_DIST_STRIP=none CARGO_TARGET_DIR=/home/user/tgt-$n-dist $NAPI build --platform --profile dist; fi > /home/user/data/bperf-$n-$prof.log 2>&1) || echo "build $prof $n fail" >> $out
    cp $d/packages/native-core/*.node $B/$n-$prof.node; echo "$prof $n $(md5sum < $B/$n-$prof.node | cut -c1-8)" >> $out
  done
  for rep in 1 2; do for k in plain floats; do for n in main head; do
    cp $B/$n-$prof.node /home/user/native-dom/packages/native-core/$(basename $(ls /home/user/native-dom/packages/native-core/*.node))
    /home/user/data/cg.sh $prof$rep-$n $k >> $out
  done; done; done
done
cp $B/head-release.node /home/user/native-dom/packages/native-core/$(basename $(ls /home/user/native-dom/packages/native-core/*.node))
echo done >> $out
