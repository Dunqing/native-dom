set -u
S=/tmp/claude-0/s/359555282992/scratchpad
until grep -q ALLDONE $S/logs/all.log; do sleep 30; done
# 1. flake loop on pristine base
cd /home/user/nd-base && git stash -q
cd packages/vitest; D=$S/flake-base; mkdir -p $D
F="src/node/realm.test.ts src/node/realm-gc.test.ts src/node/realm-leak-corpus.test.ts src/node/realm-leak-warning.test.ts src/node/realm-retention.test.ts"
for i in $(seq 1 20); do timeout 900 pnpm exec vp test run $F > $D/idle-$i.log 2>&1; echo "base idle $i exit=$?"; done
for i in $(seq 1 10); do for j in 1 2 3 4; do (timeout 1200 pnpm exec vp test run $F > $D/load-$i-$j.log 2>&1; echo "base load $i.$j exit=$?") & done; wait; done
cd /home/user/nd-base && git stash pop -q && git diff --stat
# 2. build patched vitest, pack, install
for s in base head; do
  (cd /home/user/nd-$s && pnpm exec vp run --filter @native-dom/vitest build > $S/logs/rc-build-$s.log 2>&1) || { echo "build $s failed"; exit 1; }
  grep -c t639 /home/user/nd-$s/packages/vitest/dist/*.js | grep -v ':0' | head -2
  rm -rf /home/user/pack-$s-rc
  (cd /home/user/monitor-native-dom && pnpm -s bench:real:install --native-dom=/home/user/nd-$s --pack=/home/user/pack-$s-rc && NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$s-rc pnpm -s bench:real:install --tarballs=/home/user/pack-$s-rc) 2>&1 | grep -i installed
done
# 3. recheck runs
R=$S/tools/run_rc.sh
for suite in element-web directus; do bash $R $suite base r1; bash $R $suite head r1; bash $R $suite head r2; bash $R $suite base r2; done
echo AFTERDONE
