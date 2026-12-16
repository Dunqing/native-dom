#!/usr/bin/env bash
# Interleaved rounds: every side of one suite once per round, order rotated
# each round. Writes <out>/<suite>-<label>-<round>.json, .log and .cpu (bash
# `time` of the whole harness invocation: real, user, sys; includes the
# harness's own ~constant overhead).
#   rounds.sh <suite> <rounds> <out> <label:side[:extra,args]>...
set -uo pipefail
suite=$1 rounds=$2 out=$3; shift 3
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
specs=("$@"); n=${#specs[@]}
for ((r = 1; r <= rounds; r++)); do
  for ((i = 0; i < n; i++)); do
    spec=${specs[$(((i + r - 1) % n))]}
    IFS=: read -r label side extra <<<"$spec"
    IFS=, read -r -a args <<<"${extra:-}"
    base=$out/$suite-$label-$r
    TIMEFORMAT='%R %U %S'
    { time "$here/side.sh" "$suite" "$side" "$base.json" "${args[@]}" >"$base.log" 2>&1; } 2>"$base.cpu"
    echo "$suite r$r $label exit=$? $(grep -o 'passed=[0-9/]* wall=[0-9.]*s peakPss=[0-9]*MB' "$base.log" | head -1) cpu=$(cat "$base.cpu")"
  done
done
