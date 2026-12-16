# t694: realmPool against Vitest's isolation-off baseline

## Answer

- **Speed.** realmPool's gap to happy-dom with `isolate: false` is per file. Each file evaluates its setup-file module graph again, and Vitest's loader repeats work for every realm. On TanStack React Query, realmPool takes 1.77x happy-dom off's wall time. On Solid Query and Radix UI it takes 1.12x and 1.06x.
- **Best realm result.** Three Vitest loader fixes plus native-dom's GC hints turned off bring React Query to 1.39x. Nothing measured gets a realm per file to happy-dom off's speed on that suite.
- **Memory.** On React Query, finished realms stay alive for a worker's whole life. graceful-fs, loaded through jest's `expect` by `@testing-library/react-render-stream`, chains each realm's `process.cwd` to the previous one. native-dom's `NATIVE_DOM_REALM_LEFTOVER` warning already names it. Breaking the chain lets realms be freed, but peak PSS only drops with more frequent collections, which cost CPU.
- **`isolate: false`.** native-dom with Vitest's own `--no-isolate` on the forks pool already matches or beats happy-dom off on all three suites (0.94x, 1.03x, 0.95x wall). Every test passes. That mode is available today with `pool: "forks"` and `isolate: false`.
- **Recommendation.** Keep realmPool's realm per file. Don't make realmPool honour `isolate: false` as a shared realm. Propose the loader fixes to Vitest. Treat the GC-hint margin as a separate memory/CPU decision.

## Setup

- **Machine and tools.** Claude Code cloud container: 4 CPUs (Intel Xeon @ 2.30GHz), 15 GiB RAM, Node v22.23.5. Harness: monitor-native-dom `c0d90cd`.
- **native-dom.** main `9624deb` plus env-gated prototypes that are off by default: `efc8e2f` for round set 1, `0911225` for sets 2 and 3, both on `wip/perf-2-t694`. The binding is a release build (19,130,136 bytes, stylo and layout) and the harness checked it.
- **Suites.** TanStack Query `635aad6` (Vitest 5.0.5) and Radix UI `0c576f6` (Vitest 5.1.2), with happy-dom 20.9.0.
- **Workers.** 3 on every side: Vitest's default on 4 CPUs, which realmPool's implicit limit doesn't lower here.
- **Sides.** Each side is one harness invocation, run as the Benchmark workflow runs it (`src/benchmark.ts` `suiteSides`: `--no-cache`, a per-side fs module cache, the benchmark reporter, the same known failures):
  - `realm`: native-dom on realmPool, via `ND_COMPARE_POOL=realm`.
  - `project`: native-dom on the project's pool (forks, isolated).
  - `happy-off`: happy-dom with `--no-isolate`.
  - `native-off`: native-dom with `--no-isolate`, without `@native-dom/vitest/reset`, as happy-off runs without a reset.
- **Rounds.** 3 interleaved rounds per suite, with the side order rotated each round. Tables give medians. CPU is user+sys of the whole invocation, harness included.
- **t693.** It hadn't landed when this was measured (main `b2740c2`). Its per-project isolate fix targets multi-project configs; these suites each run one project, so it shouldn't change them (not re-measured).
- **Scripts and raw data.** Under `research/t694/` on `wip/perf-2-t694`.
- **Noise.** realm's React Query median was 4.38, 4.57 and 4.24 s across the three round sets, so differences under about 8% between sets are noise. Within a set, the first round of a suite often ran slow (happy-off React Query 3.04 s against 2.46-2.47 s), so medians are used.

## The gap

Round set 1 (`efc8e2f`, `data/summary-main.txt`). All 54 runs passed the same tests per suite.

| Suite                   | Side       | Wall s | CPU s | Peak PSS MB | Wall / happy-off |
| ----------------------- | ---------- | -----: | ----: | ----------: | ---------------: |
| React Query, 447 tests  | realm      |   4.38 |  13.8 |        1034 |             1.77 |
|                         | happy-off  |   2.47 |   7.2 |         624 |             1.00 |
|                         | native-off |   2.33 |   6.6 |         636 |             0.94 |
|                         | project    |   7.98 |  26.1 |         630 |             3.23 |
| Solid Query, 259 tests  | realm      |   2.01 |   5.4 |         612 |             1.12 |
|                         | happy-off  |   1.80 |   4.5 |         546 |             1.00 |
|                         | native-off |   1.85 |   4.5 |         521 |             1.03 |
|                         | project    |   2.93 |   8.3 |         443 |             1.63 |
| Radix UI, 1162/1204 run | realm      |   9.78 |  21.9 |         771 |             1.06 |
|                         | happy-off  |   9.19 |  16.1 |         699 |             1.00 |
|                         | native-off |   8.73 |  14.3 |         727 |             0.95 |
|                         | project    |  13.48 |  38.9 |         548 |             1.47 |

Monitor run #22 (Actions 49684497892, native-dom `6e686c6586`) measured realm against happy-dom off at 2.08x, 1.27x and 1.14x wall. The ranking matches. The gap is larger there.

