#!/usr/bin/env bash
# t976: the landed code-cache fix (f: this branch's base, the commit on main) against 18024db (b,
# before the fix) and be9a13d (a, before the WebAssembly digest), with a second install of f (f2)
# as the A/A control, on one real-world suite ($SUITE) run as the monitor builds and runs it.
# Adapted from t974's probe (wip/perf-2-t974, research/t974/ci/run.sh). Writes $OUT.
set -euo pipefail
nd=$(pwd)
OUT=${OUT:-$HOME/t976-out}; W=$HOME/t976; mkdir -p "$OUT" "$W"
export NATIVE_DOM_REALWORLD_ROOT=$HOME/realworld CARGO_TARGET_DIR=$HOME/target
{
  echo "suite: $SUITE fix: $FIX"
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo)"; echo "nproc: $(nproc)"; uname -r; free -m | head -2; node -v
} | tee "$OUT/machine.txt"

git clone -q https://github.com/Dunqing/monitor-native-dom "$W/monitor"
git -C "$W/monitor" checkout -q 76cb65056f90f130e8a711ade58046f9dabe9b29
(cd "$W/monitor" && pnpm install --frozen-lockfile > "$OUT/monitor-install.log" 2>&1)
(cd "$W/monitor" && pnpm -s bench:real:setup "$SUITE" > "$OUT/setup-$SUITE.log" 2>&1)

git worktree add -q --detach "$W/nd-a" be9a13d
git worktree add -q --detach "$W/nd-b" 18024db
git worktree add -q --detach "$W/nd-f" "$FIX"
for s in a b f; do
  echo "$s $(git -C "$W/nd-$s" rev-parse --short HEAD)" | tee -a "$OUT/commits.txt"
  bash "$W/monitor/scripts/build-native-dom.sh" "$W/nd-$s" "$W/pack-$s" > "$OUT/build-$s.log" 2>&1
  md5sum "$W/pack-$s"/*.node | tee -a "$OUT/bindings.txt"
done
sides="a b f f2"
for s in $sides; do
  p=$s; [ "$s" = f2 ] && p=f
  (cd "$W/monitor" && NATIVE_DOM_REALWORLD_INSTALL="$W/inst-$s" pnpm -s bench:real:install --tarballs="$W/pack-$p" > "$OUT/install-$s.log" 2>&1)
done
export MONITOR=$W/monitor INSTALLS=$W
python3 "$nd/research/t976/ci/rotate.py" "$SUITE" "${ROUNDS:-4}" $sides | tee "$OUT/rotate-$SUITE.log"
python3 "$nd/research/t976/ci/summarize.py" "$OUT/rotate-$SUITE.log" | tee "$OUT/summary-$SUITE.txt"
