#!/bin/bash
cd /home/user/nd-old
(cd packages/native-core && CARGO_TARGET_DIR=/home/user/nd-old/target pnpm exec napi build --platform) > /tmp/claude-0/s/406966001292/scratchpad/bis-b.log 2>&1 || exit 125
(pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/vitest build) > /tmp/claude-0/s/406966001292/scratchpad/bis-js.log 2>&1 || exit 125
tag=bis$(git rev-parse --short HEAD)
bash /tmp/claude-0/s/406966001292/scratchpad/install-old.sh $tag > /dev/null 2>&1 || exit 125
cd /tmp/claude-0/s/406966001292/scratchpad/tri/packages/ckeditor5
timeout 600 npx vitest run --config vitest.native.config.ts src/plugins/content_embed/content_embed_caret.spec.ts > /tmp/claude-0/s/406966001292/scratchpad/bis-run.log 2>&1
n=$(grep -oE "Tests +[0-9]+ failed" /tmp/claude-0/s/406966001292/scratchpad/bis-run.log | grep -oE "[0-9]+")
echo "$(git -C /home/user/nd-old rev-parse --short HEAD) failed=$n" >> /tmp/claude-0/s/406966001292/scratchpad/bisect-trace.txt
[ -z "$n" ] && exit 125
[ "$n" -gt 2 ] && exit 1 || exit 0
