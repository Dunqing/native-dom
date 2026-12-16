# t778: realm setup on Node 22, 24 and 26, and worker-constant setup shared across realms

Two parts (t780 was merged into t778 on 2026-12-16):

1. Why the runtime factory is slower on Node 24 and 26 (t730's option 4). Investigation only: nothing for it lands on `main`.
2. Worker-constant per-realm work moved into the realm-shared data (t730's option 2). Landed on `main`; this file holds its measurements.

## Setup

- Part 1's scripts and data are in `factory-node/`, part 2's in `shared-constants/`; paths below are relative to those.
- native-dom `269aea4` (base) and the part 2 change on top of it. Sides built with `screen:side` (release binding with `alloc-counter`, 19.1 MB) in `/home/user/side-base` and `/home/user/side-head`.
- Node 22.23.5 (V8 12.4.254.21), 24.24.0 (V8 13.6.233.17), 26.15.0 (V8 14.6.202.34), official linux-x64 builds.
- Linux x64 Firecracker VM, 4 vCPU. Run-to-run noise of one process's median is about ±15%, so every comparison below alternates versions or sides within each round and reports the median of the rounds.

## Part 1: the Node 24/26 factory slowdown

### Size of the gap

| Setting | Node 22.23.5 | Node 24.24.0 | Node 26.15.0 | Source |
| --- | --- | --- | --- | --- |
| Vitest fixture, per-file `environmentLoad` (realmPool, 3 workers, 120 one-test files) | 14.03 ms | 18.74 ms | 19.41 ms | `data/vitest-fixture-269aea4.jsonl`, 5 rounds |
| same run, `setupVM` in the worker | 11.5-11.8 ms | 15.9-17.8 ms | 14.9-16.8 ms | `data/vitest-fixture-split-269aea4.jsonl`, 4 rounds |
| same run, runtime factory in the worker | 5.9-6.2 ms | 8.5-9.6 ms | 7.9-9.6 ms | same |
| Standalone factory (`factory-bench.mjs`: realm-mode context, shared data, one process) | 4.0-5.3 ms | 5.4-7.4 ms | 5.9-6.2 ms | `data/interleaved-269aea4.jsonl` and below |

- In Vitest's workers the factory is 1.35-1.55x slower on 24 and 26, as t730 found on 24.22.3 (7.9 against 5.0 ms). `environmentLoad` grows by 4.7 and 5.4 ms per file, mostly from `setupVM`.
- Standalone, the same factory is only 1.15-1.3x slower: in 4 alternating pairs on 22 and 24 its median was 4.0-4.7 against 5.4-6.0 ms.

### Where the time goes

CPU profiles at 50 µs (standalone, 2 × 220 factories per version) and 100 µs (Vitest workers), self time per factory call:

| Function | Standalone 22 / 24 / 26 | Vitest workers 22 / 24 / 26 |
| --- | --- | --- |
| factory top level (class definitions, top-level `defineProperty`) | 2.90 / 3.60 / 3.87 ms | 3.35 / 5.42 / 4.54 ms |
| `defineStyleAttributes` | 0.43 / 0.69 / 0.73 ms | 0.52 / 1.83 / 2.60 ms |
| `defineEventHandlerAttributes` | 0.44 / 0.59 / 0.58 ms | 0.40 / 0.59 / 0.51 ms |
| `beginPrototypeSetup` | 0.15 / 0.20 / 0.22 ms | 0.24 (24) / 0.26 (26) |

`data/standalone-selfprof-n*.txt`, `data/vitest-selfprof-n*.txt`. The Vitest profiles divide by 40 files per worker, so their per-call figures are approximate. Node 22's worker profile came from 5 profiles over 3 runs, since workers that the pool stops write none.

### What V8 does slower

Microbenchmarks run each case in a new vm context per iteration, as a realm runs the runtime script (`micro*.mjs`; medians of 3 interleaved rounds).

- **Class definition, about 2x per class.** 1,600 empty classes take 0.47 ms on Node 22, 1.05 on 24 and 0.78 on 26; 400 classes with 6 methods and 6 accessors in a chain, 0.92 / 1.65 / 1.76 ms. The excess scales with the class count, so it is per class, not per context. It holds with `--jitless` (0.73 / 0.98 / 0.85 ms for the empty classes) and with one reused context, so it is in V8's C++ runtime, not in generated code. Every class feature tested costs more: methods, accessors, instance and static fields, static blocks, private fields and methods (`data/micro-class-1.jsonl`). The bundle has 383 classes, 746 private fields, 367 private methods, 101 static fields and 25 static blocks.
- **`defineProperty` of accessors, 1.2-1.6x.** 400 prototypes × 20 accessors: 4.43 / 5.86 / 7.05 ms on fast-mode prototypes, 3.63 / 4.31 / 5.78 ms after `beginPrototypeSetup`'s dictionary switch. The switch still saves 18-26% on every version, so there is no per-version choice to make for it.
- **Closures and object literals, up to 1.6x on 26.** 1,600 closures 0.11 / 0.16 / 0.21 ms; 1,600 descriptor objects 0.13 / 0.21 / 0.26 ms (`data/micro-scale-1.jsonl`). A second run put 22 and 24 within noise (`micro-scale-2.jsonl`).
- **Stacks.** Without `perf` (not installable, `perf_event_paranoid` 2) and with `--prof-process` unable to resolve the official binaries, `gdbsample.sh` sampled the main thread 80 times per version while defining classes. Node 24's samples under `Runtime_DefineClass` include `LookupIterator::InternalUpdateProtector` and `Factory::NewJSDispatchHandle` (the leaptiering dispatch table entry each new closure gets in V8 13), which Node 22's don't. 80 samples are too few to size them.
- **Not protector invalidation.** `--trace-protector-invalidation` shows `ArrayBufferDetaching` (and on 24 `TypedArrayLengthLookupChain`) invalidated once per process, not per realm.

### Ruled out

| Candidate | Result |
| --- | --- |
| V8 tiers, standalone: `--no-lazy-feedback-allocation`, `--no-sparkplug`, `--no-maglev`, `--always-sparkplug` | Gap stays (`data/flags-269aea4.jsonl`) |
| V8 tiers in the Vitest workers: `--no-maglev`, `--no-sparkplug`, `--no-flush-bytecode`, `--single-threaded-gc`, `--no-lazy-feedback-allocation` | Gap stays; factory 5.3-6.7 / 7.4-9.8 / 6.8-9.2 ms (`data/vitest-flags-269aea4.jsonl`) |
| GC | Over 300 runs of 1,600 classes, scavenges took 193 ms on 22 and 149 on 24 and 26 |
| Young generation size (`--max-semi-space-size=64`) | No change |
| A live heap like a Vitest worker's (150 MB ballast) | 5.29 / 6.04 / 5.76 ms against 5.29 / 7.47 / 6.17 without (`data/ballast-269aea4.jsonl`) |
| 3 concurrent processes on 4 vCPU | All versions slower alike: 7.34 / 8.15 / 8.59 ms (`data/parallel3-269aea4.jsonl`) |
| A full GC before every realm | All versions slower alike: 6.87 / 7.23 / 7.53 ms (`data/gcevery-269aea4.jsonl`) |
| Script from V8's code cache, as realm mode compiles it | 5.04 / 7.16 / 6.05 against 5.10 / 6.17 / 5.96 ms from source (`data/codecache-269aea4.jsonl`) |
| The shared CSS table's strings not internalized (`JSON.parse` leaves long values uninternalized) | Internalizing them in the worker's cache changed nothing: factory 6.07 / 8.77 / 8.86 against 5.63 / 8.35 / 8.40 ms (`data/vitest-intern-269aea4.jsonl`) |

### Conclusion

- V8 12.4 to 13.6 and 14.6 made creating classes, closures and accessor properties slower in its runtime, by about 2x per class and 1.2-1.6x per `defineProperty`. The factory does all three, about 380 classes and 7,900 prototype keys per realm, so its whole top level slows down. No V8 flag changes it, and the dictionary-mode switch is still the faster choice on every version.
- Vitest's workers amplify it: 1.45x there against 1.2x standalone, with `defineStyleAttributes` 3.5x on 24 and 5x on 26 against 1.6x standalone. The difference was not found. Not explained by the live heap, concurrency, full GCs, code cache, string internalization or tiers.

### Proposed tasks (not landed)

1. **Find what Vitest's worker adds** (estimate 2-3 h). Run `factory-bench.mjs` inside a realmPool fork with Vitest's module runner and execArgv loaded, then remove one at a time until the 24/26 excess of `defineStyleAttributes` drops to the standalone 1.6x. Gain: unknown until found, at most the 2.3-3.4 ms per file between the Vitest and standalone factory figures on 24/26. Risk: none (investigation).
2. **Report the class definition regression to V8** (estimate 1-2 h). The reduction is ready: `micro-scale.mjs`, 1,600 empty classes, 0.47 ms on V8 12.4 against 1.05 ms on 13.6. Gain: none for native-dom until V8 changes it.
3. **Do less per realm.** The only lever native-dom has, and it helps every Node version. Part 2 does what is worker-constant. Fewer classes or accessors per realm means lazy installs, rejected in t617.

## Part 2: worker-constant setup shared across realms

### What each realm did again

`setupVM` profile, Node 22.23.5, 320 realms in one process, 50 µs (`shared-constants/data/setupvm-incl-n22-269aea4.txt`), inclusive per realm: `setupVM` 12.57 ms, factory 7.09, `new Window` 3.00, `installWindowGlobals` 1.40. Worker-constant parts:

| Work | Per realm | Change |
| --- | --- | --- |
| `platformBinary`: `require.resolve`, `existsSync`, a read of `/usr/bin/ldd`, a second `createRequire` | 0.33 ms | Path kept in the realm-shared data |
| First window's tag scan: `isInterfaceClass` over 175 names | 0.39 ms (of `installInterfaceTags` 0.60) | Passing names kept in the realm-shared data; a later realm checks only `typeof value === "function"` |
| `windowProtoMetadata`: walk of `Window.prototype`'s chain, cached by prototype, so it missed in every realm | 0.08 ms | One entry for realm windows |

Checks that the shared values hold for every realm (`tagcheck.mjs`, `protocheck.mjs`): all 175 tagged names pass `isInterfaceClass` in a default and a browser-mode realm, and the `Window.prototype` metadata is identical across default, browser-mode, layout-off and repeated realms.

The event-handler and reflected-attribute installers keep their per-realm work: each property's getter and setter are closures of the realm, and the descriptors are already cached per realm.

### Measurements

Per-realm `setupVM` (`realm-bench.mjs`: `environment.setupVM()` with realmPool's option, then teardown, 200 realms per process after 20 warm-up; base and head alternate each round, `ab.sh`):

| Node | Base `269aea4` | Head | Head − base per round (median) | Head lower in |
| --- | --- | --- | --- | --- |
| 22.23.5 | 11.21 ms | 10.26 ms | −0.64 ms | 15 of 20 rounds |
| 24.24.0 | 12.71 ms | 11.60 ms | −1.66 ms | 10 of 12 |
| 26.15.0 | 12.01 ms | 10.73 ms | −0.76 ms | 11 of 12 |

`shared-constants/data/r2/`. A first, shorter run (`data/realm-ab-n*.jsonl`, 8-10 rounds) gave −0.48, −0.10 and −0.41 ms, lower in 8/10, 5/8 and 6/8.

- Screen (`pnpm --filter @native-dom/bench screen`, 3 runs per side): no counter row changed; every row within spread (`shared-constants/data/screen.log`). Its probes set up a worker's environment, outside realm mode, where the change computes what it did before.
- `bench:load` (40 rounds): browser 44.3 → 45.5 ms, node 46.0 → 43.6 ms, p25-p75 about ±4-5 ms: within noise. It times a worker's first setup, which computes the shared values as before.
