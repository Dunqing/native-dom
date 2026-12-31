#!/usr/bin/env bash
# t987 prototype E, opt-in with T987_HOT_STUB=1: Vite's module runner returns a no-op hot context
# to a bundled module when HMR is off (Vitest's workers), instead of undefined, so the code Rolldown
# emits for a bundled CSS module (hot.accept(), hot.prune()) doesn't throw. Idempotent. sed -i
# writes a new file, so a pnpm store hard link is not modified.
#   patch-vite-e.sh <vite package dir>
set -euo pipefail
f=$1/dist/node/module-runner.js
grep -q T987_HOT_STUB "$f" && exit 0
sed -i 's|^\t\tif (!client) return;$|\t\t// t987 prototype E\n\t\tif (!client) return process.env.T987_HOT_STUB === "1" ? { data: {}, accept() {}, acceptExports() {}, prune() {}, dispose() {}, decline() {}, invalidate() {}, on() {}, off() {}, send() {} } : void 0;|' "$f"
grep -c T987_HOT_STUB "$f"
