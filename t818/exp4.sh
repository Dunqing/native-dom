#!/usr/bin/env bash
# Interleaved Lexical: happy-dom, native-dom main (883f50b) and t818, both with nativeDom().
set -u
S=/tmp/claude-0/s/866242900010/scratchpad; OUT=$S/exp4
cd /home/user/monitor-native-dom
export PATH=/opt/devtools/node-26.15.0/bin:$PATH
run() { # name root dom
  local name=$1 root=$2 dom=$3
  NATIVE_DOM_REALWORLD_ROOT=$root pnpm -s bench:real:raw -- --suite=lexical --dom=$dom --known-failures-for=native-dom,happy-dom --runs=1 --warmup=0 --json=$OUT/$name-r$r.json > $OUT/$name-r$r.log 2>&1
  echo "$name r$r exit=$? $(grep -o 'wall=[0-9.]*s peakPss=[0-9]*MB' $OUT/$name-r$r.log | head -1)" >> $OUT/summary.txt
}
variants=(hd nd-base nd-t818)
for r in 1 2 3 4 5; do
  for i in 0 1 2; do
    v=${variants[$(( (i + r) % 3 ))]}
    case $v in
      hd) run hd /tmp/native-dom-realworld happy-dom ;;
      nd-base) run nd-base /tmp/ndr-base native-dom ;;
      nd-t818) run nd-t818 /tmp/native-dom-realworld native-dom ;;
    esac
  done
done
