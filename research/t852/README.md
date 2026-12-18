# t852: review of t851's diagnosis (266deb57 and content_embed_caret)

Trilium 30d9a544, packages/ckeditor5 in a standalone pnpm workspace (nodeLinker: hoisted),
native-dom browser mode, debug bindings built from the same commit as the runtime.
`run-cec.sh <tag> <checkout> [spec]` installs the checkout's runtime, vitest and binding (with
the pnpm override from t851) and prints the binding's linkChunk(0).length before running.

| Setup | binding loaded | content_embed_caret |
| --- | --- | --- |
| b8c046e, t850's install (no override) | npm 0.0.13, 8192 | 1 passed, 28 failed (insertBefore NotFoundError) |
| b9b0ec64 (parent of 266deb57) | same commit, 8192 | 28 passed, 1 failed (image of no size, t849) |
| 266deb57 | same commit, 2048 | 28 passed, 1 failed (image of no size, t849) |
| b8c046e | same commit, 2048 | 29 passed |

Full ckeditor suite (3,324 tests): b9b0ec64 3,259 passed / 65 failed, b8c046e 3,261 / 63.
Per test, only the t849 image test (fixed) and the known-flaky scrollable bar hold test differ;
nothing regresses. t851's fuzzer: 60 seeds x 5,000 steps, both second-document modes, no
mismatch on b8c046e. Per-test lists in summary.json.
