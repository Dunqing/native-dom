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
