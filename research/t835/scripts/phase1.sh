#!/usr/bin/env bash
# Phase 1 batch: one profiled+traced run per side, plus Node-loader counting runs.
cd /home/user/t835
R=scripts/run-side.sh
$R vueuse-nd-forks   cpuprof   real vueuse --dom=native-dom
$R vueuse-nd-realm   prof      real vueuse --dom=native-dom --env=ND_COMPARE_POOL=realm
$R vueuse-hd-forks   cpuprof   real vueuse --dom=happy-dom
$R vueuse-nd-forks-loads nodeloads real vueuse --dom=native-dom
$R vueuse-hd-forks-loads nodeloads real vueuse --dom=happy-dom
$R preact-nd-threads prof      browser preact --env=ND_COMPARE_POOL=threads
$R preact-nd-realm   prof      browser preact --env=ND_COMPARE_POOL=realm
$R bus-nd-threads    prof      browser base-ui-solid --env=ND_COMPARE_POOL=threads
$R bus-nd-realm      prof      browser base-ui-solid --env=ND_COMPARE_POOL=realm
$R ew-nd-forks       cpuprof   real element-web --dom=native-dom
$R ew-nd-realm       prof      real element-web --dom=native-dom --env=ND_COMPARE_POOL=realm
$R ew-hd-forks       cpuprof   real element-web --dom=happy-dom
$R ew-nd-forks-loads nodeloads real element-web --dom=native-dom
echo PHASE1 DONE
