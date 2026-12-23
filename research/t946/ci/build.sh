#!/usr/bin/env bash
# t946: builds and packs one native-dom commit as the monitor's workflows do (release binding),
# with its own Cargo target dir. usage: build.sh <side> <commit> <out dir>
set -euo pipefail
side=$1; commit=$2; out=$3
nd=$(pwd); W=$HOME/t946; mkdir -p "$W" "$out"
[ -d "$W/monitor" ] || {
  git clone -q https://github.com/Dunqing/monitor-native-dom "$W/monitor"
  git -C "$W/monitor" checkout -q "$MONITOR_SHA"
  (cd "$W/monitor" && pnpm install --frozen-lockfile > "$out/monitor-install.log" 2>&1)
}
git worktree add -q --detach "$W/nd-$side" "$commit"
CARGO_TARGET_DIR=$HOME/target-$side bash "$W/monitor/scripts/build-native-dom.sh" "$W/nd-$side" "$out/packed-$side" > "$out/build-$side.log" 2>&1
{
  echo "$side $(git -C "$W/nd-$side" rev-parse HEAD)"
  for f in "$out/packed-$side"/*.node; do echo "$(md5sum < "$f" | cut -c1-32) $(stat -c %s "$f") $(basename "$f")"; done
} | tee "$out/binding-$side.txt"
