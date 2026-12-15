# usage: run_rc.sh <suite> <side> <label>; patched installs /home/user/inst-<side>-rc
set -u
suite=$1 side=$2 label=$3
S=/tmp/claude-0/s/359555282992/scratchpad
out=$S/rc; mkdir -p $out
name=$suite-$side-$label
rc=$out/$name.recheck; rm -rf $rc; mkdir -p $rc
cd /home/user/monitor-native-dom
NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side-rc T639_OUTPUT=$out/$name \
  pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --env=ND_COMPARE_POOL=realm \
  --env=T639_RECHECK_DIR=$rc \
  --known-failures-for=native-dom,happy-dom,jsdom --runs=1 --warmup=0 --json=$out/$name.json > $out/$name.log 2>&1
echo "$name exit=$?"
