# t851: content_embed_caret failures after 266deb57

Not a native-dom bug. t850's Trilium harness linked `@native-dom/native-core` at the
workspace root, but `@native-dom/runtime` depends on it too, and pnpm (nodeLinker: hoisted)
installed the npm release 0.0.13 nested under the runtime for that dependency. The runtime
therefore always ran against the published 0.0.13 binary, whose link chunks are 1024 nodes
(`linkChunk(0).length` 8192). From 266deb57 the runtime reads 256-node chunks, so a node past
index 255 read the wrong chunk: CKEditor's first insertBefore saw a reference child (id 265,
index 264) with parent 0 and threw NotFoundError.

With the runtime and binding from the same commit (`install-nd.sh` here adds a pnpm override),
content_embed_caret passes 29 of 29 on b8c046e. Full ckeditor suite, Trilium 30d9a544, debug
bindings: 9e5b721a and b8c046e both 3,260 passed / 64 failed of 3,324. The only per-test
differences are t849's image test (fails on 9e5b721a only) and "scrollable bar stops a hold at
the edge ..." (failed in the main run, fails 5 of 7 reruns on 9e5b721a: flaky).
