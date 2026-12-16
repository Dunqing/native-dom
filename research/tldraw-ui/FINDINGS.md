# t729: tldraw-ui own-cost profile

Measured on native-dom `1cef0d0` (release binding, stylo+layout, md5 `85981cf5`), happy-dom 20.9.0 (the harness's), monitor-native-dom `c5ab77a`, Node 24.22.3, Linux, 4 vCPU, 15 GB. The user's report used `eba6ce61c` on macOS; ratios here are lower for tldraw-ui and radix-ui but the hot spots are what this note is about. Compare only numbers from the same run.

## Own cost (harness `--own-cost`, 3 timed runs + 1 warmup, 1-2 profiled runs)

| suite, pool | native env | native DOM CPU | native own | happy env | happy DOM CPU | happy own | happy/native |
| --- | --- | --- | --- | --- | --- | --- | --- |
| tldraw-ui, forks | 1.66 s | 15.96 s | 17.62 s | 9.43 s | 14.78 s | 24.21 s | 1.37x |
| tldraw-ui, vmForks | 1.20 s | 17.31 s | 18.51 s | 1.37 s | 14.20 s | 15.57 s | 0.84x |
| radix-ui, forks | 3.29 s | 5.89 s | 9.18 s | 16.84 s | 4.15 s | 20.98 s | 2.29x |

native-dom's DOM CPU is higher than happy-dom's on both suites (1.08x, 1.22x, 1.42x). Its own-cost lead on forks is environment setup alone; on vmForks happy-dom's setup falls to 1.37 s and the lead goes. The 4x target on tldraw-ui forks needs native own cost at or below 6.05 s, so DOM CPU at or below 4.4 s: 73% less than today.

## Where native-dom's DOM CPU goes (tldraw-ui, forks, 15.96 s)

By the API the app called (`data/tldraw-ui-forks-native-hotspots.txt`, `scripts/hotspots.py`):

| API | native | happy-dom |
| --- | --- | --- |
| appendChild | 2.48 s | 1.05 s |
| setAttribute | 2.22 s | 2.77 s |
| inline style setters (`style.x =`, setProperty, `get style`) | 2.40 s | ~2.1 s |
| createElement / createElementNS | 1.41 s | 1.35 s |
| undici load (`AbortController` getter) | 0.98 s | 0 |
| animation-frame timer (`runAnimationTick`) | 0.92 s | - |
| focus | 0.52 s | 0.08 s |
| insertBefore + removeChild | 0.77 s | 0.90 s |
| compareDocumentPosition | 0.29 s | 2.52 s |

vmForks has the same list without the undici load, plus `setupVM` 0.57 s (per-file realm setup, t730's area).

Native profiler binding (`native-profiler` feature, 30 files, `data/native-prof-folded.tar.gz`): Rust is 4.4% of worker samples, about 5 s, so a third of the DOM CPU; the rest is the runtime's JavaScript. Top Rust entry points: `stylo_tick_animations` (all in `tick_frame > flush`) 0.82 s, `set_attribute` 0.65 s, `StyloDeclarations::set_property` 0.47 s, `stylo_computed_value` 0.46 s, `StyloDeclarations::css_text` 0.33 s, `create_element` 0.30 s.

## Findings

### 1. Every file that loads react-dom compiles Node's undici (30-38 ms a file)

`packages/vitest/src/node/environment.ts:1214-1235`: the first `AbortController` read from page code swaps in the window's signal-aware `Request`, reading `Object.getOwnPropertyDescriptor(global, "Request")` and `window.Request` (`host-globals.ts:93`, built from the host's `Request`). On Node 24 that read compiles undici: 30-34 ms cold in a bare `node -e` on this machine. react-dom reads `typeof AbortController` at module scope (`react-dom-client.development.js:16`), so every React test file pays it even when it never fetches. Stack: `get environment.js:1612 > get (Node lazy getter) > requireBuiltin > compileForInternalLoader > undici` (`scripts/whocalls.py`). happy-dom defines its own `Request` and pays nothing.

- tldraw-ui forks: 0.98 s, 6.1% of DOM CPU.
- radix-ui forks: 1.53 s, 26% of DOM CPU; radix-ui would go from 2.29x to about 2.74x.

### 2. Whole-document style flushes for one element's answer

- Animation frames: `runAnimationTick` (`layout/rendering.ts:2270`) 1.04 s, of which 0.86 s is its own frame (the `styloTickAnimations` napi call); natively `tick_frame > flush` restyles the document.
- `focus()`: `isRenderedForFocus` (`html-interaction.ts:726`) misses the sheetless fast path once a page has a `<style>` (tldraw creates 339) and calls `computedStyleFor`, 0.30 s of focus's 0.52 s; 444 calls averaged 1.2-1.4 ms of wall time each (`scripts/timing-hook.mjs`).
- Computed-style reads: radix-ui's `get` on a computed declaration (Presence reads `animationName`) 0.58 s, 10% of its DOM CPU.

### 3. Inline style set on a detached element: parse, serialize, parse

React sets `style.x` before insertion. `_setInlineStyleProperty` (`dom/element.ts:1503`) parses into a Stylo block; at insertion `appendPendingElementInit` (`pending-element-init.ts:211`) calls `_materializePendingStyleCssText`, which serializes the block's `cssText` (0.45 s), and native-core parses that text again as the `style` attribute. The materialize step costs 0.57 s on tldraw-ui.

### 4. Per-call JavaScript cost on the mutation path

Wall time per call inside the suite (`scripts/timing-hook.mjs`, outermost calls only, forks, 4 workers / 1 worker): appendChild 22.0 / 18.4 us, createElement 10.8 / 9.4 us, setAttribute 3.9 / 3.2 us, `style.color =` 20.0 / 17.7 us, `style.mask =` 29.1 / 26.1 us. A warm single-tag microbenchmark (`micro/per-op.mjs`) gives native / happy-dom: createElement 1.40 / 0.44 us, setAttribute 0.32-0.57 / 1.9-3.5 us, `style.color =` 3.4-5.0 / 6.5-11.3 us, appendChild of an element with 4 pending attributes 2.30 / 0.64 us, with a pending style 3.33 / 0.86 us.

What separates the two, measured:

- Mixed tags (15 HTML, 5 SVG): x1.7 for native-dom, x3.2 for happy-dom (`micro/mixed.mjs`).
- React's per-node expandos (`__reactFiber$`, `__reactProps$`): x1.44 for native-dom, x1.03 for happy-dom (`micro/mixed-expando.mjs`).
- Cold first calls in a fresh process (a file's volume): x1.7-2.6 for setAttribute and style sets (`micro/first-n.mjs`).
- Not the cause: deopts (61 in the runtime over actionGating.test.tsx, `--log-deopt`), hot functions not optimizing (they reach Maglev and TurboFan, `--trace-opt`), the CPU profiler (x1.08), a Testing Library observer (+0.4 us per setAttribute).

Together these account for roughly a 3-5x gap; the rest is unexplained. `--no-isolate` would have shown the warm-JIT share in the suite, but most tldraw-ui tests fail without isolation.

## Proposed fixes

| # | fix | where | tldraw-ui gain (DOM CPU 15.96 s) | other suites | cost |
| --- | --- | --- | --- | --- | --- |
| 1 | Load undici only when the page uses `Request` or `fetch`, not on the first `AbortController` read. `defineProperty` over the lazy `Request` doesn't load it; reading its descriptor does. Restoring it at teardown is the open part: skip the restore when the worker ends with the file (isolate), or restore only a value that was read. | `packages/vitest/src/node/environment.ts` | 0.98 s (ratio 1.37x to 1.45x) | radix-ui 1.53 s (2.29x to 2.74x); expected in every React suite | small to medium, environment only |
| 2a | Animation ticks restyle only animating elements (Stylo's animation-only traversal) instead of a document flush. | native-core `tick_frame`, `layout/rendering.ts` | up to 0.8 s | any suite with CSS transitions under fake timers | medium to large |
| 2b | Resolve one element's style (and its ancestors') without a document traversal for `focus()` checks and computed-style reads, as Gecko's lazy style resolution does. | native-core, `html-interaction.ts`, `layout/rendering.ts` | 0.3-0.5 s | radix-ui up to 0.58 s | large |
| 3 | Hand a pending element's parsed declaration block to native-core at insertion instead of serializing `cssText` and parsing it again; serialize only when the attribute is read. | `pending-element-init.ts`, `dom/element.ts`, native-core | 0.5-0.9 s | React suites with inline styles | medium |
| 4a | Find why createElement costs 3x happy-dom's warm (1.40 vs 0.44 us) and trim it (`#creationRegistry`, `_wrapCreatedHTMLElement`, `_initHtmlNames`). | `document.ts` | 0.3-0.7 s | all | medium |
| 4b | Insert a pending element's attributes with one native call instead of one `setAttribute` napi call each. | `pending-element-init.ts`, native-core | 0.2-0.4 s | all | small to medium |
| 4c | Find the runtime property loads that turn polymorphic when React adds expandos (`--log-ic`), and keep that state where expandos don't change its shape. | runtime-wide | up to 1-2 s (x1.44 in the microbenchmark) | all React suites | investigation first |

Fixes 1-4 together would cut tldraw-ui's DOM CPU by an estimated 4-6 s, to 10-12 s: about 1.9x happy-dom on forks. The 4x target (DOM CPU at or below 4.4 s) is out of reach of these fixes; it needs the mutation path's per-call JavaScript cut 3-4x.

## Data

- `data/*-hotspots.txt`, `data/*.folded`: per suite and pool, from `scripts/hotspots.py`. Profiles: `profiles/*.tar.xz`.
- `data/tldraw-ui-usage.tar.gz`: API call counts (monitor's usage hook; its wrappers made 13 tests fail, so counts are approximate).
- `data/timing*.txt`, `data/timing.tar.gz`: in-suite wall time per call.
- `data/native-prof-folded.tar.gz`: Rust stacks.
