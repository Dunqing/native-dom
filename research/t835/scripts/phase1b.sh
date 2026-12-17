#!/usr/bin/env bash
# Phase 1 follow-ups on the base build 5ffc317f (debounced trace): thread sides under
# --cpu-prof (worker threads write their profiles on terminate), Element Web counts.
cd /home/user/t835
S=scripts/swap.sh; R=scripts/run-side.sh; W=/tmp/native-dom-realworld
$S $W/element-web 5.1.2 base; $S $W/vueuse 5.1.0 base; $S $W/base-ui-solid 5.1.0 base; $S $W/preact 5.0.0 base
$R preact-nd-threads cpuprof browser preact --env=ND_COMPARE_POOL=threads
$R bus-nd-threads    cpuprof browser base-ui-solid --env=ND_COMPARE_POOL=threads
$R ew-nd-counts      counts  real element-web --dom=native-dom
$R vueuse-nd-counts  counts  real vueuse --dom=native-dom
$R vueuse-hd-counts  counts  real vueuse --dom=happy-dom
echo PHASE1B DONE
