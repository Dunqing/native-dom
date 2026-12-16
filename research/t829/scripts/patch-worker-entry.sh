#!/bin/bash
# Usage: patch-worker-entry.sh <vitest package dir> [--revert]
# Prepends an import of fork-hook.cjs to dist/workers/{forks,vmForks}.js. Writes a new file and
# renames it over the original (pnpm hard-links installed files).
set -euo pipefail
for w in forks vmForks; do
  f="$1/dist/workers/$w.js"
  [ -f "$f" ] || continue
  if [ "${2:-}" = --revert ]; then [ -f "$f.t829-orig" ] && cp "$f.t829-orig" "$f.t829-tmp" && mv "$f.t829-tmp" "$f" && rm "$f.t829-orig"; continue; fi
  [ -f "$f.t829-orig" ] || cp "$f" "$f.t829-orig"
  { echo 'import "/home/user/t829/scripts/fork-hook.cjs";'; cat "$f.t829-orig"; } > "$f.t829-tmp" && mv "$f.t829-tmp" "$f"
done
