#!/bin/bash
# One measured run. usage: case.sh <suite> <outdir> <label> <maxWorkers|default> [time|probe|prof] [install-root]
set -u
here=$(cd "$(dirname "$0")" && pwd)
suite=$1 out=$2 label=$3 workers=${4:-default} mode=${5:-time} install=${6:-} shard=${7:-}
mkdir -p "$out"
prefix="$out/$suite.$label"
if [ -s "$prefix.time" ] && [ -s "$prefix.json" ]; then echo "skip $suite.$label"; exit 0; fi
pmset -g batt | grep -q 'AC Power' || { echo "not on AC"; exit 3; }
bash "$here/idle.sh" > "$prefix.waited"
date -u +%FT%TZ > "$prefix.started"
( while :; do echo "$(date +%s) $(bash "$here/foreign.sh")"; sleep 2; done ) > "$prefix.foreign" 2>/dev/null &
mon=$!
ps -Ao %cpu,comm -r | head -8 | sed 's#^ *##; s# /.*/# #' > "$prefix.before"
uptime > "$prefix.uptime"
code=0
RW_INSTALL="$install" bash "$here/one.sh" "$suite" "$prefix" "$workers" "$mode" "$shard" > "$prefix.log" 2>&1 || code=$?
echo "$code" > "$prefix.rc"
kill $mon 2>/dev/null
ps -Ao %cpu,comm -r | head -8 | sed 's#^ *##; s# /.*/# #' > "$prefix.after"
echo "$suite $label rc=$code foreign_max=$(awk '$2>m{m=$2}END{print m+0}' "$prefix.foreign") wall=$(head -1 "$prefix.time" 2>/dev/null | awk '{print $1, $2, $3, $4, $5, $6}')"
