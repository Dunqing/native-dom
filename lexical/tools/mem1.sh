#!/usr/bin/env bash
S=/tmp/claude-0/s/866242900010/scratchpad
cd /home/user/monitor-native-dom
export PATH=/opt/devtools/node-26.15.0/bin:$PATH
for v in on off; do
  rm -f $S/gc/mem-$v.txt
  mode=; [ $v = off ] && mode=quiet
  pnpm -s bench:real:raw -- --suite=lexical --dom=native-dom --known-failures-for=native-dom,happy-dom --runs=1 --warmup=0 --runner-arg=--maxWorkers=1 --runner-arg=--vmMemoryLimit=64GB --env=T728_REALM_GC_LOG=$S/gc/mem-$v.txt --env=T728_REALM_GC=$mode > $S/logs/mem-$v.log 2>&1
  echo "$v exit=$? $(grep -o 'wall=[0-9.]*s peakPss=[0-9]*MB' $S/logs/mem-$v.log | head -1)" >> $S/gc/mem-summary.txt
done
