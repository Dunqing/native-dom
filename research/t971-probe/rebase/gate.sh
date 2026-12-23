#!/bin/bash
# full AGENTS.md gate + native-core commands + release:packages:pack, in wt-gate
cd /home/user/wt-gate
run() { echo "== $*" >> /home/user/p971/gate.full.log; if bash -c "$*" >> /home/user/p971/gate.full.log 2>&1; then echo "PASS $*"; else echo "FAIL $*"; fi; }
run cargo fmt --all -- --check
run pnpm -w check
run pnpm -w docs:links
run pnpm -w typecheck
run pnpm -w test
run pnpm -w build
run pnpm -w pack:js:check
run pnpm -w test:consumer
run cargo clippy -p native_dom_native_core -- -D warnings
run "cd packages/native-core && pnpm exec napi build --platform --release"
run "pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test"
run pnpm --filter @native-dom/native-core test
run pnpm --filter @native-dom/native-core build
run pnpm --filter @native-dom/native-core typecheck:dts
run pnpm --filter @native-dom/native-core pack --dry-run
run pnpm -w release:packages:pack
echo GATEDONE
