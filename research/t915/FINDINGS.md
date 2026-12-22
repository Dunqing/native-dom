# t915: n8n CPU and memory profile under native-dom

Negative: no lead passes the bar (3% of n8n's wall time or 5% of its peak PSS). Even removing all of native-dom's own cost would save about 3.8% of the run's wall time, and the largest single item is about 0.7%. At the peak, native-dom holds about 2% of PSS: memory goes to the test files' JS heaps and Vitest's main process.

## Setup

- native-dom main `2d317fd` (2026-12-22), release binding built by monitor's `scripts/build-native-dom.sh` (19,416,544 bytes, md5 `09eb9b39…`, no overflow-check strings; the harness's release check passed), installed with `bench:real:install --tarballs`.
- monitor-native-dom `5677dfb`, n8n `0aa1436b` (editor-ui, Vitest 5.0.1), n8n's own config: Vitest's default `forks` pool with isolation, so each of the 1649 files gets a new worker process. 4 vCPU / 16 GB container.
- Node 24.24.0 (`/opt/node24`; the container's default is 22, and no Node 26 is installed). Forks need no particular Node version; vm pools (realmPool) need 24.9+. Monitor's CI runs Node 26.15.
- The container's `NODE_OPTIONS` (`--use-openssl-ca --max-old-space-size=8192`) are kept in every run except the first pass of parts 4, 10 and 11 (see Gotchas).

## Whole run (one timed run, `data/full`)

| wall | CPU (user+sys) | busy cores | peak PSS | passed |
| ---- | -------------- | ---------- | -------- | ------ |
| 2367 s | 7536 s (6483 + 1053) | 3.18 | 6553 MB | 27607/27802 |

Vitest's phases summed over files: import 3744 s, tests 1247 s, setup files 840 s, transform 752 s, environment 210 s (native-dom `setup()` 28.8 s, populate 7.2 s). The 12 parts run one after another (`data/timed`, used to pick the profiled parts) add up to 2558 s wall and 7582 CPU-s: each part transforms the module graph again.

Monitor's CI (Node 26.15, summed parts) for comparison: run #38 on `be9a13d`, forks native-dom 1988 s vs happy-dom 2308 s; realmPool 1423 s.

## Parts profiled and why

Parts 6, 8 and 4 of 12 (`--shard=k/12`), chosen from the timed pass (`data/timed/table.json`):

- part 6: the median part (208 s wall, typical import/setup/test mix),
- part 8: the most tests (2791) and a heavier test phase (115 s),
- part 4: the largest test phase (167 s) and the largest peak PSS among the parts (4.4-4.6 GB).

Each was run once timed and once with `--own-cost --save-profiles` (`--cpu-prof` on every worker). `scripts/analyze-prof.mjs` breaks the profiles down with the harness's rules (a sample counts for its nearest userland frame; setup window from `setupBaseEnvironment` to the first runner frame).

## native-dom's own CPU

Per profiled part (`data/prof/analysis-part*-native-dom.json`), seconds of worker CPU:

| part | worker CPU | native-dom in setup window | native-dom DOM CPU (nearest frame) | of which own JS | native code and builtins | on stack (incl. callbacks) | own share of worker CPU |
| ---- | ---------- | -------------------------- | ---------------------------------- | --------------- | ------------------------ | -------------------------- | ----------------------- |
| 6 | 570.3 | 10.5 | 11.2 | 10.5 | 0.72 | 12.3 | 3.8% |
| 8 | 540.5 | 9.1 | 17.8 | 17.0 | 0.79 | 19.2 | 5.0% |
| 4 | 536.2 | 9.0 | 20.9 | 20.0 | 0.88 | 22.4 | 5.6% |

The V8 profiler doesn't show the napi callbacks as frames of their own, so "own JS" includes the Rust the JS calls. In the Nuxt UI and Ariakit native profiles (diagnostics.md), Rust was 1-3% of worker CPU.

Whole run, extrapolated: the setup window is about 9.5 s per part, 115 s in all (the timed environment sum over the parts is 123 s). DOM CPU tracks the test phase at 0.124-0.155 s per second of tests, times 1247 s of tests: 155-193 s. Own cost is about 283 s (270-308) of 7536 CPU-s, **3.8% (3.6-4.1%)**. With 3.18 busy cores that's 89 s (85-97) of 2367 s wall, **3.8%**. That is the ceiling: what native-dom would save if it cost nothing.

Where the time goes (part 6; parts 4 and 8 rank the same):

- Setup window, per file about 77 ms of CPU with native-dom nearest: `vm.Script` reading the runtime's code cache 32 ms (4.4 s per part, about 53 s in the whole run: 0.7% of CPU), the bundle's top-level evaluation ~8 ms, `Window` construction, `setup()` and global population ~17 ms (whole run: `setup()` 28.8 s). The code cache exists since b4a109c (performance.md, "Code caching").
- DOM work, called mostly from Vue (5.3 of 11.2 s in part 6), then n8n's code, Vitest, Testing Library, Element Plus and user-event. Entry points by inclusive time: `insertBefore` 1.6 s, `createElement` 0.8 s, `setAttribute` 0.7 s, style property get/set 1.1 s, `appendChild` 0.4 s, `addEventListener` 0.3 s, `className` 0.3 s, `removeChild`, `dispatchEvent`, `setTimeout`/`clearTimeout` 0.2-0.3 s each. Self-time leaders: `#setAttribute`, `_setInlineStyleProperty`, `styloComputedStyleFor`, `#insertBefore`, `#createHTMLElement`, `ensurePreInsertionValidity` (0.2-1.2 s each per part). Each is under 0.3% of the run.
- Not native-dom: Vitest's own frames are 40-50% of worker CPU (226-283 s per part). That's the per-file module graph: `_runInlinedModule`, ESM compile, `vm.Script`, fs and package.json lookups. Then Vue 39-64 s, GC 30-33 s, Vite/Rolldown 17-21 s, n8n's packages, zod, aria-query.

## Comparison with happy-dom and jsdom (part 6)

Interleaved, 3 rounds with the order rotated, same tests (`--known-failures-for` all three; `data/ab`), medians:

| DOM | wall | CPU (user+sys) | peak PSS | environment | worker RSS p50 | worker heap p50 |
| --- | ---- | -------------- | -------- | ----------- | -------------- | --------------- |
| native-dom | 197.4 s (184.7-203.6) | 585 s | 3155 MB | 10.0 s | 423 MB | 242 MB |
| happy-dom | 215.3 s (205.4-215.7) | 640 s | 3291 MB | 47.7 s | 423 MB | 250 MB |
| jsdom | 209.6 s (208.6-210.7) | 627 s | 3195 MB | 57.8 s | 427 MB | 255 MB |

Own cost on part 6 (environment median plus the profiled DOM CPU): native-dom 21 s, happy-dom 66 s (47.7 + 18.7), jsdom 83 s (57.8 + 25.0), 3.1x and 3.9x lower. One sequential set (native-dom first) had made native-dom look 8% slower than happy-dom, with all of Vitest's module-loading frames uniformly 12-19% slower. That was drift between runs. Loading native-dom starts no threads (`scripts/threads.mjs`: the same `MainThread` + 4 `V8Worker` before and after a Window and a style read).

## Peak PSS and what holds it

At the whole run's peak (summed RSS 6.9 GB, harness PSS 6553 MB; `data/full/mem-full.summary.json`):

- Vitest's main process: 1.34 GB RSS, 860 MB of it JS heap (Vite's module graph and transforms; up to 2.07 GB RSS during the run),
- 4 workers: 5.58 GB RSS, 4.66 GB of it JS heap. Only 627 MB is outside the heap, Node itself included. The largest worker reached 2.45 GB of heap.

