# t731: microbenchmarks on current main

Investigation only. No runtime change landed. `prototype.patch` holds the measured prototype fixes.

## Setup

- Runtime: `main` at 948b665. The data files name 2405dc8, the WIP commit that adds only `research/`.
- Binding: release, 19 187 240 bytes, md5 `75e81179e45ca200ea4dbaf6709d33cc`, built with `pnpm --filter @native-dom/native-core build:native`.
- Machine: Linux x64 cloud container, Intel Xeon @ 2.30 GHz, 4 vCPUs, Node v22.23.5.
- Not comparable with May's figures (2b0b7c4, macOS arm64, Node 24).

## Harness

`near-parity.ts` runs the three near-parity workloads from `packages/bench/src/microbench.ts` with the same markup, loop counts and selectors. It adds split variants:

| Workload                                           | Operation per sample                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `relations`                                        | original loop: 20 000 × (`matches`, `closest`, `contains`, `compareDocumentPosition`) on one button |
| `relations-varied`                                 | same 80 000 calls, cycling over the 250 buttons                                                     |
| `matches-`/`closest-`/`contains-`/`compare-varied` | one API alone, 20 000 calls over the 250 buttons                                                    |
| `click`                                            | 1 000 bubbling `MouseEvent` dispatches, one body listener                                           |
| `click-closest`                                    | the same, with the listener calling `event.target.closest("li.item")`                               |
| `mouseevent-construct`                             | 1 000 `new MouseEvent(...)` calls                                                                   |
| `react-table`                                      | one React 75-row table render plus unmount                                                          |

Window creation and parsing run before the timer starts. `drive.mjs` gives each DOM implementation its own process, as a test worker has. It interleaves 6 repetitions in rotated order, each with 8 warmup and 15 timed samples. A second native series is an A/A control.

```sh
pnpm --filter @native-dom/native-core build:native && pnpm --filter @native-dom/runtime build
node research/microbench/drive.mjs --reps=6 --rounds=15 --warmup=8 --nogc --out=research/microbench/data-steady
node --import tsx research/microbench/near-parity.ts --counts      # native calls per operation
node --import tsx research/microbench/near-parity.ts --callcost    # bare N-API call cost
# A/B: copy the baseline dist to packages/runtime/dist-base, build the change, then
node research/microbench/drive.mjs --ab=packages/runtime/dist-base --nogc --out=research/microbench/data-ab
```

## Results (steady state, `data-steady/summary.txt`)

Median per sample. "x" is the other DOM's time over native's, with the range of the 6 per-repetition ratios. A/A stayed between 0.99× and 1.01× on every workload.

| Workload             | native   | happy-dom | jsdom     | happy-dom / native    | jsdom / native    |
| -------------------- | -------- | --------- | --------- | --------------------- | ----------------- |
| relations (original) | 25 ns/op | 91 ns/op  | 499 ns/op | 3.68× [3.43–4.01]     | 20.1×             |
| relations-varied     | 67 ns/op | 78 ns/op  | 491 ns/op | 1.16× [1.09–1.59]     | 7.4×              |
| matches-varied       | 38 ns    | 81 ns     | 577 ns    | 2.13×                 | 15.1×             |
| closest-varied       | 64 ns    | 142 ns    | 1 028 ns  | 2.24×                 | 16.2×             |
| contains-varied      | 73 ns    | 47 ns     | 123 ns    | **0.65×** [0.61–0.67] | 1.69×             |
| compare-varied       | 88 ns    | 186 ns    | 235 ns    | 2.12× [0.48–2.47]     | 2.67×             |
| click                | 1 876 ns | 4 728 ns  | 6 320 ns  | 2.52× [2.42–2.60]     | 3.37×             |
| click-closest        | 2 326 ns | 6 420 ns  | 8 914 ns  | 2.76×                 | 3.83×             |
| mouseevent-construct | 219 ns   | 117 ns    | 4 151 ns  | **0.54×** [0.50–0.55] | 19.0×             |
| react-table          | 4.49 ms  | 9.03 ms   | 5.17 ms   | 2.01× [1.46–2.32]     | 1.15× [1.13–1.42] |

Native is behind happy-dom on two operations: `contains` across many targets and `new MouseEvent`. Delegated click, `matches` and `closest` are 2.1–2.8× ahead. React table render is 2.01× ahead of happy-dom and 1.15× ahead of jsdom.

