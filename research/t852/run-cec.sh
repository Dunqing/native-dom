#!/bin/bash
# usage: run-cec.sh <tag> <nd-checkout> [spec]  — installs runtime/vitest/binding from the checkout (override) and runs the spec
S=/tmp/claude-0/s/697890594547/scratchpad; tag=$1; export ND=$2; spec=${3:-src/plugins/content_embed/content_embed_caret.spec.ts}
bash $S/install-nd.sh $tag >/dev/null 2>&1 || { echo install failed; exit 1; }
cd $S/tri && node $S/chunklen.mjs
cd packages/ckeditor5 && ND_JSON=$S/res-$tag.json timeout 3000 npx vitest run --config vitest.native.config.ts $spec > $S/run-$tag.log 2>&1
echo "$tag: $(grep -E 'Tests +' $S/run-$tag.log) | $(grep -E 'Test Files' $S/run-$tag.log)"
