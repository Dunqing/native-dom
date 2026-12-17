# t847: ckeditor's hot DOM entry points, per operation

Measured on native-dom main b9b0ec6, release binding (`build:native`, 19,343,632 bytes, md5 908bf851), Node 22.23.5, 4 vCPU cloud container. Workload as t843: Trilium 30d9a544 `packages/ckeditor5` + `packages/commons` in a standalone hoisted pnpm workspace (Vitest/@vitest/browser-playwright 5.1.2, Vite 8.4.2, katex 0.19.1), `nativeDomBrowser()` + forks, the 8 heaviest files, one worker (`scripts/run.sh`). 441 tests pass.

## Where the time goes (one profiled run, 1 ms sampling)

Worker CPU 34.1 s (t843 measured 53.9 s before the undici guard and other changes since f97a5d5). Test and library code 13.4 s, idle 5.4 s, DOM runtime JS 4.8 s, module loading 3.0 s, GC 1.8 s, style/layout 1.5 s, crypto.getRandomValues 1.35 s (t845's), Vitest 0.8 s.

- **Native calls:** 492k napi calls over the 8 files (counted by wrapping every binding method, `scripts/count-setup.ts`). At 50-100 ns of fixed cost each, about 25-50 ms: under 1% of the 6.3 s DOM bucket. Call count doesn't dominate; the write-batching and per-node-mirroring proposals have no evidence here.
- **Rust:** a `native-profiler` binding of the same commit (pprof, 250 Hz) puts about 1.0 s of the workers' CPU in the binding: `layoutBoxInto` 0.26 s, `styloComputedValue` 0.21 s, `layoutFragments` 0.20 s, `setAttribute` 0.09 s, `connectedInsertedNodes` 0.04 s, element creation 0.05 s, `parseHtmlDocumentNative` 0.02 s, `linkChunk`+`heldChunk` 0.04 s. Style and layout recompute after mutations is most of it.
- **The rest (about 5 s) is the runtime's own JavaScript**, spread over many entry points.

## Per entry

"DOM ms" is runtime JS plus native time below the innermost runtime entry (callbacks into user code excluded); "calls" counts the entry as the innermost wrapped DOM API. Native calls per operation are from the counting run.

| Entry | Calls | DOM ms | µs/call | Native calls/call (main ones) | Where the time is | Pattern that fits |
| --- | ---: | ---: | ---: | --- | --- | --- |
| `Node.appendChild` | 40,457 | 680 | 17 | 2.40: setAttribute 1.02, appendChild 0.69, insertedFormControlNames 0.26, appendDocumentFragment 0.19 | `#appendChild` 115, `flushPendingElementInit` 102 (a parent's deferred attributes, one `setAttribute` call each), pre-insertion checks 40, fragment insertion with observers 56 | Deferred attributes could go in one call (`appendChildWithAttributeAndTextInit` exists for the child, not the parent); about 41k calls, ≤40 ms |
| `DOMParser.parseFromString` | 2,340 (1,319 SVG, 75+ XML, 502 `<body></body>` HTML) | 610 | 260 | 13.9: one new store, link/held/status chunks, per-node `appendChild`/`setAttribute` | XML parse 465 ms: tokenizer ~100, per-node DOM calls (`createElementNS`, `setAttributeNS`, `_appendChild` with full pre-insertion checks) ~240; a new `Document` per call | Same markup parsed again and again (199 distinct strings for 2,340 calls; one 6 KB SVG 137 times): copy a parsed tree in one native import instead of reparsing |
| `Element.getClientRects` | 1,969 | 408 | 207 | 2.97: layoutFragments 0.81, styloSetAnimationTime 0.60, layoutBoxInto 0.52 | `layoutFragmentsOf` self 295 = the native call: Rust layout after a mutation (~0.20 s) plus the `Vec<f64>` to array | Rust relayout; not napi |
| `Range.getClientRects` | 3,995 | 166 | 42 | 1.35: layoutTextRects 1.00 | `textRectsOf` 90 | Rust |
| `Element.setAttributeNS` | 51,831 | 345 | 7 | 0.24 (deferred on detached elements) | JS: validation, attribute-node records | Spread |
| `HTMLElement.focus` | 351 | 256 | 730 | 22.6: styloComputedValue 5.3, layoutDocumentSize 3.6, getAttribute 3.4, isConnected 1.9, hasAttribute 1.9 | focusability and scroll-into-view checks, each asking native per ancestor | Walk in Rust in one call; at 351 calls the napi part is ~1 ms, the rest is style flushes |
| `Element.getBoundingClientRect` | 8,826 | 223 | 25 | 0.64: layoutBoxInto 0.57 | `readLayoutBox` 141 (native layout) | Already a shared typed array |
| `DOMImplementation.createHTMLDocument` | 1,065 | 212 | 200 | 16.0 | A new `Document`: store, 32 KB link chunk, held and status chunks, 23 `defineProperty` calls, doctype/html/head/body | Per-document fixed cost |
| `Node.insertBefore` | 13,037 | 194 | 15 | 1.78 | as appendChild | |
| `Document.createElementNS` | 24,199 | 188 | 8 | 1.00 | wrapper creation | |
| `Element.setAttribute` | 18,157 | 131 | 7 | 0.70 | | |
| `Document.createElement` | 11,636 | 116 | 10 | 1.00 | wrapper creation | |
| `HTMLElement.offsetParent` | 912 | 96 | 105 | 8.5: styloComputedValue 6.5 (one per ancestor) | ancestor walk asking `position` per step | Walk in Rust in one call (~6k calls, a few ms) |
| `Element.scrollLeft`/`scrollTop` | 34,547 | 70 | 2 | 0.3-0.4 | | |
| `Element.remove` | 2,153 | 105 | 49 | 1.77 | | |

### Document creation

Every `parseFromString` and `createHTMLDocument` makes a `Document`: 3,405 over the 8 files. Microbenchmark (`scripts/doc.mjs`, same build): `createHTMLDocument` 35-67 µs, an empty XML parse 33-130 µs (GC-dependent), `parseHtmlDocumentNative("")` alone 6.7 µs, its 32 KB link chunk 8-10 µs (`scripts/native.mjs`: store 6.7, + held chunk 8.2, + link chunk 16.5 µs). In the suite the first link read of a new document (`#load`) costs about 20 µs: 70 ms over the 8 files, plus the external memory it adds for GC.

### Work Chromium skips

- None found for layout reads: each read after a mutation lays out again in both. Layout results are cached until the next mutation or style change already (`layout_style_version`).
- Chromium also parses each SVG icon every time; it is just faster at it (0.27 s for all `parseFromString` calls against 0.61 s).
