# t728: Lexical, the 254-test gap and the 94 s vs 100-116 s wall

Measured on native-dom `afbaf17` (release binding, packed install), Lexical `b753a6ad`, monitor-native-dom `c5ab77a`, Linux x64, 4 vCPU (Intel Xeon), 15 GiB, Node 26.15.0 unless noted. Data, drivers and profiles: `wip/perf-2-t728` (`92d173a`), folder `lexical/`.

## 1. The 254-test gap: a Chromium match, already recorded

Raw runs without known failures (Node 22.23.5, one run per DOM): native-dom 265 failed / 11,563 passed, happy-dom 312 / 11,516. 254 tests fail only on native-dom, 301 only on happy-dom, 11 on both.

- All 257 native-dom failures outside the date tests (254 native-only + 3 shared) differ only in attribute order. A script compared each Expected/Received pair after sorting every tag's attributes (`lex-attrcheck.txt`). A style attribute created by a CSSOM write serializes after attributes set before its first read.
- Chromium 158.0.8127.88 gives native-dom's order on the same writes (`attr.cjs`): `style.userSelect` then `setAttribute` gives `<div contenteditable data-lexical-editor style>`. That is Chromium's `Element::SynchronizeAttribute`, adopted in native-dom `430af58`.
- The other 8 failures are Lexical's date-dependent `DateTimeComponent` tests, which fail in both DOMs.

No native-dom bug. monitor-native-dom `dedc6cd` (2026-12-15) already lists the 257 as Chromium-correct known failures (228 names), after the archived run on `eba6ce61c`. That run predates it. native-dom failed those tests there, the harness marked its run failing, and so its CPU profile was invalid. In the runs below both DOMs pass 11,246 of 11,833 with the known failures skipped.

Harness note: the known failure "an error thrown in a queueMicrotask callback ..." (`LexicalEditor tests > Detects infinite recursivity on update listeners (dev: default onWarn throws)`) passes on native-dom and happy-dom. Its reason names jsdom, so it could be scoped to `"doms": ["jsdom"]`.

## 2. Why native-dom is slower: its memory hints stop Vitest's worker recycling

Lexical's config picks `pool: 'vmThreads'` on Node >= 24.9 (forks below) and sets `vmMemoryLimit: '512MB'`. Vitest 5.0.1 retires a vm-pool worker when the `heapUsed` it reports after a file reaches that limit (`index.DzobfTyw.js:11450`).

native-dom's vm-pool memory hints (`packages/vitest/src/node/realm-gc.ts`) start V8 GCs to keep the worker's heap near its live size. In one run over 316 teardowns they made 77 early markings, 74 dispose notifications, 64 small-heap markings and 12 memory-pressure calls. `heapUsed` at teardown stayed at a median of 203 MB, at most 446 MB. Vitest therefore never retired native-dom's 3 workers. happy-dom's workers reach 512 MB and are replaced: its profiled runs had 17 and 20 worker threads, native-dom's 5.

Cost, from `--trace-gc` (one run each, `gc/summary.txt`): native-dom ran 225 mark-compacts with 4.7 s of main-thread pause, happy-dom 72 with 1.4 s. Concurrent marking threads also compete with 3 workers and the main thread on 4 vCPUs. Peak PSS is higher too: the long-lived workers' process holds about 1.1 GB more than happy-dom's.

Interleaved harness runs (rotated order, same tests, both DOMs passing):

| Variant | Runs | Median wall | Peak PSS |
|---|---|---|---|
| happy-dom | 4 | 80.9 s | 3,279 MB |
| native-dom | 4 | 87.9 s | 4,371 MB |
| native-dom, vm-pool hints off | 4 | 83.1 s | 3,565 MB |
| native-dom, `realmPool()` | 4 | 90.4 s | 2,984 MB |

`exp2/`. Hints off was faster than the default in 4 of 4 rounds. A second batch (`exp3/`, 3 rounds): happy-dom 80.8 s, native-dom 90.9 s, hints off 82.1 s (-9.7%, peak PSS 4,357 to 3,633 MB). With only the early marking off the wall was 90.7 s, and with only the teardown hints off 89.1 s: either kind alone keeps the heap under the limit. An earlier batch (`exp1/`, 4 rounds, a slower period on the same machine): happy-dom 98.1 s, native-dom 106.3 s, native-dom with `--vmMemoryLimit=200MB` 94.2 s (peak PSS 4,224 to 3,105 MB).

On Node 22, where Lexical uses forks, native-dom is faster: 134.8 s against happy-dom's 148.1 s (`exp1/`, 4 rounds, 4 of 4).

The hints still save memory when nothing retires the worker. In single-worker runs with `vmMemoryLimit=64GB` they lowered peak PSS from 4,756 to 3,561 MB, for 206 s against 184 s of wall (one run each, `mem/`).

The archived run (macOS, Node 24) matches this mechanism if its Node was 24.9 or later. Not verified on macOS.

## 3. What remains with the hints off: per-file realm setup

Same-run profiles with the hints off (`lex-compare-off.json`, `profiles-summary/hints-off-*`). Worker CPU without idle was 309.8 s for native-dom and 300.2 s for happy-dom. DOM-library CPU was 30.5 s against 21.6 s.

- DOM operations, outside `setupVM`/`teardown`: about 22.2 s against 21.6 s. The top entries are close: `insertBefore` 2.2 s vs 2.2 s, `createElement` 2.2 s vs 1.8 s.
- `setupVM`: 9.6 s for 316 files, profiled. Of that, `loadRealmRuntime` evaluating `index.script.js` took 4.2 s (2.4 s self), `Window` 1.6 s, `installWindowGlobals` 1.2 s, `createContext` 0.5 s and `defineStyleAttributes` 0.66 s. happy-dom's `Window` took 0.5 s. Timed runs show the same: environment time 6.4-7.5 s against 5.1-5.5 s, summed over workers.
- GC: 19.6 s against 19.3 s.

## Proposed fixes

1. **Leave out the vm-pool memory hints when the project sets `vmMemoryLimit`** (`packages/vitest`). With an explicit limit, Vitest's recycling is the memory bound the user chose, and the hints defeat it. Workers don't see the limit: Vitest's `serializeConfig` leaves it out. So `nativeDom()`'s `configureVitest` would pass it to vm-pool projects through an environment option, and `setupVM` would skip `nodeRealmGc` when it is set.
   - Gain on Lexical: -5.5% (4 of 4 rounds) and -9.7% (3 of 3) wall, and -17 to -18% peak PSS. This leaves native-dom 1.6-2.7% behind happy-dom.
   - Cost: about 30 lines, a test, and a paragraph in `docs/design/realm-mode.md`. The default limit (memory divided by workers) keeps the hints, so the memory bar's measurements stand.
   - Limit: projects that set only `environment: "native-dom"` without the plugin aren't covered. Covering them needs Vitest to send the limit to its workers (upstream).
2. **Per-file realm setup** (residual 1.6-2.7%): the `setupVM` items above. This is t730's scope; its findings apply here unchanged.
3. **Harness**: scope the queueMicrotask known failure to jsdom (monitor-native-dom `benchmarks/realworld-known-failures/lexical.json`).
