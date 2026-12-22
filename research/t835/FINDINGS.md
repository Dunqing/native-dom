# t835: where Vitest's per-file module loading goes, and what a Vitest change removes

## Setup

- Machine: Claude Code cloud container, 4 vCPU, 15 GiB, Node v22.23.5.
- native-dom: main `05113c3`, release binding (19,326,000 bytes, `stylo+layout`, harness check "release"), installed with `bench:real:install --native-dom=<checkout>`.
- Harness: monitor-native-dom `c195320`. Suites at their pins: Element Web `2673d3f7` (its config pins `pool: 'threads'`), VueUse `6680e578` (bench:real `vueuse`, forks), base-ui-solid `7110af2c` and Preact `05d9e9bf` (browser projects through `nativeDomBrowser()`, run on `threads` or `realmPool()` with `ND_COMPARE_POOL`).
- Vitest: every suite runs the fork's build of v5.1.2 (`a718e121`), overlaid on the suite's installed vitest/@vitest/{mocker,utils,spy,pretty-format} (`scripts/overlay.sh`; originals kept as `*.t835-orig`). Element Web was on 5.1.2 already, VueUse and base-ui-solid on 5.1.0, Preact on 5.0.0. Pass counts under the overlay equal t829's on every suite (8297/8475, 925/932, 10169/10644, 1486/1497).
- Instrumentation: Dunqing/vitest `wip/perf-2-t835-instrument` (`5ffc317f`), off unless switched on. A per-file trace of fetches (source: RPC, fs module cache file, warm snapshot, cached flag), inlined-module wrap and compile time, external imports and resolve RPCs; an in-process CPU profiler for realm workers. Fork and thread workers were profiled with `--cpu-prof` (0.5 ms) and the harness's exit preload, whole process or thread. Node's own loader was counted with a `module.registerHooks` preload (`scripts/node-load-count.mjs`, count runs only).
- Classifier: `scripts/prof-steps.mjs`. Each sample's stack is walked from the leaf; the first loader frame (Node ESM/CJS resolve, read, compile, link; Vitest's fetch, read, RPC, runner glue) decides the step, unless a module top-level frame comes first (then it is that module's evaluation, by where the module lives). Samples before a worker's first environment-setup sample are "worker start". Percentages are of busy (non-idle) worker CPU.

## Phase 1: per-step split

ms per file and % of busy worker CPU, one profiled run per side. "default" is each suite's own pool (threads for Element Web, base-ui-solid and Preact here, forks for VueUse). Full tables: `phase1/table-*.md`; per-side data: `phase1/split-*.json`.

| step | EW nd default | EW hd default | EW nd realm | VueUse nd forks | VueUse hd forks | VueUse nd realm | b-u-s nd threads | b-u-s nd realm | Preact nd threads | Preact nd realm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| worker start (Node bootstrap, Vitest runtime) | 264 / 11.7% | 692 / 28.9%* | 46 / 5.0% | 107 / 19.5% | 127 / 16.1% | 2 / 0.7% | 144 / 10.8% | 78 / 10.0% | 115 / 38.5%† | 2 / 1.6% |
| resolve: Node ESM + CJS | 288 / 12.8% | 273 / 11.4% | 25 / 2.7% | 56 / 10.2% | 138 / 17.5% | 4 / 1.9% | 71 / 5.3% | 8 / 1.0% | 7 / 2.3% | 0 / 0.3% |
| resolve: Vitest (RPC) | 12 / 0.5% | 10 / 0.4% | 17 / 1.9% | 5 / 0.9% | 4 / 0.5% | 5 / 2.2% | 7 / 0.5% | 5 / 0.7% | 3 / 0.9% | 2 / 1.6% |
| read (fs module cache, Node load) | 157 / 7.0% | 172 / 7.2% | 42 / 4.6% | 28 / 5.2% | 101 / 12.7% | 4 / 2.0% | 29 / 2.2% | 12 / 1.5% | 7 / 2.3% | 4 / 3.1% |
| fetch: RPC and IPC | 83 / 3.7% | 66 / 2.7% | 25 / 2.8% | 23 / 4.2% | 25 / 3.1% | 7 / 3.4% | 17 / 1.3% | 12 / 1.6% | 7 / 2.4% | 4 / 2.8% |
| compile: Node ESM + CJS | 245 / 10.9% | 244 / 10.2% | 0 | 70 / 12.8% | 151 / 19.2% | 0 | 86 / 6.5% | 0 | 4 / 1.5% | 0 |
| compile: vm (inlined; vm-pool externals) | 153 / 6.8% | 109 / 4.5% | 75 / 8.2% | 33 / 6.1% | 17 / 2.2% | 22 / 10.5% | 55 / 4.1% | 27 / 3.5% | 25 / 8.6% | 11 / 7.6% |
| link | 23 / 1.0% | 25 / 1.1% | 11 / 1.2% | 4 / 0.8% | 16 / 2.0% | 3 / 1.5% | 3 / 0.2% | 3 / 0.4% | 1 / 0.3% | 2 / 1.2% |
| runner glue (request, cached fetch, interop) | 263 / 11.7% | 212 / 8.8% | 63 / 6.8% | 38 / 7.0% | 39 / 4.9% | 15 / 7.1% | 84 / 6.3% | 24 / 3.1% | 23 / 8.0% | 6 / 4.4% |
| evaluate: dependencies | 136 / 6.0% | 92 / 3.8% | 82 / 8.9% | 56 / 10.3% | 35 / 4.5% | 25 / 12.1% | 40 / 3.0% | 26 / 3.4% | 0 | 0 |
| evaluate: Vitest runtime, DOM library, project | 76 / 3.5% | 53 / 2.2% | 71 / 7.8% | 29 / 5.3% | 15 / 2.0% | 26 / 12.4% | 25 / 2.0% | 30 / 4.1% | 22 / 7.6% | 26 / 18.4% |
| **module loading (resolve..evaluate, without worker start)** | **1171 / 52.1%** | **1044 / 43.6%** | **349 / 38.1%** | **305 / 55.9%** | **502 / 63.6%** | **95 / 46.2%** | **339 / 25.4%** | **126 / 16.3%** | **78 / 25.9%** | **49 / 35.2%** |
| environment setup, outside module bodies | 9 / 0.4% | 0 | 9 / 1.0% | 10 / 1.9% | 0 | 8 / 4.1% | – | 9 / 1.2% | 9 / 3.2% | 9 / 6.3% |
| tests | 237 / 10.5% | 188 / 7.8% | 202 / 22.0% | 29 / 5.4% | 37 / 4.6% | 27 / 12.9% | 600 / 45.1% | 411 / 53.1% | 35 / 12.2% | 38 / 27.2% |
| garbage collector | 179 / 8.0% | 156 / 6.5% | 173 / 18.9% | 33 / 6.0% | 50 / 6.3% | 39 / 19.0% | 77 / 5.8% | 91 / 11.8% | 16 / 5.7% | 19 / 13.6% |
| busy worker CPU, s | 1829 | 1948 | 742 | 71 | 102 | 27 | 567 | 330 | 31 | 15 |

\* happy-dom's import happens before Vitest's environment frames are sampled, so its own module loading is in "worker start" there.
† Preact threads ms/file use the run's 105 files; the start window there also holds 29 ms/file the classifier leaves as "other".

What the start window holds (native-dom, isolated workers, ms/file): VueUse forks: Node ESM compile 29, resolve 20, read 19, Vitest runtime evaluation 12; Preact threads: compile 26, resolve 16, read 14, Vitest runtime 10. That is loading Vitest's own runtime into each new worker.

Isolated default pools: loading plus worker start is 64% of busy worker CPU on Element Web, 75% on VueUse forks, 36% on base-ui-solid (where tests dominate), 64% on Preact. Of that, Node's own loader (resolve, read, compile, link of modules Node loads: Vitest itself and the externalized dependencies) is the largest part on Element Web and VueUse, then the module runner's per-import glue, then inlined-module compile.

### Repeats

- Isolated pools repeat everything: every module a file loads was loaded by an earlier file of the run. Inlined modules: 99.9% (Element Web), 97.0% (VueUse), 82.9% (Preact) of loads, by count; Node-loaded modules: 99.7% (Element Web: 2,078 modules, 10.2 MB and 5,696 resolve calls per worker, from 2,907 distinct), 91.1% (VueUse native-dom: 281 per worker; happy-dom: 763, of which 455 are happy-dom's own).
- Realm workers repeat within the worker: 96.2% of inlined loads and 95.9% of external imports on Element Web (811 files, 132 workers), 93.2%/96.7% on VueUse (3 workers). Their compiled scripts are already shared (523,134 `vm.Script` cache hits on Element Web), so what repeats is evaluation, the runner's glue and per-context reads.
- The runner asks for each already-evaluated module again on every import: `fetchModule(url, { cached: true })` calls per file: Element Web realm 2,412 (3.6 per inlined module), base-ui-solid threads 826, VueUse 223. Each answers `{ cache: true }` after Vitest's id, mock and builtin checks.

Counts: `phase1/counts.txt` (Vitest trace; thread traces are partial, as pools terminate threads before the trace's last write, so per-file figures there use whole-run totals).

## Phase 2: prototypes

All in Dunqing/vitest on top of the instrumented v5.1.2 base (instrumentation off in timed runs):

- **P1, Node compile cache for isolated workers** (`wip/perf-2-t835-p1-compile-cache`, `ca8b478c`): backports upstream #12135 (`fbab752f`, in Vitest 5.2 betas, not in 5.1.x): the pool sets `NODE_COMPILE_CACHE` to a per-run directory for isolated forks once a project has at least 10 files per worker. Extended to isolated threads, as a worker thread's `env` option turns Node's compile cache on for that thread (checked on Node 22.23.5).
- **P2, skip the cached fetch** (`wip/perf-2-t835-p2-skip-cached-fetch`, `68eaf8d3`): Vite's runner calls `fetchModule(url, { cached: true })` for every import of an already-evaluated module, and Vitest answers `{ cache: true }` after its id, mock and builtin checks. P2 returns the node directly when the module has `meta`, isn't a mock, the runner is open, the URL has no `_vitest_original` query, no mock registration is pending and no mock is registered for the URL. Applies to every pool.
- **P3, per-run resolution cache for Node-loaded modules** (`wip/perf-2-t835-p3-resolve-cache`, `3832efb0`): a `module.registerHooks` resolve hook, preloaded through the workers' `execArgv`, caches `(parentURL, specifier, conditions, import type) -> (url, format)` in one JSON file under the project's tmpDir (removed when the run closes), shared by the run's isolated forks and threads. Only `file:` results with a known format are kept (a native addon's `require()` resolves with no format; caching it made Node parse the addon as JavaScript in a first build).
- **all** (`wip/perf-2-t835-all`, `4f429b5f`): P1 + P2 + P3.

Rounds: `scripts/rounds.sh`, one harness run per side and round, sides rotated each round, `aa` is the base build again (A/A). Wall time from the harness, tree CPU from `times` over the harness (Vitest's main process and its workers), peak PSS from the harness's sampler. Pass counts equal base on every side and round (`phase2/*/summary.txt`).

### Short suites (median ratio to base of the same round; per-round ratios in `phase2/phase2-short.md`)

| suite, pool | A/A wall (range) | P1 wall / CPU | P2 wall / CPU | P3 wall / CPU | base wall s |
| --- | --- | --- | --- | --- | ---: |
| VueUse, forks, native-dom (3 rounds) | 0.990 (0.892-0.996) | **0.891** / 0.889 | 0.959 / 0.956 | **0.883** / 0.882 | 21.6 |
| VueUse, forks, happy-dom (3) | 0.999 (0.965-1.031) | **0.932** / 0.943 | 0.986 / 0.983 | **0.936** / 0.952 | 26.5 |
| Preact, threads (5) | 1.011 (0.894-1.169) | 0.989 / 1.011 | 0.989 / 0.989 | 1.066 / 1.072 | 8.9 |
| base-ui-solid, threads (2) | 1.002 (0.977-1.026) | 0.959 / 0.957 | 0.971 / 0.965 | 0.956 / 0.948 | 170.4 |
| VueUse, realm (3) | 0.959 (0.898-1.027) | – | 0.997 / 0.981 | – | 9.4 |
| Preact, realm (5) | 0.952 (0.875-0.978) | – | 0.958 / 0.931 | – | 4.5 |

Peak PSS: no side moved outside the A/A spread (VueUse 526-569 MB, base-ui-solid 1434-1481 MB, Preact threads 306-338 MB).

### Element Web (threads, 2 rounds) and the combined build

| suite | A/A wall | P3 wall / CPU | all wall (per round) / CPU | base wall s | peak PSS MB base / aa / P3 / all |
| --- | --- | --- | --- | ---: | --- |
| Element Web, native-dom | 0.985 (0.943, 1.026) | 0.967 (0.937, 0.996) / 0.958 | 0.923 (0.905, 0.941) / 0.915 | 485.0 | 1666 / 1721 / 2456* / 1842 |
| Element Web, happy-dom | – | – | **0.866** (0.899, 0.832) / 0.862 | 531.0 | 1796 / – / – / 1880 |
| VueUse forks, native-dom (3) | see above | – | 0.894 (0.894, 0.913, 0.816) / 0.912 | 20.8 | 522 / – / – / 529 |
| VueUse forks, happy-dom (3) | see above | – | **0.779** (0.779, 0.751, 0.835) / 0.780 | 27.2 | 578 / – / – / 561 |

\* P3's two runs peaked at 1,768 and 3,143 MB; one outlier, not reproduced.

happy-dom/native-dom wall ratio, base -> all: Element Web 1.095 -> 1.024, VueUse 1.306 -> 1.125. The caches help happy-dom more because it loads its own modules through Node in every worker (455 per VueUse worker), which P1 and P3 cut; native-dom loads one code-cached bundle.

## Conclusions

- P1 is upstream #12135 for forks (Vitest 5.2 betas); its VueUse gain (0.891) measures that change, not a new one. The threads extension is new but unproven (Preact 0.989 within noise, base-ui-solid 0.959 over 2 rounds).
- P3 is the strongest new change on forks (VueUse 0.883 native-dom, 0.936 happy-dom), within noise on threads suites (Element Web 0.967, base-ui-solid 0.956, Preact 1.066). Not yet measured on top of #12135, which cuts the same per-worker loader work.
- P2 is within noise everywhere, realm included. Not worth its change to when mock checks run.
- Nothing here reduces realm cost: realm loading is evaluation, per-context glue and GC. t832 (wip/perf-2-t832-research ecf0bcd) measured per-realm module creation on Element Web: about 1,290 node_modules ES modules per file at 28 µs, lodash-es 641 of them; fewer modules (optimizer include) gave 0.896.
- Caveats: VueUse round 1 overlapped a nice'd 1.5-minute build of the `all` side; Element Web has 2 rounds per side; thread traces are partial.

## P3 on current upstream main

Dunqing/vitest `perf/shared-resolve-cache` (`0aa1c447`) is P3 ported onto upstream main `eb03e649`, which already has #12135, as one commit with tests. Changes from the prototype: CommonJS resolutions are cached too (a hit returns the format exactly as the miss did; Node resolves `require()` without one), workers write the file when the pool stops them, each run (watch reruns included) gets a new file, and the cache is off when the user's execArgv or NODE_OPTIONS adds a preload or loader.

VueUse, isolated forks, 7 interleaved rounds, upstream main `eb03e649` vs the branch (`ship/vueuse-forks.md`):

| DOM | A/A wall (range) | branch wall (per-round range) | branch CPU | base wall s |
| --- | --- | --- | --- | ---: |
| native-dom | 0.982 (0.941-1.093) | 0.972 (0.838-1.038) | 0.968 | 24.6 |
| happy-dom | 0.976 (0.912-1.101) | **0.873** (0.800-1.026) | 0.897 | 32.1 |

Pass counts equal on every run (925/932, 900/932). On top of #12135 the native-dom gain is within noise; happy-dom, which loads its own modules through Node in every worker, keeps about 13%.

## Resolution cache over the worker protocol

`perf/shared-resolve-cache` rewritten as `047648b1` (on upstream main `eb03e649`): no preload, environment variable, shared file, timer or custom event. The pool keeps one map per project and run, sends it with each worker's `start` message, and the worker returns its new entries with `testfileFinished` and `stopped`; the first result for a key stays. The hook is registered at `start`, so it no longer covers Vitest's own runtime graph.

VueUse, isolated forks, 7 interleaved rounds against upstream main `eb03e649` (`ship2/vueuse-forks.md`):

| DOM | A/A wall (range) | branch wall (range) | A/A CPU | branch CPU | base wall s |
| --- | --- | --- | --- | --- | ---: |
| native-dom | 1.005 (0.891-1.079) | 0.969 (0.897-1.093) | 1.006 | 0.946 | 21.2 |
| happy-dom | 1.024 (0.965-1.094) | **0.937** (0.910-1.002) | 1.037 | 0.929 | 25.9 |

Pass counts equal on every run. The file-based version measured 0.972 (native-dom) and 0.873 (happy-dom) in an earlier session; that run's numbers aren't comparable with this one's, and part of the gap is the Vitest runtime graph this version no longer covers.

## Restructured worker entry, on the projects' own configs

`perf/shared-resolve-cache-entry` (`e29b4766`): fork and thread workers wait for `start`, register the resolve hook, then import the runtime, so the cache also covers Vitest's own runtime (136 hits on Vitest's dist per later worker in a small fixture). Measured with each project's own `vitest run`, config, environment and pool; only the Vitest build swapped (upstream main `eb03e649` vs the branch), one warmup, then rotating rounds (`scripts/own-rounds.sh`).

VueUse `vitest run --project unit` (its own jsdom environment, forks), 3 rounds, 964 passed on every run (`own/vueuse-jsdom-summary.txt`):

| round | A/A wall | branch wall | A/A tree CPU | branch tree CPU |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 0.985 | 0.883 | 0.979 | 0.879 |
| 2 | 0.998 | 0.898 | 1.001 | 0.899 |
| 3 | 0.932 | 0.960 | 0.925 | 0.961 |

Element Web's own `vitest run --project unit` doesn't run in this checkout: 630 of 815 files fail to load on the upstream build too (`matrix-js-sdk`, built locally by the harness setup, gets an undefined `EventEmitter` base class), so no Element Web number.

### Element Web on its own config

Element Web's own `vitest run --project unit` (happy-dom from the test files' docblocks, threads) fails to load 630 of 815 files with upstream main `eb03e649` overlaid, on the unchanged build too; with the suite's own Vitest 5.1.2 it loads. So the change was backported onto v5.1.2 (`wip/perf-2-t835-entry-512`, `15cb655b`) and compared with a clean build of v5.1.2 (`a718e121`). 8511 passed, 2 failed of 8537 on every run (`own/ew-own-v512-*.txt`). The container restarted after round 2's A/A and branch runs; round 3 ran after a new warmup.

| round | base wall s | A/A wall | branch wall | A/A CPU | branch CPU |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 504.5 | 1.105 | 0.979 | 1.114 | 0.982 |
| 2 (no base run; branch / A/A) | – | – | 0.913 | – | 0.911 |
| 3 (after restart) | 588.1 | 1.085 | 1.036 | 1.086 | 1.036 |

The A/A spread is 8-11%, larger than any effect here. Against the mean of the base and A/A runs of the same round, the branch is 0.930 (round 1) and 0.994 (round 3). Not established on Element Web.

## Decision

The user decided on 2026-12-22, quoted: "Drop the cache". The shared resolution cache isn't pursued: across the projects' own configs it gained about 10% only on VueUse (jsdom) and stayed within noise on Element Web (happy-dom) and on native-dom, which doesn't justify a loader hook, per-run invalidation, a worker-protocol extension and a restructured worker entry. This matches the Dec 21 removal on `perf/shared-resolve-cache` (`c404ce36`). The suites' checkouts are back on their installed Vitest.
