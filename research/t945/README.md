# t945: v0.0.15 browser-mode verification

Candidate: native-dom `57f33da` (main). Baseline: v0.0.14, `b90a068` (`packages-v0.0.14`).

Both sides were built with monitor-native-dom's `scripts/build-native-dom.sh` (release binding, stylo+layout; a worktree and Cargo target dir per side), installed with `bench:real:install --tarballs`, and run one after the other with `bench:browser --mode=native-dom` at monitor-native-dom `76cb650`, no pool override, on one 4-CPU, 15 GiB cloud container, Node 22.24.0. Each JSON report records the binding (`nativeBinding`: path, 19,426,384 bytes for 57f33da, release, commit). Bindings: 57f33da md5 `2509a820...`, b90a068 md5 `71cce30c...`, each matching its pack.

## Pass counts

| Project | v0.0.14 `b90a068` | v0.0.15 candidate `57f33da` | Failures only on 57f33da |
| --- | --- | --- | --- |
| preact | 1486/1497, 0 failed, 11 skipped | 1486/1497, 0 failed, 11 skipped | 0 |
| vueuse | 750/766, 8 failed, 7 todo | 750/766, 8 failed, 7 todo | 0 |
| base-ui-solid | 10166/10644, 0 failed, 478 skipped | 10166/10644, 0 failed, 478 skipped | 0 |
| umbraco-ui | 1122/1122 | 1122/1122 | 0 |
| bootstrap | 1664/1664 | 1664/1664 | 0 |
| bits-ui | 1609/1620, 0 failed, 11 skipped | 1609/1620, 0 failed, 11 skipped | 0 |
| vuetify | 1455/1491, 0 failed, 36 skipped | 1455/1491, 0 failed, 36 skipped | 0 |
| trilium-ckeditor5 | 3271/3337, 30 failed, 36 skipped | 3300/3337, 1 failed (accepted), 36 skipped | 0 |

Skipped tests are the harness's known failures, the same set on both sides. No run reported unhandled errors.

- vueuse: the 8 failures on both sides are `useIDBKeyval/index.browser.test.ts` (`ReferenceError: indexedDB is not defined`). The harness excludes that file only in benchmark runs (`benchmarkExcludedFiles`, applied when `ND_COMPARE_POOL` is set), so a plain run includes it. Not a regression.
- trilium-ckeditor5: the one failure on 57f33da is the scrollable bar hold, a known failure that runs in place and is accepted (t893, the animation-frame pacing decision). 57f33da fixes 29 tests that fail on v0.0.14: collapsible toggle, format painter click and drag selection, hidden-block drags, inline-widget caret Up/Down (5), math form sizing and MathLive fallback, table column bar (10), table distribute columns and table scroll fades. The full list is in `data/`.

There are no new failures, so no Chromium runs were needed to classify any; none were run. Wall times appear in the reports for reference only (t946 does the timing).

## Change list

`release-notes-v0.0.15.md`, in the form of the `packages-v0.0.12` GitHub release body. `f6c91c1` (the WebAssembly code-cache digest) is not in v0.0.14, so the code-cache slowdown and its fix are left out.
