#!/usr/bin/env bash
# t974: be9a13d (a) vs 18024db (b) on a GitHub runner, as the monitor builds and runs them, plus
# b with the mimalloc huge-page change reverted (c), b with be9a13d's code-cache loader (d), b
# with MIMALLOC_ALLOW_THP=1, the proposed fix (f: the wip branch's loader, CRC-32 without
# WebAssembly), and a second b install (b2) as the A/A control.
# Run from the native-dom checkout (the wip branch, which sits on 18024db). Writes $OUT.
set -euo pipefail
nd=$(pwd)
OUT=${OUT:-$HOME/t974-out}; W=$HOME/t974; mkdir -p "$OUT" "$W"
export NATIVE_DOM_REALWORLD_ROOT=$HOME/realworld CARGO_TARGET_DIR=$HOME/target
export GIT_AUTHOR_NAME=t974 GIT_AUTHOR_EMAIL=t974@localhost GIT_COMMITTER_NAME=t974 GIT_COMMITTER_EMAIL=t974@localhost
{
  echo "cpu: $(grep -m1 'model name' /proc/cpuinfo)"; echo "nproc: $(nproc)"; uname -r
  echo "thp: $(cat /sys/kernel/mm/transparent_hugepage/enabled) defrag: $(cat /sys/kernel/mm/transparent_hugepage/defrag)"
  echo "overcommit: $(cat /proc/sys/vm/overcommit_memory) ulimit -v: $(ulimit -v)"; free -m | head -2; node -v
} | tee "$OUT/machine.txt"

git clone -q https://github.com/Dunqing/monitor-native-dom "$W/monitor"
git -C "$W/monitor" checkout -q 76cb65056f90f130e8a711ade58046f9dabe9b29
(cd "$W/monitor" && pnpm install --frozen-lockfile > "$OUT/monitor-install.log" 2>&1)
(cd "$W/monitor" && pnpm -s bench:real:setup tiptap > "$OUT/setup-tiptap.log" 2>&1)

git worktree add -q --detach "$W/nd-a" be9a13d
git worktree add -q --detach "$W/nd-b" 18024db
git worktree add -q --detach "$W/nd-c" 18024db
git worktree add -q --detach "$W/nd-f" HEAD
git -C "$W/nd-c" revert --no-commit 2f40a78 42e2450
for s in ${BUILDS:-a b c f}; do
  bash "$W/monitor/scripts/build-native-dom.sh" "$W/nd-$s" "$W/pack-$s" > "$OUT/build-$s.log" 2>&1
  md5sum "$W/pack-$s"/*.node | tee -a "$OUT/bindings.txt"
done
# d: b's packages with be9a13d's built code-cache loader (zlib CRC-32, cache format 2).
cp -a "$W/pack-b" "$W/pack-d"
mkdir "$W/xa" "$W/xd"
tar -xzf "$W"/pack-a/native-dom-runtime-*.tgz -C "$W/xa"
tar -xzf "$W"/pack-d/native-dom-runtime-*.tgz -C "$W/xd"
cp "$W/xa/package/dist/code-cache-loader.js" "$W/xd/package/dist/code-cache-loader.js"
(cd "$W/xd" && tar -czf "$(ls "$W"/pack-d/native-dom-runtime-*.tgz)" package)
sides=${SIDES:-a b c d b:MIMALLOC_ALLOW_THP=1 b2 f}
for s in $(for x in $sides; do echo "${x%%:*}"; done | sort -u); do
  p=$s; [ "$s" = b2 ] && p=b
  (cd "$W/monitor" && NATIVE_DOM_REALWORLD_INSTALL="$W/inst-$s" pnpm -s bench:real:install --tarballs="$W/pack-$p" > "$OUT/install-$s.log" 2>&1)
done
export MONITOR=$W/monitor INSTALLS=$W
python3 "$nd/research/t974/ci/rotate.py" tiptap "${ROUNDS:-4}" $sides | tee "$OUT/rotate-tiptap.log"
python3 "$nd/research/t974/ci/summarize.py" "$OUT/rotate-tiptap.log" | tee "$OUT/summary-tiptap.txt"
