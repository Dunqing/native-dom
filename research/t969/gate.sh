#!/bin/bash
cd /home/user/native-dom; L=/home/user/data/gate.log; : > $L
run() { echo "== $*" >> $L; if eval "$@" >> /home/user/data/gate-full.log 2>&1; then echo "ok" >> $L; else echo "FAIL" >> $L; fi; }
: > /home/user/data/gate-full.log
git log --oneline -1 >> $L
run cargo fmt --all -- --check
run pnpm -w check
run pnpm -w docs:links
run pnpm -w typecheck
run pnpm -w test
run pnpm -w build
run pnpm -w pack:js:check
run pnpm -w test:consumer
run cargo clippy -p native_dom_native_core -- -D warnings
run "(cd packages/native-core && pnpm exec napi build --platform --release)"
run "pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test"
run pnpm --filter @native-dom/native-core test
run pnpm --filter @native-dom/native-core build
run pnpm --filter @native-dom/native-core typecheck:dts
run pnpm --filter @native-dom/native-core pack --dry-run
run pnpm -w release:packages:pack
echo done >> $L
