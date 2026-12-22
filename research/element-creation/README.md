# Element creation and React expandos (t857)

Measured on native-dom `be9a13d` (release binding md5 `0fe7f0f801d001f33202de7e153d12e0`, 19.4 MB), Node 22.24.0, a 4-core cloud VM. Wall timings on this VM vary by ±40% between runs, so small effects are measured as instruction counts (`valgrind --tool=cachegrind --cache-sim=no`, `node --single-threaded`). The per-element figure is (count at N - count at 0) / elements.

## Baseline (t729's microbenchmarks, `scripts/per-op.mjs`)

Three interleaved runs, µs per op:

| op | native-dom | happy-dom 21.0.4 |
| --- | --- | --- |
| createElement div | 1.40 2.04 1.70 | 1.26 1.05 1.23 |
| createElementNS svg path | 2.80 2.99 2.90 | 0.80 0.92 1.30 |
| appendChild bare div | 1.34 1.37 1.42 | 0.56 0.74 0.70 |
| appendChild div with 4 attributes | 3.35 3.50 3.46 | 0.95 1.09 0.81 |
| appendChild div with style | 4.28 4.42 4.74 | 1.91 0.84 2.50 |

The gap remains, but mostly in the benchmark's shape. Each op runs over 20,000 elements created before the loop, so a wrapper sweep (every 4096 wrappers) finds them detached and alone. `#holdAlone` gives each one a `WeakRef` and a `FinalizationRegistry` entry with an unregister token, and the insertion dissolves it again (`_dissolveWrapperGroup` unregisters). Self time in CPU profiles (`scripts/ce-prof.mjs`, `scripts/app-prof.mjs`): `#holdAlone` 41% of a createElement loop and 28% of the bare appendChild loop. GC adds another 12-25%.

In plain V8 (`scripts/fr.mjs`, `scripts/fr2.mjs`), with a macrotask between batches of 4096: an object alone 0.03-0.05 µs, plus a `WeakRef` 0.12-0.14 µs, plus `register` without a token 0.16-0.22 µs, with a token 0.53-0.59 µs. Without breaks, in one synchronous job, a `WeakRef` alone costs 0.87 µs, because V8 keeps each new `WeakRef`'s target in a set until the job ends.

## Real suites

tldraw-ui, one profiled run (`data/tldraw-ui-be9a13d-owncost.json`, `data/tldraw-ui-be9a13d.folded.gz`; monitor-native-dom 4544c97): domCpu 16.61 s. The sweep path is small there: `_sweepDetachedWrappers` 97 ms inclusive, `#holdAlone` 6 ms, `_dissolveWrapperGroup` 8 ms. React appends an element soon after creating it.

Per-element costs in tldraw-ui (inclusive / self):

- `#createHTMLElement` 1,097 / 510 ms (self is mostly the napi `createElement`, 0.31-0.37 µs per call in `scripts/napi-ce.mjs`); `_wrapCreatedHTMLElement` 569 ms, of which wrapper constructors 350 ms and `#remember` 184 ms.
- `appendPendingElementInit` 1,463 / 634 ms (self is the napi `setAttribute` and `appendChildWith*` calls); `materializePendingStyle` 767 ms of it.
- `#setAttributeObserved` 1,357 / 808 ms (self includes the napi `setAttribute`).
- `#appendChild` 2,838 / 449 ms; `#finishInsertion` 468 ms, `#assertInsertable` 241 ms.
- `releasePendingElementInit` 71 ms.

No single runtime function holds a large share of JavaScript that isn't a napi call.

## React expandos (P4c)

`scripts/mixed-expando.mjs` (t729's mixed.mjs plus `__reactFiber$`/`__reactProps$` on each element), instructions per element:

| loop | without | with | change |
| --- | --- | --- | --- |
| one tag | 31,438 | 32,175 | +2.3% |
| mixed tags | 47,502 | 48,292 | +1.7% |

t729's 1.44x doesn't reproduce at `be9a13d`.

## Changes tried

- Seeding `commandfor` and `popovertarget` among the common attribute names (t731 #3): a button click makes one native `hasAttribute` call instead of two (`scripts/click-count.mjs`; `commandfor`'s Bloom bit collides with `class` or `type` on that button). Instructions per click (`scripts/click-ic.mjs`): base 34,865 and 35,005, head 33,548 and 32,903, so −4.9%, outside the A/A spread. Kept.
- `releasePendingElementInit` with fresh arrays instead of `length = 0`: 160 → 90 ns per release in isolation (`scripts/len0.mjs`). Per element (create, 4 attributes, append; `scripts/append4-ic.mjs`), base 51,348, 50,364 and 50,564 instructions, head 50,217, 49,884 and 50,393: a median difference of 347 instructions (0.7%), inside base's spread of 984. Dropped.
