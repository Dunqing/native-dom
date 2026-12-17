# Design: keep native-dom's DOM code warm across a worker's realms

Status: research draft (t829), nothing landed. Measurements: main `daf4918`, release binding (md5 `13b87c7a`), Node 22.23.5, 4-CPU cloud container.

## Problem

realmPool gives each test file a fresh realm and evaluates native-dom's runtime script in it (`loadRealmRuntime`), so every interface class, accessor and helper is the realm's own closure. V8 keeps inline caches, type feedback and optimized code per closure, so each file starts native-dom's code cold, and the realm warms up again while the file runs.

Measured with `scripts/warmup-bench.mjs` (FINDINGS.md, "Addendum"):

| Measurement | Value |
| --- | --- |
| Workload in a fresh realm (realmPool) | 14.4 ms |
| Same, fresh Window in a reused realm | 8.4 ms (A/A 8.3) |
| Fresh realm after 12 repetitions | 9.1 ms, still 1.5x the reused realm's 6.0-6.2 |
| Gap with V8's optimizing tiers off | 5.0 ms, 4.4 of it spread over nearly every runtime function (inline caches, feedback) |
| Gap from per-realm caches native-dom could move to the worker | 0.1-0.6 ms of the 6 ms |

V8 has no API to share feedback or optimized code between closures of different contexts, and the user ruled out V8 flags. The only lever is running less per-realm JavaScript on hot paths.

## Constraints

- **A realm per file stays.** A file's prototype changes stay in that file, and the DOM's arrays, errors and promises are the file's own (`realm-mode.md`, "Why a realm per file"). The user chose this over `reuseWorkers` and `isolate: false`.
- **No V8 flags, no user configuration** (decisions 2026-12-10).
- **Chromium decides behavior**, and Chromium-specific parts stay labeled (`browser-profiles.md`).
- **The work is already mostly native.** The tree, parser, selectors, Stylo and layout are Rust. Rust was 1.1-3.2% of worker CPU on Nuxt UI and Ariakit (`architecture.md`). What runs cold is the TypeScript interface layer: wrappers, IDL attributes, events and dispatch, CSSOM objects, forms, observers.

## Where the cold time goes

From the gap profile (`data/gap/gap-groups.txt`, workload realm minus window, per run):

- **Default tiers (6.3 ms):**
  - wrapper and object constructors: `Element`, `Node`, `CSSStyleDeclaration`, `MouseEvent`, `Event`, `UIEvent`;
  - attribute and style setters: `setAttribute`, `_setInlineStyleProperty`, `get style`, `setPendingElementAttribute`;
  - selector entry points: `_querySelectorAllResult`, `_querySelector`, `compileAndCacheSelector`;
  - insertion bookkeeping: `#noteInsertedNode`, `#addInsertedFormNamedProperties`, `pendingElementInitFor`;
  - style reads: `getComputedStyle`, `documentSheetCaps`, `sheetlessLocalValue`.
- **Interpreter only (5.0 ms):** the same functions, each 5-40% slower, with no single hot spot.

Most of this is code that has to touch JavaScript objects: making wrappers, converting IDL arguments, keeping JS-side bookkeeping in sync with the store. That shapes the two options.

## Option A: more of the hot path in the shared Rust core

Move logic from the TypeScript layer into native-core, which every realm already shares.

- **What can move:** computation that takes and returns plain values, and can be batched per call:
  - attribute-change bookkeeping (pending element init, mutation versions, selector-target sync) as one native call per `setAttribute`;
  - inline style parsing and serialization through Stylo, with the declaration block kept natively;
  - event path computation, returned as a typed array of node ids.
- **What cannot move:**
  - creating wrappers and `Event`/`CSSStyleDeclaration` objects, which must be realm objects;
  - calling listeners and callbacks;
  - IDL conversions of JavaScript values;
  - the per-realm interface classes themselves, so `setupVM` keeps defining all of them.
