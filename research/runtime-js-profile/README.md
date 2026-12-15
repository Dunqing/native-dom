# Where native-dom's own JavaScript spends its time on real suites

Research for t656, not for main. Measured on native-dom a8341a6, release binding, Node 22.23.5, a 4-core Linux x64 container, with monitor-native-dom 83f34ea's harness (`--own-cost --own-cost-runs=2 --keep-profiles`, one environment at a time).

## Method

`agg.mjs <profile dir>` reads every worker `.cpuprofile` and charges each sample to the nearest frame from a file. A sample whose nearest frame is in `@native-dom/runtime` counts as the runtime's own time; it is "self" when the sample's leaf is that frame. napi calls don't appear as frames of their own, so a function's self time includes the native calls it makes. Samples inside Vitest's environment setup (`setupBaseEnvironment`, `loadEnvironment`) are counted apart, as the harness does. The test-phase self totals match the harness's `domSelfCpu` (react-hook-form 7.88 s against 7.38 s over two runs, including Jest's environment load; radix-ui 8.29 s against 8.45 s; tiptap 12.58 s against 12.92 s). `callers.mjs <dir> <function> [depth]` splits a frame's inclusive time by its callers. Full tables: `frames-<suite>.txt`.

## Top frames, share of the runtime's self time in tests (two profiled runs)

| Frame                                                                            | react-hook-form | radix-ui | tiptap |
| -------------------------------------------------------------------------------- | --------------: | -------: | -----: |
| `styloComputedStyleFor` (native Stylo, from testing-library and Floating UI)     |            8.3% |     7.8% |      - |
| `#setAttribute` + `setAttribute`                                                 |            3.4% |     3.3% |   4.0% |
| `addEventListener` (React's ~160 listeners per root)                             |            2.4% |     2.4% |   0.8% |
| form named properties (`_formControlNames`, `syncFormNamedProperties`, insertion) |            5.1% |        - |      - |
| `getAttribute`                                                                   |            2.3% |     1.1% |      - |
| `#createHTMLElement`                                                             |            1.6% |     2.0% |   3.2% |
| inline style writes (`_setInlineStyleProperty`, `_syncDirtyStyleToElement`, ...) |               - |     6.4% |   0.8% |
| `matches()` cache store (`SelectorMatchCache.set`)                               |               - |        - |   2.2% |
| `Document` (documents ProseMirror parses through `DOMParser`)                    |               - |        - |   2.1% |
| `styleDocumentNow`, sheet pushes                                                 |               - |     1.1% |   4.6% |

The profile is flat: past computed style, no frame is over 5%. Computed style and inline style writes are native Stylo work (native-core, outside this task's files), and both are already cached per version on the runtime side. `addEventListener` is about 400 ns a call and was tuned before.

## What was tried

Interleaved A/B, own cost with one profiled run per side per round, 6 rounds, separate install copies, the same binding on both sides. Logs: `ab-rounds-1-3.txt`, `ab-rounds-4-6.txt`.

- Shared `matches()` table (landed). A fresh document's first `matches()` allocated a 2048-slot table, about 70 µs and 43 KB. tiptap `domSelfCpu`: base 5.65, 7.14, 5.70, 5.45, 5.84, 5.90 s; head 5.29, 5.72, 5.32, 5.24, 5.29, 5.31 s (median 5.77 to 5.30, lower in every round). The `_matchesSelectorNoSync` frame went from about 195 to 53 ms per run.
- Incremental form named properties on rename (not landed, `0ed0779` on this branch). react-hook-form's `syncAssociatedFormNamedProperties` frame went from 278, 327, 270 ms to 156, 129 ms per run, but `domSelfCpu` stayed within noise: base 4.06, 4.18, 3.77, 3.60, 3.94, 3.73 s; head 3.91, 4.18, (one run failed a known flaky test), 3.31, 3.98, 3.75 s.

`useController > setting values doesn't cause fields to be unregistered` in react-hook-form failed once on each side (a timing flake, not in the known failures).
