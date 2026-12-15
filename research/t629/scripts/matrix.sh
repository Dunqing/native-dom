#!/usr/bin/env bash
# usage: matrix.sh <tag> <rounds> <spec>...   spec = suite:kind:pool:cfglist (cfglist comma-separated of D,L,M,A)
SP=/tmp/claude-0/s/407142670295/scratchpad
tag=$1; rounds=$2; shift 2
cd /home/user/monitor-native-dom
envfor() { case $1 in L) echo "--env=RAYON_NUM_THREADS=1 --env=TOKIO_WORKER_THREADS=1";; M) echo "--env=RAYON_NUM_THREADS=2 --env=TOKIO_WORKER_THREADS=2";; R1) echo "--env=RAYON_NUM_THREADS=1";; T1) echo "--env=TOKIO_WORKER_THREADS=1";; MA) echo "--env=MALLOC_ARENA_MAX=2";; H) echo "--env=RAYON_NUM_THREADS=16 --env=TOKIO_WORKER_THREADS=16";; HL) echo "--env=RAYON_NUM_THREADS=16 --env=TOKIO_WORKER_THREADS=1";; *) echo "";; esac; }
mkdir -p $SP/runs/$tag
for r in $(seq 1 $rounds); do
  for spec in "$@"; do
    IFS=: read suite kind pool cfgs <<< "$spec"
    IFS=, read -a list <<< "$cfgs"
    n=${#list[@]}
    for i in $(seq 0 $((n-1))); do
      cfg=${list[$(( (i + r - 1) % n ))]}
      out=$SP/runs/$tag/r$r-$suite-$kind-$pool-$cfg
      [ -e $out.meta.json ] && continue
      case $kind in
        browser) cmd="pnpm -s bench:browser --project=$suite --mode=native-dom --memory";;
        nd) cmd="pnpm -s bench:real:raw --suite=$suite --dom=native-dom --runs=1 --warmup=0 --known-failures-for=native-dom,happy-dom";;
        hd) cmd="pnpm -s bench:real:raw --suite=$suite --dom=happy-dom --runs=1 --warmup=0 --known-failures-for=native-dom,happy-dom";;
      esac
      [ "$pool" != default ] && cmd="$cmd --pool=$pool"
      $SP/run1.sh $out $cmd $(envfor $cfg) --json=$out.json
      echo "$(date +%T) done $(basename $out) rc=$(cat $out.meta.json)"
    done
  done
done
