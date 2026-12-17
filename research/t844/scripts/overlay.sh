#!/usr/bin/env bash
# overlay.sh <suite-dir> <vitest-checkout> <suite vitest version> | restore <suite-dir>
# Swaps each installed vitest/@vitest/* package's dist (and package.json) in a
# suite's pnpm store for the fork build. Originals move to *.t844-orig; files are
# copied (new inodes), so pnpm's hard-linked global store is not modified.
set -euo pipefail
mode=overlay; if [ "$1" = restore ]; then mode=restore; shift; fi
suite=$1; fork=${2:-}; only=${3:-}  # only: the suite's own Vitest version
for pj in $(find "$suite/node_modules/.pnpm" -maxdepth 5 -path '*/node_modules/*/package.json' \( -path '*/node_modules/vitest/package.json' -o -path '*/node_modules/@vitest/*/package.json' \) 2>/dev/null); do
  pkg=$(dirname "$pj"); name=$(node -p "require('$pj').name")
  case "$name" in vitest) src=$fork/packages/vitest;; @vitest/*) src=$fork/packages/${name#@vitest/};; *) continue;; esac
  if [ "$mode" = restore ]; then
    [ -e "$pkg/dist.t844-orig" ] || continue
    rm -rf "$pkg/dist"; mv "$pkg/dist.t844-orig" "$pkg/dist"; rm -f "$pkg/package.json"; mv "$pkg/package.json.t844-orig" "$pkg/package.json"; echo "restored $name"; continue
  fi
  [ -d "$src/dist" ] || { echo "skip $name (no fork build)"; continue; }
  case "$name" in @vitest/browser*|@vitest/ui|@vitest/coverage*) echo "skip $name"; continue;; esac
  ver=$(node -p "JSON.parse(require('fs').readFileSync('$pj')).version")
  [ -e "$pkg/dist.t844-orig" ] && ver=$(node -p "JSON.parse(require('fs').readFileSync('$pkg/package.json.t844-orig')).version")
  [ -n "$only" ] && [ "$ver" != "$only" ] && continue
  [ -e "$pkg/dist.t844-orig" ] || { mv "$pkg/dist" "$pkg/dist.t844-orig"; mv "$pkg/package.json" "$pkg/package.json.t844-orig"; }
  rm -rf "$pkg/dist"; cp -r "$src/dist" "$pkg/dist"; rm -f "$pkg/package.json"; cp "$src/package.json" "$pkg/package.json"
  echo "overlaid $name ($(node -p "JSON.parse(require('fs').readFileSync('$pkg/package.json.t844-orig')).version") -> $(node -p "require('$src/package.json').version"))"
done