- **Costs:**
  - about 50 ns per napi call before any work (`architecture.md`), so moved logic only pays off where one call replaces many small JS steps;
  - two languages per feature;
  - the runtime's typed-array mirrors already avoid most calls for reads, so the remaining JS work is mostly the kind that can't move.
- **Expected effect:** a minority of the cold time, mainly inside setters and bookkeeping. The constructor and wrapper share stays.

## Option B: shared implementation, per-realm bindings

Split the runtime the way Blink splits its C++ DOM from its V8 bindings, or jsdom its `impl` classes from webidl2js wrappers:

- **Implementation, once per worker.** The DOM algorithms are evaluated in the worker realm: tree mutation steps, attribute bookkeeping, dispatch, CSSOM, forms, focus, observers' queues. They work on implementation objects, one per node, event or declaration, created in the worker realm. They stay warm across every file the worker runs.
- **Bindings, per realm.** Thin interface classes that check arguments, convert IDL values, forward to the implementation, and wrap results. A wrapper holds its implementation object; the implementation holds a per-realm weak link back to it.
- **Isolation rules the split must keep:**
  - Values a test can see are made by the binding in the file's realm: arrays (`Array.from` of the realm), plain objects, `DOMException` and errors, promises, iterators.
  - Implementation code never reads properties of wrappers or user objects directly. Each realm's wrappers have their own hidden classes, so shared code touching them would go megamorphic after a few realms (to be measured below). User callbacks are invoked through the binding.
  - Prototype patches and spies by tests (`HTMLElement.prototype.inert = ...`, spies on `setAttribute`) only touch bindings. The implementation already avoids page-overridable properties (`internal-state.md`), so this matches the existing discipline.
  - Implementation state is per document or per window, never module-level. Any module-level cache in today's runtime has to be keyed per window or hold only realm-free data (strings, numbers). The realm leftover detector can check this.
- **Costs:**
  - **Rewrite.** Every interface changes shape: about 52,000 lines of runtime script today.
  - **Memory.** Two objects per exposed node, event or declaration instead of one; jsdom pays the same.
  - **Calls.** An extra hop on every DOM call, which V8 inlines once warm.
  - **Setup.** `setupVM` still defines every interface class and accessor per realm, though thinner ones. t778 found most of setup is the class and accessor definitions, so setup shrinks only partly.
- **Expected effect:** the implementation runs warm from the first test of every file, which is most of the measured gap. Setup shrinks somewhat.

## Comparison

| | A: Rust core | B: shared implementation |
| --- | --- | --- |
| Cold time removed | the moved bookkeeping and parsing; wrappers and constructors stay | most of it: everything except the bindings |
| Per-file setup | unchanged | smaller, as thinner bindings |
| Memory | unchanged or lower | higher: two objects per exposed node, event, declaration |
| Isolation risk | low | real: shared state must be per window, results made per realm |
| Size of change | per feature, incremental | an architecture rewrite, though it can go subsystem by subsystem |
| Fits existing code | yes, the same direction as Stylo and selectors | yes for internal state (`internal-state.md`); no for class layout |
| Upside outside realm mode | faster everywhere | little: forks and default mode have one realm per process |

## Upper bound on real suites

A diagnostic switch measures what warm DOM code is worth on real suites before either rewrite: `NATIVE_DOM_T829_WARM_WINDOW=1` in `setupVM` (`prototypes/warm-window.patch`). With it, each file's Window comes from the worker's runtime, which stays warm. The realm's own runtime is still loaded, so setup cost is unchanged and only test-time code changes. It shares classes across files, so it is not shippable; failures it causes are listed with the results.

Interleaved rounds of off (today), on (warm Window) and aa (off again), realmPool, same release install (`scripts/warm-rounds.sh`, `data/warm-rounds/summary-table.txt`). The container restarted between the browser and Element Web rounds and then ran slower overall, so compare only within a suite.

