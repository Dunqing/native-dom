#!/usr/bin/env bash
# run-suite.sh <suite> <checkout> <rounds> <outdir>
set -u
suite=$1; checkout=$2; rounds=$3; out=$4
mkdir -p "$out"
cd /home/user/monitor-native-dom
if [ ! -f "$out/$suite.setup.ok" ]; then
  pnpm -s bench:real:setup "$checkout" > "$out/$suite.setup.log" 2>&1 && touch "$out/$suite.setup.ok" || { echo "$suite setup failed"; exit 1; }
fi
if [ ! -f "$out/$suite.W.time.json" ]; then
  python3 /tmp/claude-0/s/543095576283/scratchpad/bin/timed.py "$out/$suite.W.time.json" pnpm -s bench:real:raw --suite="$suite" --dom=native-dom --runs=1 --warmup=0 --json="$out/$suite.W.json" > "$out/$suite.W.log" 2>&1; echo "$suite warm exit=$?"
fi
for r in $(seq 1 "$rounds"); do
  if [ $((r % 2)) = 1 ]; then order="0 1"; else order="1 0"; fi
  for l in $order; do
    f="$out/$suite.L$l.r$r"
    [ -f "$f.time.json" ] && continue
    flag=""; [ "$l" = 1 ] && flag="--layout"
    python3 /tmp/claude-0/s/543095576283/scratchpad/bin/timed.py "$f.time.json" \
      pnpm -s bench:real:raw --suite="$suite" --dom=native-dom --runs=1 --warmup=0 $flag --json="$f.json" > "$f.log" 2>&1
    echo "$suite L$l r$r exit=$?"
    cp tmp/realworld/"$suite"-native-dom-*.log "$out/" 2>/dev/null || true
  done
done
