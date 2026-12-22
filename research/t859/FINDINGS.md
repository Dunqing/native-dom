# t859: unexplored memory and CPU costs on main (be9a13d)

Measurement only; nothing here changes the runtime, native-core or packages.

## Setup

- native-dom be9a13d. Plain release binding md5 `0fe7f0f8` (19.3 MB). For memory attribution, the same commit with the measurement-only `live-bytes` feature (`patches/live-bytes.diff`: a counting `GlobalAlloc` over mimalloc plus `mi_process_info`, md5 `2f9e86ba`). For native time, the `native-profiler` feature (md5 `c2f0efcd`).
- Node 22.24.0, a 4 vCPU / 15 GiB Linux container (THP `madvise`), monitor-native-dom 4544c97, suites installed with `bench:real:install` from the checkout.
- Memory runs: one DOM per harness invocation, `scripts/mem-sampler.cjs` preloaded in every process and worker thread (`scripts/mem-runs.sh`). Round 0 is discarded (first runs in a fresh root are high). The attribution table is from round 1. Some cells have one run only, so differences under about 20 MB are noise.
- Per-object and per-window costs: `scripts/objmem.mjs`, `scripts/idle-window.mjs`, `scripts/closed-window-snap.mjs`, `scripts/env-cycle-snap.mjs`.
- CPU: `--own-cost --own-cost-runs=2 --save-profiles` with the plain release binding, analysed with t664's tools (`scripts/prof-tools/`), and one antd run on the native-profiler binding (`scripts/folded.py`).

## Ranked list

Largest first, by what a suite run can gain. "Time" says whether the fix is expected to cost run time.

