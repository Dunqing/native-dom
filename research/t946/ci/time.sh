#!/usr/bin/env bash
# t946: interleaved timing of v0.0.14 (base) against the candidate (head) and a second install
# of the candidate (aa, the A/A control) on one suite or browser-mode project, with the
# monitor's harness. env: KIND (suite|browser), NAME, ROUNDS, POOLS (suites), PACKED, OUT.
set -euo pipefail
nd=$(pwd); W=$HOME/t946; mkdir -p "$W" "$OUT"
{
  echo "kind: $KIND name: $NAME rounds: $ROUNDS pools: ${POOLS:-}"
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo)"; echo "nproc: $(nproc)"; uname -r; free -m | head -2; node -v
  cat "$PACKED"/binding-*.txt
} | tee "$OUT/machine.txt"
git clone -q https://github.com/Dunqing/monitor-native-dom "$W/monitor"
git -C "$W/monitor" checkout -q "$MONITOR_SHA"
cd "$W/monitor"
pnpm install --frozen-lockfile > "$OUT/monitor-install.log" 2>&1
checkout=$(pnpm -s compatibility:matrix "$KIND:$NAME" | jq -r '.[0].checkout')
echo "checkout: $checkout" | tee -a "$OUT/machine.txt"
pnpm -s bench:real:setup "$checkout" > "$OUT/setup.log" 2>&1
for v in base head aa; do
  p=head; [ "$v" = base ] && p=base
  NATIVE_DOM_REALWORLD_INSTALL="$W/inst-$v" pnpm -s bench:real:install --tarballs="$PACKED/packed-$p" > "$OUT/install-$v.log" 2>&1
done
if [ "$KIND" = suite ]; then
  for pool in ${POOLS//,/ }; do
    pnpm -s bench:real:paired "--suite=$NAME" "--pools=$pool" --base="$W/inst-base" --head="$W/inst-head" \
      --aa="$W/inst-aa" --rounds="$ROUNDS" --warmup=1 --report-only "--json=$OUT/paired-$pool.json" 2>&1 \
      | tee "$OUT/paired-$pool.log" || true
  done
else
  python3 "$nd/research/t946/ci/browser-rotate.py" "$NAME" "$ROUNDS" "$W" "$OUT" 2>&1 | tee "$OUT/browser.log"
fi
