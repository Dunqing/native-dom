#!/usr/bin/env bash
# t986 probe 3, as in t986: Vite's BundledDev.listen() prints the initial bundle build time
# (`T986 initial bundle ...`, with T986_TRACE or T986_BUILD_TIME). Not a functional change.
# Idempotent; sed -i writes a new file, so a pnpm store hard link is not modified.
#   patch-vite-build-time.sh <vite package dir>
set -euo pipefail
f=$1/dist/node/chunks/node.js
grep -q t986Start "$f" && exit 0
python3 - "$f" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read()
a = '\tasync listen() {\n\t\tthis._closed = false;\n'
b = '\t\t\tdebug$1?.("INITIAL: build done");\n'
assert s.count(a) == 1 and s.count(b) == 1, (s.count(a), s.count(b))
s = s.replace(a, a + '\t\tconst t986Start = performance.now();\n')
s = s.replace(b, b + '\t\t\tif (process.env.T986_TRACE || process.env.T986_BUILD_TIME) process.stderr.write(`T986 initial bundle env=${this.environment.name} ms=${(performance.now() - t986Start).toFixed(0)} files=${this.memoryFiles?.size ?? "?"}\\n`);\n')
open(p + '.t987tmp', 'w').write(s)
PY
mv "$f.t987tmp" "$f"
echo patched "$f"
