# Where native-dom's own JavaScript spends its time on real suites, round 2

Research for t664, not for main; round 1 is t656's `research/runtime-js-profile` on `wip/perf-2-t656`. Measured on native-dom 18eb7a8, release binding, Node 22.23.5, a 4-core Linux x64 container, with monitor-native-dom's harness at its `main` of 2026-12-15 (`--own-cost --own-cost-runs=2 --save-profiles=<dir>`, one suite at a time, `--dom=native-dom`).

## Suites

lexical, mui-material, element-plus, mantine (Jest), vueuse and tldraw-editor: the suites the brief named, all passing locally. Mantine's own cost profiles fine under Jest (the harness's inspector-based chunked profiles). ariakit was skipped as the brief said. vueuse and tldraw-editor spend little in the runtime during tests (0.5 and 0.7 s of `domSelfCpu`, against 5.8 and 3.0 s of runtime time in environment setup, mostly `loadRuntime`), so they say little about hot paths.

`own-cost.txt` has each profiled run's harness line. `domSelfCpu` per run: lexical 24.8 and 22.9 s, mui-material 18.3 and 18.1 s, element-plus 16.6 and 14.7 s, mantine 33.6 and 29.0 s.

## Method

The tools from round 1 (`agg.mjs`, `callers.mjs`) plus three:

- `lines.mjs <dir> <function> <line> [dist]` sums a function's `positionTicks` by source line, to tell the line that makes a napi call from the JavaScript around it. napi calls have no frame of their own, so a function's self time includes them.
- `jslines.mjs <dist> <top> <dir>...` splits every runtime function's self time into lines that call native (`_native.`, `binding.`, `stylo.`) and the rest. A call that V8 inlined is charged to its call site's line, so the native share is a lower bound: at least 20% of self time on lexical, 29% on mui-material and 22% on element-plus.
- `callees.mjs <dir> <function>` splits a function's inclusive time by direct callee.

`frames-<suite>.txt` are `agg.mjs` tables; for Jest, `agg.mjs` has no setup window, so mantine's table also counts the environment's own setup. `jslines-lexical-mui-element-plus.txt` is the line split over three suites.

## Top frames, share of the runtime's self time in tests

| Frame                                                     | lexical | mui-material | element-plus | mantine |
| --------------------------------------------------------- | ------: | -----------: | -----------: | ------: |
| `#setAttribute` (+ `setAttribute`)                        |    3.0% |         4.8% |         7.1% |    6.2% |
| `styloComputedStyleFor` (native Stylo)                    |    1.1% |         5.6% |         5.6% |    4.1% |
| `#insertBefore` / `#appendChild`                          |    5.2% |         3.5% |         3.7% |    3.0% |
| `#createHTMLElement` (most of it `_native.createElement`) |    3.4% |         2.0% |         2.7% |    2.8% |
| `_setInlineStyleProperty` (native Stylo)                  |    3.3% |         0.8% |         3.9% |    2.1% |
| `addEventListener`                                        |    1.4% |         1.8% |         2.3% |    1.8% |
| `styloBindingFor` (`styloSheetOwnerChanges`, native)      |       - |         3.6% |            - |    0.5% |
| `runAnimationTick` (`styloTickAnimations`, native)        |       - |         2.8% |            - |       - |
| `hasAttribute` (Lexical's slot checks, native)            |    2.4% |            - |            - |       - |
| `CSSStyleDeclaration` / `NodeCollection` (`WeakMap.set`)  |    1.7% |            - |         0.6% |    3.6% |

The same code leads as in round 1: attribute writes, computed style, insertion and element creation, each a few percent, and the time on those lines is mostly the native call. No frame passes 7%. What differs by suite is native: mui-material's emotion styles make `styloSheetOwnerChanges` walk every sheet owner on each style read after a tree change (0.5 s per run, `sheet_owners.rs`), and its transitions run `styloTickAnimations` per frame (0.43 s). Both are native-core work, outside this task's files.

## What was tried

- `replaceChildren` and `innerHTML` copy children without the live list (landed). With a MutationObserver in the document, `textContent =` replaces the children through `#replaceAllObserved`, which copied `this.childNodes`: the first read builds the node's live `NativeNodeList` (a Proxy and a `WeakMap` entry), then iterates it through the Proxy. React sets `textContent` on every new element with text, so on Mantine that was 2.0 s inclusive under the profiler, 1.2 s of it the list (`get childNodes` 0.40 s, its iteration 0.38 s, `Array.from` 0.44 s). `Node._childArray()` reads the ids from the link mirror. Microbenchmark (`tc.mjs`, a new span's `textContent` under an observer): 25.6-26.1 to 21.5-23.0 µs per element. Mantine, 8 interleaved own-cost rounds on the same release binding, separate installs (`ab.sh`, `ab-mantine.txt`): `domSelfCpu` base 28.01, 27.78, 29.09, 28.01, 27.94, 30.93, 32.08, 33.83 s; head 24.80, 28.06, 26.45, 26.97, 26.58, 27.41, 31.10, 32.85 s. Medians 28.55 to 27.19 s, lower in 7 of 8 rounds (round 2 +0.28 s); the paired median difference is -1.2 s, the profile's estimate. `domCpu` medians 34.5 to 33.4 s. The screen showed no counter change (no probe sets `textContent` under an observer).
- `element.style` targets in a private field instead of a `WeakMap` (not done, not timed). See `docs/design/performance.md`, "Measured and not done".
