# t832: native-dom test-time hot paths

Main 04343e1, release bindings (base `13b87c7a`, head `ace85a3b`), Node 22.23.5, monitor-native-dom b097b6d, realmPool (`--env=ND_COMPARE_POOL=realm`). JS profiles: t829's `fork-hook.cjs` (0.5 ms sampling, 15 s chunks); native: `perf` system-wide and the `native-profiler` feature (250 Hz).

## Where the time is

- **base-ui-solid** (10169/10644 passed): native-dom test-time 77-80 s of 453-464 s worker CPU. Rust is 14 s of it (native profile), so most of native-dom's own cost is the runtime's JavaScript, spread thin: no function above 3% of native-dom time.
- **Element Web** (8297/8475): native-dom test-time 42 s of 731 s.
- `readLayoutBox`'s 4.5 s is the native `layoutBoxInto` call: the style and layout flush. Flushes total 6.0 s: Stylo 4.0 s (traversal 2.1 s), layout 1.9 s (Taffy 1.1 s). Callers: `usedStyleValue`, `checkVisibility` (tabbable), floating-ui's `getBoundingClientRect` and `clientWidth`, focus `scrollIntoView`.

## Landed on wip/perf-2-t832

| Change | base-ui-solid | Element Web |
| --- | ---: | ---: |
| Subtree walk in `observe_style_attributes_in` (deep clone, serialization) | cloneNode 1.07 -> 0.34 s | n/a |
| UA sheet parsed once per thread, shared by every stylist | sheet push 0.49 -> 0.05 s | sheet push 0.83 -> 0.05 s; styleDocumentNow 0.89 -> 0.64 s |

Wall time, median head/base of 3 interleaved rounds (A/A in brackets): base-ui-solid 1.049 (0.979), Element Web 0.987 (0.944), Preact 1.015 (1.043). The cuts are about 1.2 s of 464 s and 1.0 s of 716 s of worker CPU, below this container's 7-10% spread. Pass counts equal on every side.

## Investigated and left

- **Realm namespace helper** (`packages/vitest/src/node/realm.ts`): 4.2 s inclusive on Element Web, of which 2.4 s is `new ModuleWrap` (compiling the helper module). In isolation, a repeated (source, identifier) pair makes V8's `CompilationCacheTable::LookupScript` slower with every realm (20 -> 97-117 us per helper after 70-80 realms; unique identifiers stay at 12-18 us; `ns5.mjs`). Real runs don't show it: `LookupScript` was 23 of 246k perf samples on Element Web. `cachedData` and unique identifiers gave no measurable gain without that growth. The getter is lazy, so one helper can't link several modules. Vitest's own `new ModuleWrap` costs 33.5 s on Element Web (4.6% of worker CPU); that is Vitest's and Node's, recorded, not filed (no vitest-dev issues).
- **Style and layout flush** (`readLayoutBox`, `layoutGenerationOf`, `styloComputedStyleFor`): the time is Stylo's restyle and Taffy, already incremental (docs/design/incremental-layout.md). `layoutGenerationOf` runs from `runLayoutCheck` at each microtask checkpoint while ResizeObservers exist (1.6 s inclusive on base-ui-solid); that design is recorded and moving it to the frame changes observer timing.
- **`_setInlineStyleProperty`** (1.8 s): 0.58 s is Stylo parsing the value (`parse_value_into`), the rest version and dirty bookkeeping. No repeated work found.
- **`dispatchAlongPath`, `dispatchFromTarget`, `Event`** (2.3 s): listener invocation and path building; `Event`'s own `isTrusted` accessor costs 0.19 s ([LegacyUnforgeable], must stay own).
- **`styloBindingFor`, `documentSheetCaps`, `computedStyleFor`, `layoutBindingFor`** (0.5-0.7 s each): version checks and WeakMap lookups that already short-circuit; self time is interpreter cost in each fresh realm (t829's warm-runtime study: about 7%).
- **`isCancellationListener`** (`getCallSites` per `once` AbortSignal listener): 0.22 s on Element Web.
- **`releasePool`** (0.63 s on Element Web): the memory-pressure GC hint, a deliberate memory trade.

## Scripts

`ns*.mjs` (namespace helper microbenchmarks), `rounds.sh` (interleaved base/head/aa driver over two installs), t829's `nd-self.mjs`, plus `ticks.mjs` (self time by source line), `below.mjs` (inclusive time below a frame), `lineincl.mjs` (ticks on given lines).
