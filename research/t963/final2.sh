#!/bin/bash
S=/tmp/claude-0/s/770901805009/scratchpad; out=$S/final2.txt; : > $out
cd /home/user/native-dom && git rev-parse --short HEAD >> $out; git status --short | grep -v '^??' >> $out
sides="main:/home/user/nd-main:/home/user/tgt-main t953:/home/user/nd-t953:/home/user/tgt-t953 head:/home/user/native-dom:/home/user/native-dom/target"
for prof in release dist; do
  for side in $sides; do IFS=: read n d t <<< "$side"; [ $prof = dist ] && t=${t%/target}; [ $prof = dist ] && { [ $n = head ] && t=/home/user/tgt-head-dist || t=$t-dist; }
    (cd $d/packages/native-core && if [ $prof = release ]; then CARGO_TARGET_DIR=$t pnpm exec napi build --platform --release; else CARGO_PROFILE_DIST_STRIP=none CARGO_TARGET_DIR=$t pnpm exec napi build --platform --profile dist; fi > $S/bf-$n.log 2>&1) || echo "build $prof $n fail" >> $out
    echo "$prof $n $(md5sum < $d/packages/native-core/*.node | cut -c1-8)" >> $out
  done
  for rep in 1 2; do for k in plain floats; do for side in $sides; do IFS=: read n d t <<< "$side"; $S/cg.sh $prof$rep-$n $d $k | grep -v '^{\|==' >> $out; done; done; done
done
echo done >> $out