## Two harness effects in the original numbers

1. `microbench.ts` runs native, happy-dom and jsdom in one process. Shared call sites (`readRelationHelpers`, `dispatchDelegatedClicks`, React itself) see three DOM implementations, and the side that follows another pays for deoptimization. In one process with rotated order, a second native series ran 0.77–0.83× the first's time, and 0.22× for `new MouseEvent` (`timings-single-process.txt`). The original also takes one sample per workload and counts window creation and parsing in the time.
2. A forced `gc()` before each sample slows the following sample on both sides. happy-dom's `relations-varied` took 14.9 ms after a forced GC and 6.2 ms without one; native's took 6.5 and 5.2 ms. `data-forcedgc/` has the run with forced GC. In it happy-dom / native is 2.40× on `relations-varied`; at steady state it is 1.16×.

`microbench.ts`'s three runs on this machine (`data-original/`) give happy-dom / native ratios of 1.6–2.0× (relations), 1.3–1.5× (click) and 1.1–1.2× (React). Those figures carry both effects.

## The 50 ns per native call guess

`--counts` wraps the NativeDocument binding and counts calls per operation (`native-calls-baseline.json`). `--callcost` times bare binding calls on this machine: `contains` 62 ns, `compareDocumentPosition` 78 ns, against 1.6 ns for the JS loop alone.

| Workload                        | Native calls per op                                                                                            | Share of op time at ~70 ns per call |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| relations (original)            | 0.00005 (4 in 80 000: JS caches answer the repeats)                                                            | ~0%                                 |
| relations-varied                | 0.51 (`contains` and `compareDocumentPosition`, 1 each per iteration; `matches` and `closest` once per button) | ~50%                                |
| contains-varied, compare-varied | 1.0                                                                                                            | 85–90%                              |
| click                           | 4.5 (`hasAttribute` ×2, `elementNamespaceCode` ×2, plus first-click-per-button lookups)                        | ~17%                                |
| react-table                     | 621 per render                                                                                                 | ~1% (43 µs of 4.49 ms)              |

The guess holds for `contains` and `compareDocumentPosition` and partly for click. It does not hold for React table render or the original relations loop.

## Causes

- **`contains`, `compareDocumentPosition`**: `Document#_contains` and `#_compareDocumentPosition` (`packages/runtime/src/dom/document.ts`) cache only the last pair, then make one N-API call. In the CPU profile, all `contains` time is self time in `_contains`, the frame that holds the binding call (`profiles/native-contains-varied.cpuprofile.gz`). happy-dom walks parent pointers in JS. `TreeLinks#isInclusiveAncestor` (`packages/runtime/src/tree-links.ts`) does the same walk over the shared link mirror, but no runtime code calls it.
- **Click, `hasAttribute`**: the activation step in `html-element.ts` (`setClickActivation(...).run`) calls `hasAttributeOf(element, "commandfor")` and `"popovertarget"` on every button click. `Element#hasAttribute` (`dom/element.ts`) skips the attribute bloom check when the name has no entry in `validLowercaseAttributeNames`, which `setAttribute` fills and these names never reach. Both calls go to native.
- **Click, `namespaceURI`**: `hasActivationBehavior` and `isFormAssociatedElement` read `namespaceURI`. For a parsed element, `Element#namespaceURI` falls through to `Document#_namespaceFor`, which calls `elementNamespaceCode` on every read.
- **Click, other**: under `dispatchEvent`, `_eventPath` and `_resolveEventPathEntry` take 23% of self time, and `get form` 9%. This is JS work, not native calls.
- **`new MouseEvent`, 219 vs 117 ns, no native calls**: the `Event` constructor has 63% of self time. It calls `Object.defineProperty(this, "isTrusted", ...)` per instance, which costs ~48 ns against a data field in isolation. It also reads `performance.now()` for `timeStamp`, which takes 21% (~51 ns). Chromium has `isTrusted` as an own non-configurable accessor (WebIDL `[LegacyUnforgeable]`), and native-dom follows it. happy-dom defines no own `isTrusted` property.
- **React table render**: under `flushSync`, React's development build (the build Vitest gets, `NODE_ENV=test`) takes 64% of self time and the native-dom runtime 29% (`profiles/native-react-table.cpuprofile.gz`). The top runtime frames are `#createHTMLElement`, `appendPendingElementInit` and `#appendChild`. React's share costs the same on every DOM, so it caps the ratio.

