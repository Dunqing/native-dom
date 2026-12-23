#!/usr/bin/env bash
# t977: one job of the element-web (or trilium-client) memory rerun: installs v0.0.14 (b90a068)
# twice (base, base2) and 57f33da twice (head, head2) from t946's packed release builds, puts
# the timeline sampler in place of the monitor's, then runs rotate.py.
# env: NAME, ROUNDS, JOB, WARMUP, DIAG, PACKED, OUT.
set -euo pipefail
nd=$(pwd); W=$HOME/t977; mkdir -p "$W" "$OUT"
{
  echo "name: $NAME rounds: $ROUNDS job: $JOB warmup: $WARMUP diag: ${DIAG:-0}"
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo)"; echo "nproc: $(nproc)"; uname -r; free -m | head -2; node -v
  cat "$PACKED"/binding-*.txt
  for p in base head; do for f in "$PACKED/packed-$p"/*.node; do echo "check $p $(md5sum < "$f" | cut -c1-32) $(basename "$f")"; done; done
} | tee "$OUT/machine.txt"
git clone -q https://github.com/Dunqing/monitor-native-dom "$W/monitor"
git -C "$W/monitor" checkout -q "$MONITOR_SHA"
cp "$nd/research/t977/ci/pss-sampler.mjs" "$W/monitor/src/realworld-pss-sampler.mjs"
cd "$W/monitor"
pnpm install --frozen-lockfile > "$OUT/monitor-install.log" 2>&1
checkout=$(pnpm -s compatibility:matrix "suite:$NAME" | jq -r '.[0].checkout')
echo "checkout: $checkout" | tee -a "$OUT/machine.txt"
pnpm -s bench:real:setup "$checkout" > "$OUT/setup.log" 2>&1
for v in base base2 head head2; do
  NATIVE_DOM_REALWORLD_INSTALL="$W/inst-$v" pnpm -s bench:real:install --tarballs="$PACKED/packed-${v%2}" > "$OUT/install-$v.log" 2>&1
done
python3 "$nd/research/t977/ci/rotate.py" "$NAME" "$ROUNDS" "$JOB" "$W" "$OUT" 2>&1 | tee "$OUT/rotate.log"