| Rank | Cost | Size | Side | Time | Files | Risk |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | mimalloc's transparent huge pages and fixed slack: 6 MB resident for 0.4 MB live in an idle process | -37 MB (tanstack-react-query, forks) and -56 MB (tldraw-editor, threads) tree peak PSS with `MIMALLOC_ALLOW_THP=0`; about -10 MB per process | native | wall +3.0% and -3.4% in 5 pairs, inside noise (A/A ±1%, ranges ±9%); diagnostics.md's earlier pair showed +6% | `packages/native-core/src/lib.rs` (set `mi_option_allow_thp` off at load, or an env default), `docs/design/memory.md` | Needs a timed A/B with enough rounds; the env var also affects Rolldown's mimalloc in Vitest's main process, so the in-binding option measures native-dom alone |
| 2 | Rust of finished files' documents lives until V8 collects their wrappers | Mantine's largest Jest worker holds 54-68 MB of Rust with 13-42 contexts alive (median worker 2.8 MB); antd holds 45-49 MB at its peak, back to 5-9 MB after | native + JS | none, if freed at teardown | teardown in `packages/vitest` (t855's area) and `jest-environment`, store release in `packages/native-core/src` | Freeing native state while wrappers can still be reached needs every entry point to check a dead document |
| 3 | `getComputedStyle` reads on antd: `styloComputedStyleFor` | 3.0 s self, 3.8 s inclusive per run (17.7% of antd's test-time own cost; earlier profiles at most 5.6%) | JS + native | saves time | `packages/runtime/src/layout/rendering.ts`, `packages/native-core/src/stylo/` | Callers ask for one or two properties (`overflow`, `width`, `display`) on ancestors; a per-property fast path or a computed-style cache valid until the next mutation must not return stale values |
| 4 | Stylo mirror per styled element: Entry, boxed StyNode with its own children `Vec` and attribute strings | 322 B Rust per styled element; about 100-150 B removable by sharing links and attributes with the store | native | neutral or faster | `packages/native-core/src/stylo/dom.rs` | Only styled documents pay; Rust live is small on most suites, so the PSS gain is on antd and Mantine |
| 5 | `CSSStyleDeclaration` per element on first `el.style` read | 346 B JS; after one write +539 B JS and +530 B Rust (declaration block) | JS + native | neutral | `packages/runtime/src/` style declaration code (outside `dom/`) | React reads `style` on every styled element |
| 6 | `classList` per element | 298 B JS empty, 483 B with 2 tokens (DOMTokenList, Proxy, WeakMap entry, 7 private fields) | JS | neutral | `packages/runtime/src/attributes.ts` | t443 reported 148 B; recheck its method before sizing the gain |
| 7 | `new Path2D()` loads skia | 0.63 s per antd run, plus skia's pages (5.1 MB in a threads process) in every worker that imports antd | JS | saves time | `packages/runtime/src/html/canvas.ts:90`, `canvas-backend.ts` | Keep the path lazy until it is drawn or measured; `isPointInPath` needs skia |
| 8 | The harness installs a `release` binding (19.3 MB) instead of the published `dist` build (9.8 MB) | code and binding pages: 7.1 MB PSS per fork worker, 42.5 MB in tldraw's threads process; `dist` should roughly halve the binding's share | native, harness | none | monitor-native-dom `scripts/build-native-dom.sh` (not product code) | Monitor numbers would then match users' installs; comparisons across the switch need a note |
| 9 | Code-cache CRC-32 in JS on every file | about 1.5 ms per file: 1.08 s per Chatwoot run, 0.25 s per antd run | JS | saves time | `packages/runtime/build/code-cache-loader.js` | `zlib.crc32` is 0.29 ms but loading zlib costs 1.8 ms when nothing has loaded it; a cheaper check (size and mtime, or a hash of a slice) must still reject a stale cache |
| 10 | External memory reported to V8 is about 2.5x Rust live (469 B against 126-190 B per node) | changes when major GCs run, not memory | JS + native | may save GC time (unmeasured) | `packages/native-core/src` (adjust estimate), `docs/design/memory.md` | A lower estimate delays GC; measure with the screen and a timing |
| 11 | Window named property accessor per connected `id` | 316 B JS per unique id | JS | neutral | `packages/runtime/src/dom/document.ts:3824` (t857's area) | Spec behavior; a lazy named-property lookup on the window would replace it |
| 12 | a34424f text cache, efe6156 name code | 32 B per read short text (224 B for a 200-character text); 4 B per node | JS, native | - | `packages/runtime/src/dom/` (t857's area) | Small |

Known leads, sized:

- **Span and empty-element boxes (t445 M3, M5):** an empty `span` box is 921 B Rust, a `div` 879 B, of which about 600 B is layout beyond style. Rust live is under 1 MB on tanstack-react-query and tldraw-editor, so the PSS gain is small outside antd and Mantine.
- **Listener record flags (t443):** about 24 B per listener; the first listener costs 192 B of JS. Negligible.
- **Stylo sheet-owner walk and per-frame animation tick (t664):** 6 native samples and 0.22 s per antd run, small on Chatwoot. Below the items above.

## 1. Where peak PSS goes, per process

The columns are MB at each process's own peak. "mimalloc slack" is resident memory in mimalloc's 32 MiB and 1 GiB mappings minus native-core's live Rust bytes. In processes without native-core, that column holds other mappings of those sizes (Rolldown's mimalloc, about 22 MB in Vitest's main process), so read it against the reference DOM.

| Suite, pool | Process | DOM | PSS | V8 heap | native-core live | mimalloc slack | code + binding pages | glibc brk | other anon |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| tanstack-react-query, forks | worker (median of 24) | native-dom | 117 | 84 | 0.0-0.2 | 3.8 | 7.1 | 4.9 | 16.4 |
| | | happy-dom | 115 | 93 | - | 0 | 4.8 | 6.4 | 10.4 |
| | | jsdom | 147 | 116 | - | 0 | 5.2 | 7.6 | 16.9 |
| tanstack-react-query, realmPool | worker (median of 3) | native-dom | 289 | 249 | 0.4 | 4.8 | 12.2 | 13.1 | 13.8 |
| tldraw-editor, threads | the one process | native-dom | 445 | (threads) | 0.7 | about 24 over happy-dom (46 vs 22) | 42.5 | 10.4 | 346 incl. V8 |
| | | happy-dom | 466 | | - | (22, Rolldown) | 25.6 | 10.6 | 408 incl. V8 |
| | | jsdom | 588 | | - | (22) | 25.8 | 11.6 | 529 incl. V8 |
| tldraw-editor, realmPool | worker (median of 3) | native-dom | 210 | 164 | 0.6 | 8.6 | 11.9 | 10.5 | 13.1 |
| antd, threads | the one process | native-dom | 1293 | heaviest thread 722 (454 used) | 49 at the peak | not sampled | not sampled | not sampled | - |
| | | jsdom | 1196 | heaviest thread 554 (392 used) | - | (28) | 40 | 13 | 1121 incl. V8 |
| | | happy-dom | 2172 | heaviest thread 1599 | - | (30) | 40 | 20 | 2090 incl. V8 |
| Mantine, Jest | worker (median) | native-dom | 674 | 523 | 2.8 (largest worker 54-68) | 17.7 | 12.6 | 70.8 | 18.1 |
| | | jsdom | 650 | 543 | - | (9.6) | 8.3 | 69.7 | 15.6 |

Tree peak PSS, MB (round 1; round 0 in brackets): tanstack-react-query native 621 (608), happy 595 (617), jsdom 693 (695), realmPool 1030 (1255); tldraw-editor native 592 (767), happy 587 (587), jsdom 731 (786), realmPool 915 (1079); antd native 1347 (1510), happy 2206 (2315), jsdom 1256 (1259); Mantine native 2093 (2190), jsdom 1970.

Readings:

- **native-core's own heap is small.** At the peak it is 0.2 MB per tanstack worker, 0.7 MB on tldraw-editor and 0.4-0.6 MB per realm worker. Only Mantine's Jest workers (median 2.8 MB, largest 54-68 MB with 13 to 42 contexts alive) and antd's heaviest phase (49 MB) hold more. Per-node and per-box savings in Rust therefore move peak PSS little, except on those two.
- **The allocator, not the data, is native-dom's native memory.** A process with one 3-node window has 6.0 MB resident in mimalloc for 0.37 MB live. With `MIMALLOC_ALLOW_THP=0` it has 0.8 MB, and process RSS falls by about 10 MB (`scripts/maps.mjs` and the probe in `data/thp`). On suites, this slack is 3.8 MB per tanstack worker, 8.6 MB per tldraw realm worker, about 8 MB more per Mantine worker than jsdom's baseline, and about 24 MB in tldraw-editor's threads process.
- **The binding's code pages** are 2-5 MB of PSS per fork worker and 12 MB in a threads process (native-core 11.7 MB, skia 5.1 MB). The harness installs a `release` binding (19.3 MB); users install the `dist` build (9.8 MB, fat LTO, stripped, `panic = "abort"`). So the harness overstates this part (see rank 8).
- **realmPool's gap is V8 heap:** 249 of 289 MB per tanstack realm worker and 164 of 210 MB per tldraw realm worker. That is realm retention, already owned by the realm-gc work.
- **antd's peak comes from one heavy file** at 55-62 s. Its thread's V8 heap is 722 MB physical and 454 MB used under native-dom, against 554 and 392 MB under jsdom, plus 45-49 MB of Rust that falls to 5-9 MB once the file ends. The file wasn't identified: a direct Vitest run with `--logHeapUsage` failed to start its workers outside the harness.

## 2. Bytes per live object

Release live-bytes binding, 100,000 objects (50,000 with layout). Each value is per object, as growth over a plain `div` wrapper where noted. Smaller counts overstate native cost: young-generation and allocator slack are fixed costs that dominate below about 50,000.

| Object | JS heap | Rust live | Notes |
| --- | ---: | ---: | --- |
| Parsed `div`, never wrapped | 0 | 126 | the node record plus link mirror and indexes |
| `div` wrapper (created) | 173 | 153 | |
| Text wrapper | 125 | 142 | |
| Text wrapper, `data` read (a34424f) | +32 | 0 | two private fields and the cached string |
| 200-character text, read | +224 | 0 | the value is kept twice: V8 string and store |
| First attribute | 0 | +48 | `ThinVec` room for one |
| `id` attribute on a connected element | +316 | +112 | a window named-property accessor per unique id |
| `getAttributeNode` | +339 | 0 | Attr wrapper |
| `className = "a b"` | 0 | +69 | class index |
| `classList`, empty | +298 | 0 | DOMTokenList, Proxy, WeakMap entry, 7 private fields |
| `classList` with 2 tokens | +483 | +69 | |
| First listener | +192 | 0 | matches t443 |
| Three listener types | +480 | 0 | |
| `el.onclick = fn` | +346 | 0 | |
| Reading `el.style` | +346 | 0 | CSSStyleDeclaration, Proxy and table entries |
| `el.style.color = "red"` | +539 | +530 | Stylo declaration block for one declaration |
| `setAttribute("style", ...)` | 0 | +48 | parsed only when styled |
| Stylo data, element styled | 0 | +322 | Entry 64 B, boxed StyNode about 230 B, ElementData, map entry |
| Layout box, `div` | 0 | +879 | +322 style, about +557 layout (LBox is 368 B) |
| Layout box, empty `span` | 0 | +921 | |
| Layout box, `span` with text | 0 | +1080 | span plus its text |

What the two newest commits cost:

- **efe6156** adds one `u32` per mirror slot (4 B per node, 400 KB per 100,000 nodes). Negligible.
- **a34424f** adds 32 B to a short text wrapper once its value is read or written. A long text read keeps a second copy: 224 B for 200 characters. Small on suites.

The external memory estimate the store reports to V8 is 469 B per node. Rust live is 126-153 B per node, about 190 B of RSS at 100,000 nodes. The 280 B-per-slot basis was measured as RSS growth minus heap growth at small counts, which includes the fixed slack above. The estimate is about 2.5x high. It changes when V8 runs major GCs, not memory (rank 10).

## 3. Windows after teardown, and idle windows

- **A Vitest environment setup and teardown cycle** keeps about 6.6 KB of heap after warm-up (snapshot diff over 50 cycles). Almost all of it is JIT code, plus one WeakRef per cycle. No window or document stays alive.
- **A closed, unreferenced Window** keeps about 40 B in a heap-snapshot diff (`scripts/closed-window-snap.mjs`; the cheaper `idle-window.mjs` count shows 9.4 KB of heap per closed window, GC timing): one WeakRef in `animationDocuments` (`layout/rendering.ts`) that is never pruned. Negligible.
- **An idle open window** costs 28 KB of JS heap and 12.5 KB of Rust, or 36 KB and 34 KB once styled (stylist with the shared UA sheet), or 38 and 36 KB with a layout box. Retained bytes are about 92 KB of V8 physical per window, mostly heap growth slack.
- **The per-thread parse cache** keeps up to about 4 MB after windows close: 3.5 MB after a 24,000-node `innerHTML` (`parser/cache.rs`, bounded as designed).

## 4. CPU: antd and Chatwoot own cost

Two profiled runs each, release binding. Own cost in test code (`domSelfCpu`) is 17.2 and 16.8 s on antd and 6.3 and 6.7 s on Chatwoot. Own cost inside environment setup (`domInEnvironmentSetupCpu`) is 16.7 and 15.0 s on antd and 28.0 and 24.1 s on Chatwoot, out of worker CPU of 395 and 361 s (antd) and 401 and 385 s (Chatwoot).

- **Environment load.** `loadRuntime` (code-cache-loader) is 11.1 s on antd and 12.9 s on Chatwoot; the bundle's top level is 1.2 and 2.6 s. The code cache works: per-suite caches exist, and a warm import takes 27-33 ms, 62-93 ms with 4 concurrent imports. That is the per-file setup area t829 and t830 studied. Inside it, `findCache` (minified `S`) spends 1.08 s on Chatwoot and 0.25 s on antd: a JS CRC-32 over the 1.15 MB cache, about 1.5-1.8 ms per file. `zlib.crc32` takes 0.29 ms, plus 1.8 ms to load zlib when it isn't loaded yet.
- **antd, test time.** `styloComputedStyleFor` takes 3.0 s of self time (17.7%, 3.8 s inclusive); the earlier profiles had at most 5.6%. Almost all of it is on the `binding.styloComputedValue` line. The callers:
  - rc-util `getScrollBarSize`/`measureScrollbarSize`: 1.18 s
  - rc-trigger `useAlign`'s `collectScroller` ancestor walk: 1.09 s
  - jest-dom `toHaveStyle`: 0.54 s
  - cssinjs `cacheMapUtil.prepare`: 0.46 s
  - dom-accessibility-api `isHidden`: 0.20 s
  - focus checks: 0.25 s

  In the native profile, the read is Stylo traversal 57%, stylist rebuild (`add_stylesheet`) 16% and tree sync 7%. All of native-core's Rust is 1.5% of antd's process CPU (about 2.6 s): the rest of the line's time is napi and V8 around the call.
- **antd, Path2D.** `drawingBackend` takes 0.63 s inclusive. `@rc-component/qrcode` runs `new Path2D().addPath(new Path2D())` at import to detect support, and `Path2D`'s constructor loads skia (`html/canvas.ts:90`), in every file that imports antd.
- **Others above 1% on antd:** `#replaceRules` (cssinjs sheets, 0.39 s inclusive), `styleDocumentNow` 0.32 s, `runAnimationTick` 0.22 s, `styloBindingFor` 0.17 s. The last two are t664's animation-tick and sheet-owner leads, small here. In the native profile, `stylo_sheet_owner_changes` is 6 samples.
- **Chatwoot, test time,** is spread thin: `#createHTMLElement` 5.4%, `#setAttribute` 4.5%, `addEventListener` 3.7% (with `addListenerList` 2.3%), `appendPendingElementInit` 2.5%, `#insertBefore` 2.7%. These are the frames earlier profiles show; nothing new is above 2%.

## 5. THP check

`MIMALLOC_ALLOW_THP=0` against the default and a default A/A, 5 interleaved rounds with rotating order, release binding. The variable also turns THP off for Rolldown's mimalloc in Vitest's main process.

| Suite | Peak PSS, default | A/A | THP off | Paired change | Wall, THP off vs default (A/A) |
| --- | --- | --- | --- | --- | --- |
| tanstack-react-query (forks) | 541 (528-564) | 554 (545-567) | 513 (473-527) | -37 MB (-26 to -55) | +3.0% (+0.3%), ranges ±9% |
| tldraw-editor (threads) | 562 (521-592) | 542 (526-565) | 500 (482-528) | -56 MB (-23 to -80) | -3.4% (+0.6%), ranges ±9-14% |

On tanstack-react-query, every THP-off run is below every default and A/A run. The split between Vitest's main process and the workers wasn't measured. Five rounds can't resolve a time change under about 10%. diagnostics.md's single pair (+6% wall, Base UI Solid) needs a proper timing before a default changes.

## Not native-dom's (listed once)

- realmPool's V8 heap of retained realms (realm-gc work).
- Jest keeping 13 to 42 contexts per worker (Mantine).
- Rolldown's mimalloc and Vite's transform memory in Vitest's main process (22-46 MB in mimalloc-shaped mappings).
- Vitest's module loading in environment load.
- The app's own `getComputedStyle` calls. Their count is the libraries'; their cost per call is native-dom's.