## Proposed fixes

**Correction (t808):** #1 and #2 below were measured only on ancestor pairs near the root. The t808 A/B (`README-t808.md` and `data-t808/` on `wip/perf-2-t808`, `f622661`) found other cases 1.48-1.57× slower. Sorting sibling or cousin nodes with `compareDocumentPosition` walks twice, then calls native. A `contains` that returns false for a target more than 12 levels deep walks 12 ancestors, then calls native. Don't land #1 or #2 as written below.

Measured A/B: the `prototype.patch` dist against a copy of the baseline dist, 6 interleaved repetitions, steady state, A/A 0.95–1.03× (`data-ab/` for #1–#3 with a first form of #4, `data-ab2/` for click and React with the final #4).

| #   | Fix                                                                                                                                                                                | Measured gain                                                                                             | Cost and risk                                                                                                                                                                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `_contains`: try `this._links.isInclusiveAncestor(ancestorId, nodeId)` first and fall back to native when it returns undefined                                                     | contains-varied 75 → 34 ns/op (0.45×), now 1.4× ahead of happy-dom's 47 ns                                | 3 lines. The walk stops after `MAX_CONNECTED_WALK` (12) ancestors and falls back to native, so deep trees pay up to ~12 reads first.                                                                                                                                                                       |
| 2   | `_compareDocumentPosition`: answer ancestor/descendant pairs from the same walk (`CONTAINS\|PRECEDING` or `CONTAINED_BY\|FOLLOWING`), native otherwise                             | compare-varied 90 → 30 ns/op (0.33×)                                                                      | 8 lines. Unrelated nodes pay two bounded walks before the native call. A full JS tree-order compare (sibling walk at the divergence point) would cover them; not prototyped.                                                                                                                               |
| 3   | Give `commandfor` and `popovertarget` attribute-name meta (the common-names list in `dom/element.ts`), or compute meta on a `hasAttribute` cache miss for any valid lowercase name | with #4: click 1 878 → 1 507 ns (0.80× [0.79–0.85]), click-closest 2 365 → 1 897 ns (0.80×) (`data-ab2/`) | 2 lines for the named attributes. The general form (meta on miss) also covers other names read before being set.                                                                                                                                                                                           |
| 4   | Cache the namespace in a new private field on the wrapper after the first `_namespaceFor` read in `Element#namespaceURI`                                                           | included in #3's figure: 2 native calls per click removed                                                 | ~8 lines, one more field per Element wrapper (8 bytes). An element's namespace never changes, adoption included. `RECORDED_NAMESPACE` can't hold it: it also marks createElement-made elements for `localName`, and reusing it failed `markup-setters.test.ts` (`linearGradient` became `lineargradient`). |
| 5   | `Event` constructor: no cheaper way found to define an own `[LegacyUnforgeable]` accessor. A cheaper `timeStamp` clock would save up to ~50 ns per event.                          | ≤ 50 ns per event, ~3% of a click                                                                         | Not prototyped. A cached clock would change `timeStamp` resolution.                                                                                                                                                                                                                                        |
| 6   | React table: native calls are ~1% of a render, so batching or caching them can't move this figure                                                                                  | ≤ 1%                                                                                                      | Gains would come from wrapper construction (`#createHTMLElement`) and insertion bookkeeping. That needs its own profile; not estimated here.                                                                                                                                                               |

`relations-varied` with #1 and #2 goes from 68 to 38 ns/op, against happy-dom's 78 ns at steady state. The original `relations` loop doesn't change (25 ns/op), since JS caches answer it.

Fixes #1–#4 change runtime hot paths. Under `brief_rules[0]`, each needs a code comment at the changed site with the mechanism and this measurement. The patch's comments are placeholders.

With `prototype.patch` applied, `pnpm --filter @native-dom/runtime test` passes 1 326 of 1 326 tests. The gate, WPT and the real-world suites were not run.

## Harness pitfalls

- `happyDOM.abort()` doesn't release a window. With it, RSS grew ~55 MB per round and forced-GC time grew with the heap, from 0.3 s to 20 s per round. `happyDOM.close()` fixes it. jsdom still retains ~22 MB per round after `window.close()`.
- N-API calls get no profile frames of their own. Their time is self time of the JS function that makes the call.