Radix's wall is dominated by its tests (15.5 s summed in every mode). realm still uses 36% more CPU than happy-dom off there, but that hardly shows in wall time.

## Where realmPool's time goes

CPU profiles of the 3 realm workers on React Query (`research/t694/scripts/cpu-prof-preload.cjs`; Vitest stops forks with SIGTERM, which skips `--cpu-prof`'s write). Busy time was 12.6 s against 5.8 s for happy-dom off's workers (`data/profiles/`). Inclusive time:

| Item                                                                 |  Realm | Share |
| -------------------------------------------------------------------- | -----: | ----: |
| CommonJS `require` in Vitest's vm executor, module bodies included   | 4.49 s | 35.7% |
| ... of which `require.resolve`                                       | 1.40 s | 11.1% |
| ... of which Node's `trySelf` walk for a `package.json` (stat calls) | 0.78 s |  6.2% |
| ... of which `new vm.Script` (once per worker and file)              | 0.72 s |  5.7% |
| ... of which code-cache `store`                                      | 0.28 s |  2.2% |
| ES module `fetchModule` (reads the fs module cache file again)       | 1.05 s |  8.4% |
| Garbage collector                                                    | 2.36 s | 18.8% |
| native-dom `setupVM`                                                 | 0.51 s |  4.0% |

Vitest's summed setup phase was 5.4 s on realm against 1.5 s on happy-dom off. React Query's `test-setup.ts` imports `@testing-library/react` (react-dom), jest-dom and `@testing-library/react-render-stream`. The last one imports jsdom and jest's `expect`. Under realmPool every file evaluates this graph again. Isolation off evaluates it once per worker.

Vitest 5.0.5 already shares compiled CommonJS scripts across a worker's realms (`cjsScriptCache`), so sharing compiled code is done. What it still repeats per realm:

- `require.resolve`. The executor calls it with options, which skips Node's `relativeResolveCache`. Every call then runs `trySelf`, which stats `package.json` up the directory tree.
- `codeCache.store` on a cached script. It wraps the source into a new string and compares it with the stored one, which flattens and copies the module text.
- The fs-cache read of every inlined module. This was known from `wip/perf-2-realm-workers` `72f35ae`.

## Memory

A sampler preload (`scripts/heap-preload.cjs`, `data/heap/`) reads each fork's RSS, V8 heap and `number_of_native_contexts` every 50 ms:

| React Query, one run per row                    | Max RSS per fork MB | Max used heap MB | Max contexts |
| ----------------------------------------------- | ------------------: | ---------------: | -----------: |
| happy-off                                       |             163-172 |            79-87 |            1 |
| realm                                           |             303-328 |          183-210 |            9 |
| realm, a full GC after every file, chain broken |             249-259 |          140-146 |          5-6 |

On React Query the context count only rises (2 to 9 per worker), even with `gc()` forced every 500 ms. Finished realms are retained, not waiting for a GC.

The leftover detector reports the cause in the run's output. 21 files replace `process.cwd` and 3 more replace `process.cwd`, `fs.close` and `fs.closeSync`. The profile traces graceful-fs to jest-message-util, then jest's `expect`, then `@testing-library/react-render-stream`. graceful-fs guards its `fs` patch with a global symbol, but `polyfills.js` wraps `process.cwd` and `process.chdir` on every evaluation. Each wrapper closes over the previous realm's function. Radix UI doesn't load it, and its realms are freed: its context count falls back to 2 after each GC.

A research-only preload (`scripts/pin-cwd-preload.cjs`) traps those two assignments so no chain forms, and all 447 tests still pass. Round set 3 (`0911225`, `data/summary-pin.txt`):

| React Query                | Wall s | CPU s | Peak PSS MB |
| -------------------------- | -----: | ----: | ----------: |
| realm                      |   4.24 |  13.8 |        1007 |
| chain broken               |   4.29 |  13.6 |         996 |
| chain broken, 32 MB margin |   4.32 |  14.0 |         909 |
| chain broken, 16 MB margin |   4.32 |  14.0 |         846 |
| 16 MB margin, chain intact |   4.49 |  15.0 |         957 |

With the chain broken, realms are freed, but only at the managed fork's synchronous GC. That GC runs after 64 MB of heap growth, and a React Query worker runs about 8 DOM files, so the default margin frees too late to lower the peak. A full GC after every file (two single runs: 819 and 823 MB, 4.60-5.02 s) shows the floor of a realm per file on this suite: about 820 MB against about 600 MB for happy-dom off. Each worker still holds the running realm, a finished one or two that V8 hasn't released yet (the `URL`/`Blob` subclass delay in `realm-mode.md`'s known gaps), and Vitest's per-worker caches.

## Ideas, measured

Round set 2 (`0911225`, `data/summary-margin.txt`) gives the margin rows and "best". The loader and hints-off rows are from round set 1. On Solid Query realm's own runs spanned 1.71-2.92 s, so its differences under about 15% are noise.

| Idea                                                                                        | React Query                                                  | Radix UI                                                  | Solid Query       | Risk                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest loader: worker-wide resolve cache, no `store` on a cached script, shared module text | wall -7% (4.38 to 4.07), CPU -7%, PSS -2%                    | wall -2%, CPU -3%, PSS -4%                                | wall -2%, PSS -6% | Lives in Vitest, so native-dom can't ship it. A resolve cache must be dropped when files or `package.json` change in watch mode, as Node's own cache is never dropped.                                                                                                                                      |
| GC hints off (`T694_REALM_GC=off`)                                                          | wall -13%, CPU -15%, PSS +8%                                 | wall -4%, PSS +41%                                        | within noise      | Gives up the hints' memory savings (`realm-mode.md`, "Effect of the hints").                                                                                                                                                                                                                                |
| Both of the above ("best")                                                                  | wall -25% (4.57 to 3.43; 1.39x happy-off), CPU -28%, PSS +5% | wall -4%, CPU -8%, PSS +27%                               | within noise      | As both rows.                                                                                                                                                                                                                                                                                               |
| 32 MB collect margin (default 64)                                                           | wall 0%, PSS -6%                                             | wall 0%, CPU +10%, PSS -11% (690)                         | within noise      | The margin was tuned at `6e686c6` on Umbraco.UI and VueUse: 48 MB ran up to 18 collections a run. Changing it needs those suites and the long ones (Element Web, Directus).                                                                                                                                 |
| 16 MB collect margin                                                                        | wall +6%, CPU +10%, PSS +1%                                  | wall +3%, CPU +15%, PSS -17% (644, under happy-off's 702) | wall -2%, PSS -6% | CPU cost grows with collections. React Query gains nothing while the graceful-fs chain holds its realms.                                                                                                                                                                                                    |
| Share one realm per worker (`isolate: false`)                                               | = native-off: 0.94x happy-off                                | 0.95x                                                     | 1.03x             | Files share modules and the window, which changed passing tests on most real-world suites (`vitest-integration.md`, "Running files in one worker"). Already available as `pool: "forks"` with `isolate: false`.                                                                                             |
| Snapshot or clone a realm after environment and setup                                       | not feasible                                                 |                                                           |                   | V8 has no API to copy a live context. Node's startup snapshot restores a whole process at startup, and its builder resolves only built-in modules: requiring native-core's `.node` or a plain `./other.js` fails with "Cannot find module", and `node:vm` is "not yet fully verified" there (Node 22.23.5). |
| Build the next file's realm ahead of time                                                   | not measured                                                 |                                                           |                   | Realm workers were 97-98% busy (4,150 of 4,254 ms sampled), so a warm-up only moves work at the default worker count.                                                                                                                                                                                       |
| Cut native-dom's per-realm setup                                                            | at most 4% of realm CPU                                      |                                                           |                   | Deferring accessors was measured and rejected before (t617, `realm-mode.md`, "Per-file setup").                                                                                                                                                                                                             |
| Undo graceful-fs's `process.cwd` chain in native-dom                                        | PSS -1% alone, -16% with a 16 MB margin                      |                                                           |                   | It changes what code observes when it assigns `process.cwd`. A generic undo (`1211a96`) was reverted. The user decided on 2026-12-15 that a dependency's problem is documented, not absorbed, and `NATIVE_DOM_REALM_LEFTOVER` already names it.                                                             |

## Recommendation, ranked

1. **Keep realmPool's realm per file, and answer the `isolate: false` question with no.** A shared mode under realmPool would be Vitest's forks pool with `isolate: false`, which users can already select. Measured here, it matches or beats happy-dom off (0.94x, 1.03x, 0.95x wall), and every test passes. The reasons `reuseWorkers` was removed (`9674d95`) still apply to a default: shared module state changes results on most suites. If anything, `docs/migration.md`'s "Reused workers" could cite these numbers.
2. **Propose the three loader fixes to Vitest.** They cut React Query's realm CPU and wall about 7% and help every vm-pool user, with happy-dom and jsdom on `vmForks` included. The text-sharing part is the existing `72f35ae` draft. The resolve cache and the `store` skip are new. Posting needs the user's confirmation of the exact text.
3. **Decide the collect margin separately, on the broader suites.** 32 MB cost no wall time here and saved 6-11% of peak PSS, for about 10% more CPU on Radix. This needs Element Web, Directus, Umbraco.UI, VueUse and base-ui-solid before any change.
4. **Leave graceful-fs to the suite, per the 2026-12-15 decision.** An upstream graceful-fs change, guarding the `process.cwd` patch with the same global symbol as its `fs` patch, would help realmPool, Vitest's vm pools and Jest alike. It is optional and nothing has been filed.
5. **Not worth pursuing:** realm snapshots or clones (not feasible), building realms ahead of time (no idle CPU) and native-dom's per-realm setup (4% at most, already reduced).

On suites whose setup files load a large graph, a realm per file stays slower than isolation off. Even with every lever, React Query stayed at 1.39x happy-dom off's wall, and about 820 MB against about 600 MB at the memory floor. Users who accept shared state already get isolation-off speed by switching the pool.
