#!/usr/bin/env bash
# rounds.sh <out> <suite> <suite vitest version> <rounds> <sides (build[:dom])...>
# Interleaved rounds, rotating the side order each round; one harness run per side
# and round. Records wall/pass/peak from the harness report and the process tree's
# CPU (user+sys of all reaped descendants: Vitest main process and workers).
set -uo pipefail
out=$(realpath -m $1); suite=$2; ver=$3; rounds=$4; shift 4; sides=("$@")
mkdir -p "$out"; echo '{}' > /home/user/t835/switch.json
dir=/tmp/native-dom-realworld/$suite
n=${#sides[@]}
for ((r = 1; r <= rounds; r++)); do
  for ((i = 0; i < n; i++)); do
    s=${sides[$(( (i + r - 1) % n ))]}; build=${s%%:*}; dom=${s#*:}; [ "$dom" = "$s" ] && dom=native-dom
    label=${build}-${dom}; [ "$build" = aa ] && build=base; [ "$build" = base ] && build=${BASE_BUILD:-base}
    /home/user/t835/scripts/swap.sh "$dir" "$ver" "$build"
    log=$out/r$r-$label.log
    start=$(date +%s.%N)
    if [ "${HARNESS:-real}" = browser ]; then
      ( cd /home/user/monitor-native-dom && pnpm bench:browser --project=$suite --mode=native-dom --runs=1 --memory --env=ND_COMPARE_POOL=${POOL:-threads} --json=$out/r$r-$label.json ${EXTRA:-} > $log 2>&1; times > $out/r$r-$label.times )
      line=$(grep -E 'run 1: exit=' $log | head -1 | grep -oE 'exit=[0-9]+ [0-9/]+ passed.*wall=[0-9.]+s' | sed 's/, [0-9]* skipped//')
      pss=$(python3 -c "import json,sys;d=json.load(open('$out/r$r-$label.json'));r=d['runs'][0];print(r.get('peakPssMB') or (r.get('memory') or {}).get('peakPssMB') or 'na')" 2>/dev/null)
      line="$line peakPss=${pss}MB"
    else
      ( cd /home/user/monitor-native-dom && pnpm bench:real:raw --suite=$suite --dom=$dom --warmup=0 --runs=1 --json=$out/r$r-$label.json ${EXTRA:-} > $log 2>&1; times > $out/r$r-$label.times )
      line=$(grep -E '\] run 1: exit=' $log | head -1 | grep -oE 'exit=[0-9]+ passed=[0-9/]+ wall=[0-9.]+s peakPss=[0-9]+MB')
    fi
    cpu=$(tail -1 $out/r$r-$label.times | awk '{split($1,a,"m");split($2,b,"m");print (a[1]*60+a[2])+(b[1]*60+b[2])}' | tr -d s)
    echo "round=$r side=$label $line treeCpu=${cpu}s" | tee -a $out/summary.txt
  done
done
/home/user/t835/scripts/swap.sh "$dir" "$ver" ${BASE_BUILD:-base}