The peak is a few heavy test files' heaps running at once. `WorkflowSettings.test.ts` needs more than 2.2 GB of heap on every DOM: with V8's default limit it ran out of heap after 111-113 of 122 tests on native-dom, 94 on jsdom and 72 on happy-dom (`data/ws`). A median worker is 423 MB RSS and 242 MB heap under native-dom, about the same as happy-dom and jsdom.

native-dom's fixed cost per process is +26-33 MB RSS (+4 MB heap) for the import and a first Window (`scripts/footprint.mjs`). Most of it is the binding's file pages, which PSS shares between processes. Four workers at the peak hold at most about 130 MB, 2% of the peak.

## Leads below the bar (no task proposed)

- Runtime code-cache load per worker (`vm.Script` with `cachedData`), about 32 ms per file: 53 s CPU, about 0.7% of wall. It's already cached. Only an isolate snapshot or realm mode (one load per worker) would remove it.
- `setup()` and global population: 28.8 s in the whole run, 0.4%.
- Node's undici loads lazily in each file under native-dom (`__require` undici + `compileForInternalLoader`, ~1.9 s per part, ~0.3%). It's absent under happy-dom, which has its own fetch. App modules that touch Node's `fetch`/`Request`/`Headers` trigger it.
- Tree mutation path (`insertBefore`, pre-insertion validity, `#finishInsertion`): ~2 s per part, ~0.3%.
- Inline style writes and computed style reads (`_setInlineStyleProperty`, `styloComputedStyleFor`): 1.3-2 s per part, ~0.3%.

The large cost in n8n under forks is Vitest rebuilding the module graph in every per-file process: 40-50% of worker CPU, and the same under every DOM. native-dom's realmPool already addresses it (CI: 1423 s vs 1988 s forks). n8n's own config doesn't opt in.

## Gotchas

- `--env=NODE_OPTIONS=…` replaces the container's `NODE_OPTIONS`, so workers lose `--max-old-space-size=8192` and fall back to V8's default (2240 MB on Node 24 here). Part 11 then fails with a worker SIGABRT (`WorkflowSettings.test.ts`, heap out of memory on every DOM), and part 4 ran 11% slower (243 vs 219 s; part 10 didn't). Append to `$NODE_OPTIONS` instead. The harness's own `--own-cost` keeps it.
- `v8.getHeapCodeStatistics()` walks the heap. Sampled every 500 ms in every process, it made Vite's transforms in Vitest's main process 4x slower (parts 3-6 of the first pass, discarded).
- Sequential DOM comparisons drift about 10% on this machine. Compare DOMs interleaved.
- t520a's data branch (`wip/perf-2-t520a-s3`, n8n own cost on 2ea2d75) no longer exists on the remote, so that number isn't recoverable.
- Without recorded durations a whole run starts with the largest files (about 20 files a minute for the first 15 minutes, 45 later).
