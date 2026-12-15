# usage: run.sh <suite> <side> <label>   side in base|head|aa
set -u
suite=$1 side=$2 label=$3
S=/tmp/claude-0/s/359555282992/scratchpad
out=$S/runs; mkdir -p $out
name=$suite-$side-$label
pid=$out/$name.pids; rm -rf $pid; mkdir -p $pid
cd /home/user/monitor-native-dom
NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side T639_OUTPUT=$out/$name \
  python3 $S/tools/cpu.py $out/$name.cpu.json \
  pnpm -s bench:real:raw -- --suite=$suite --dom=native-dom --env=ND_COMPARE_POOL=realm \
  --env=NODE_OPTIONS=--require=$S/tools/pidlog.cjs --env=T639_PIDLOG=$pid \
  --known-failures-for=native-dom,happy-dom,jsdom --runs=1 --warmup=0 --json=$out/$name.json > $out/$name.log 2>&1
echo "$name exit=$?"
