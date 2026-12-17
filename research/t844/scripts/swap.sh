#!/usr/bin/env bash
# swap.sh <suite-dir> <suite vitest version> <build name>: puts builds/<name>'s vitest dist in place
set -euo pipefail
suite=$1; ver=$2; b=/home/user/t844/builds/$3/packages/vitest
for o in $(find "$suite/node_modules/.pnpm" -maxdepth 5 -path '*/node_modules/vitest/package.json.t844-orig'); do
  pkg=$(dirname "$o")
  [ "$(node -p "JSON.parse(require('fs').readFileSync('$o')).version")" = "$ver" ] || continue
  rm -rf "$pkg/dist"; cp -r "$b/dist" "$pkg/dist"; rm -f "$pkg/package.json"; cp "$b/package.json" "$pkg/package.json"
done