| Suite | off wall s (range) | on / off per round | aa / off per round | Tests failing only when on |
| --- | --- | --- | --- | --- |
| Preact (4 rounds) | 6.4 (6.2-6.9) | 0.928, 1.000, 0.984, 0.984 | 0.942, 1.016, 1.000, 1.016 | 0 |
| VueUse (4) | 7.7 (7.5-7.8) | 1.000, 0.974, 1.000, 1.027 | 1.013, 0.974, 0.974, 1.013 | 3 |
| base-ui-solid (3) | 129.6 (124.2-143.9) | 1.005, 1.121, 1.090 | 0.926, 1.015, 1.015 | 10 |
| Element Web (2 of 3; one on run lost to the restart) | 204.7 (204.4-243.9) | 1.020, 1.186 | 0.907, 1.021, 1.008 | 88-104 failures (harness count; its log copy was stale, so no names) |

- **Wall time doesn't improve.** It is within the A/A spread on Preact and VueUse. On base-ui-solid and Element Web the warm Window was slower in the rounds, by 9-19%.
- **A single profiled pair disagrees.** On base-ui-solid after the restart (`data/wprof-split-*.json`), on was faster: 182 s against 190 s wall, and 322.8 against 349.8 s busy worker CPU. native-dom's own test-time CPU fell from 71.5 to 66.8 s (-6.7%), GC from 41.5 to 33.7 s.
- **Reading.** The real-suite effect of a warm runtime is within this container's noise. Its effect on native-dom's own test-time code is about 7%, not the 35-40% the synthetic workload suggested.
- **Why so little.** Real files run many tests, so the realm warms up within the file. And the hottest native-dom functions on base-ui-solid (`readLayoutBox`, `styloComputedStyleFor`, `_setInlineStyleProperty`, `dispatchAlongPath`) spend much of their time in Stylo and layout, which are Rust and never cold.
- **What makes on slower in the rounds is not established.** Candidates:
  - the worker runtime receiving objects and callbacks from every file's realm (megamorphic caches);
  - per-window state that a runtime built for one realm keeps across files (PSS was 2,464 against 2,265 MB on base-ui-solid);
  - the failing tests themselves.

Microbenchmark of the option B split (`scripts/shared-impl-bench.mjs`, `data/shared-impl/`): one element-like workload in 30 fresh realms, medians of 5 processes.

| Variant | First realm ms | Realms 2-5 | Realms 10-30 |
| --- | ---: | ---: | ---: |
| Per-realm implementation (today) | 7.98 | 6.30 | 5.57 |
| Shared implementation on worker-realm impl objects (Blink-style) | 6.61 | 2.85 | 2.24 |
| Shared implementation reading each realm's own objects | 6.32 | 4.76 | 3.07 |

- **The split works in principle.** Keeping implementation data on worker-realm objects is 2.5x faster than per-realm code.
- **Touching per-realm objects costs about 37%,** but stays faster than today. The rule "implementation never reads wrappers or user objects" is worth keeping, though breaking it is not fatal.

## Recommendation

**Don't start either rewrite now.**

- **The ceiling is small.** On real suites, warm DOM code is worth at most a few percent of wall time, and only on test-heavy suites:
  - it was not measurable on Preact or VueUse;
  - on base-ui-solid it cut native-dom's own test-time CPU by about 7% in one profiled pair;
  - it was mixed in timing rounds.
- **The cost is large.** Option B is a runtime-wide rewrite with real isolation risk and more memory. Option A can't remove the constructor and wrapper share, which is the largest cold part.
- **Better uses of the same effort,** each measured in this research:
  1. **The hot paths themselves.** `readLayoutBox` (5-8% of native-dom's test-time CPU on base-ui-solid), Stylo computed style, inline style setting and dispatch are ordinary optimization targets, and they help every mode, not only realmPool.
  2. **Vitest's per-file costs.** The module text map (vitest-dev/vitest#12322, -9% on Element Web), the resolve cache and the no-store fix, and the per-realm garbage of Vitest's module graph (GC is 12-21% of worker CPU).
- **When to revisit.** If native-dom's own test-time share grows, or a suite turns up where it dominates with short files. Option A then fits pieces that batch naturally (attribute bookkeeping, inline style blocks, event paths), one at a time and measured with `warmup-bench.mjs` and a suite round.
