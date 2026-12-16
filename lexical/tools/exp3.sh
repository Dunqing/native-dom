#!/usr/bin/env bash
# Interleaved Lexical variants; one harness invocation per run, order rotated each round.
set -u
S=/tmp/claude-0/s/866242900010/scratchpad; OUT=$S/exp3
cd /home/user/monitor-native-dom
run() { # name node dom extra...
  local name=$1 nodev=$2 dom=$3; shift 3
  local bin=/opt/devtools/node-$nodev/bin; [ "$nodev" = 22 ] && bin=/opt/node22/bin
  PATH=$bin:$PATH pnpm -s bench:real:raw -- --suite=lexical --dom=$dom --known-failures-for=native-dom,happy-dom --runs=1 --warmup=0 "$@" --json=$OUT/$name-r$r.json > $OUT/$name-r$r.log 2>&1
  echo "$name r$r exit=$? $(grep -o 'wall=[0-9.]*s' $OUT/$name-r$r.log | head -1)" >> $OUT/summary.txt
}
variants=(hd26 nd26 nd26off nd26noearly nd26noteardown)
for r in 1 2 3; do
  for i in 0 1 2 3 4; do
    v=${variants[$(( (i + r) % 5 ))]}
    case $v in
      hd26) run hd26 26.15.0 happy-dom ;;
      nd26) run nd26 26.15.0 native-dom ;;
      nd26off) run nd26off 26.15.0 native-dom --env=T728_REALM_GC=off ;;
      nd26noearly) run nd26noearly 26.15.0 native-dom --env=T728_REALM_GC=noearly ;;
      nd26noteardown) run nd26noteardown 26.15.0 native-dom --env=T728_REALM_GC=noteardown ;;
    esac
  done
done
