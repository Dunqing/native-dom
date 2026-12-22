#!/usr/bin/env bash
# own-rounds.sh <out> <suite dir> <cwd> <vitest version> <rounds> <sides...> -- <vitest args...>
# Runs a project's own `vitest run` (its own config, environment and pool), swapping
# only the Vitest build per side; one warmup run of the base build first, then
# rotating rounds. Records wall, tree CPU (times) and the Tests summary.
set -uo pipefail
out=$1; suite=$2; cwd=$3; ver=$4; rounds=$5; shift 5
sides=(); while [ "$1" != "--" ]; do sides+=("$1"); shift; done; shift; args=("$@")
mkdir -p "$out"; echo '{}' > /home/user/t835/switch.json
run() { # <build> <log>
  /home/user/t835/scripts/swap.sh "$suite" "$ver" "$1"
  local s=$(date +%s.%N)
  ( cd "$cwd" && pnpm exec vitest run "${args[@]}" > "$2" 2>&1; times > "$2.times" )
  local e=$(date +%s.%N)
  local tests=$(grep -E '^\s+Tests ' "$2" | tail -1 | sed 's/\x1b\[[0-9;]*m//g' | tr -s ' ')
  local cpu=$(tail -1 "$2.times" | awk '{split($1,a,"m");split($2,b,"m");print (a[1]*60+a[2])+(b[1]*60+b[2])}')
  echo "wall=$(echo "$e - $s" | bc)s treeCpu=${cpu}s tests=[$tests]"
}
echo "warmup $(run ${BASE_BUILD:-upbase} $out/warmup.log)" | tee -a $out/summary.txt
n=${#sides[@]}
for ((r = 1; r <= rounds; r++)); do
  for ((i = 0; i < n; i++)); do
    side=${sides[$(( (i + r - 1) % n ))]}; build=$side; [ "$side" = aa ] || [ "$side" = base ] && build=${BASE_BUILD:-upbase}
    echo "round=$r side=$side-own $(run $build $out/r$r-$side.log)" | tee -a $out/summary.txt
  done
done
/home/user/t835/scripts/swap.sh "$suite" "$ver" ${BASE_BUILD:-upbase}
