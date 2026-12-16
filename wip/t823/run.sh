#!/bin/bash
# run.sh <label> [env assignments...]: runs the fixture and prints the warning codes seen.
cd /home/user/native-dom/packages/vitest
label=$1; shift; rm -f /tmp/claude-0/s/696279847316/scratchpad/h/envlog
out=$(env "$@" timeout 180 pnpm exec vitest run --root test/t823-repro --config vitest.config.mjs 2>&1)
codes=$(grep -oE '\[NATIVE_DOM_REALM_[A-Z]+\]' <<<"$out" | sort -u | tr -d '[]' | tr '\n' ' ')
env=$(cat /tmp/claude-0/s/696279847316/scratchpad/h/envlog 2>/dev/null | tr '\n' ' '); rm -f /tmp/claude-0/s/696279847316/scratchpad/h/envlog
res=$(grep -E 'Test Files' <<<"$out" | tr -s ' ')
echo "$label | codes: ${codes:-none} | $env | $res"
[ -n "$DEBUG" ] && echo "$out" | tail -30
[ -z "$DEBUG" ] || true
