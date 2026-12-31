#!/usr/bin/env bash
# t986, fixed in t987 (each side writes its own directory; t986 kept only the last side's results.json): cold-cache runs. Before each run, removes Vite's cache dir, Vitest's fs module caches and
# the harness's per-install cache for the suite, then runs one side once.
#   cold.sh <suite> <checkout> <rounds> <out> <sides...>
set -euo pipefail
suite=$1 cwd=$2 rounds=$3 out=$4; shift 4
here=$(dirname "$(realpath "$0")")
for r in $(seq 1 "$rounds"); do
  for side in "$@"; do
    rm -rf "$cwd"/node_modules/.vite "$cwd"/node_modules/.vitest* /tmp/native-dom-realworld/.native-dom-install/fs-cache/t986-*
    node "$here/time-sides.mjs" --suite="$suite" --sides="$side" --rounds=1 --warmup=0 --out="$out/r$r/$side" | head -1
  done
done
