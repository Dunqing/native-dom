#!/usr/bin/env bash
# Node-only probe on a runner: does the code-cache loader's WebAssembly setup slow later JS work?
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$HOME/t974-out}; mkdir -p "$OUT" "$HOME/rt"
{
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo)"; echo "nproc: $(nproc)"; uname -r
  echo "flags: $(grep -m1 -o -w -E 'pku|ospke|shstk|ibt|la57' /proc/cpuinfo | sort -u | tr '\n' ' ')"
  node -v
} | tee "$OUT/machine.txt"
(cd "$HOME/rt" && npm pack -s @native-dom/runtime@0.0.14 > /dev/null && tar -xzf native-dom-runtime-0.0.14.tgz)
script=$HOME/rt/package/dist/index.script.js
python3 "$here/micro.py" "${ROUNDS:-40}" "$script" ${MODES:-none memory digest memory64 zlib jsdigest} | tee "$OUT/micro.txt"
