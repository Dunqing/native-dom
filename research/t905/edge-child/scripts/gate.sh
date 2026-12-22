#!/usr/bin/env bash
# Full gate (AGENTS.md) plus the native-core commands, in the gate worktree.
cd /home/user/nd-gate
export CARGO_TARGET_DIR=/home/user/target-gate
L=/tmp/claude-0/s/821250508908/scratchpad/gate
mkdir -p $L
run() { local name=$1; shift; "$@" > $L/$name.log 2>&1; echo "$name: $?"; }
run fmt cargo fmt --all -- --check
run check pnpm -w check
run docs-links pnpm -w docs:links
run typecheck pnpm -w typecheck
run test pnpm -w test
run build pnpm -w build
run pack-js pnpm -w pack:js:check
run consumer pnpm -w test:consumer
run clippy cargo clippy -p native_dom_native_core -- -D warnings
run napi-release bash -c "cd packages/native-core && pnpm exec napi build --platform --release"
run runtime bash -c "pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test"
run nc-test pnpm --filter @native-dom/native-core test
run nc-build pnpm --filter @native-dom/native-core build
run nc-dts pnpm --filter @native-dom/native-core typecheck:dts
run nc-pack pnpm --filter @native-dom/native-core pack --dry-run
run release-pack pnpm -w release:packages:pack
(cd packages/native-core && pnpm build:native) > $L/final-release.log 2>&1; echo "final release: $? $(md5sum packages/native-core/*.node)"
echo gate-done
