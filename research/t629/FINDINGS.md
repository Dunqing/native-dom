# t629: Rolldown thread pools under Vitest workers

Measured on native-dom `9e78c72` (release binding), monitor-native-dom `617f1c8`, Vitest 5.1.2, in a 4-CPU, 15 GB Linux container. Suites: directus `d1ce52c68d` (Vite 8.1.6, Rolldown 1.1.8), element-web `2673d3f7b5` (Vite 8.4.0, Rolldown 1.3.4), and the browser-mode projects Vuetify `9a5ca3b983` and Preact `05d9e9bfbf`.

## Result

**Negative on this hardware.** Setting `RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1` (L), or 2/2 (M), changes neither wall time, CPU nor peak PSS beyond the A/A spread on any suite, pool or DOM. No native-dom change is proposed.

The only plausible way the user's observation holds is on a machine with many more cores than workers: every pool below is sized by `available_parallelism`. Batch 3 tests that by forcing 16-thread pools on 4 CPUs; see [Many-core simulation](#many-core-simulation).

## Measurements

Two interleaved rounds per config. Config letters: D default, A a second default run (A/A), L 1/1, M 2/2. `nd` is native-dom, `hd` happy-dom; `default` is the suite's own pool (realmPool for directus with native-dom; element-web's config sets `pool: "threads"`).

| config | wall s (r1, r2) | tree CPU s | peak PSS MB | peak process PSS MB |
|---|---|---|---|---|
| directus-nd-default-A | 177, 184 | 519, 537 | 2212, 3276 | 1254, 2259 |
| directus-nd-default-D | 172, 186 | 503, 547 | 2202, 2297 | 1235, 1257 |
| directus-nd-default-L | 173, 187 | 501, 543 | 3418, 3251 | 2367, 2246 |
| directus-nd-default-M | 165, 176 | 475, 510 | 2245, 3118 | 1241, 2061 |
| directus-nd-forks-D | 281, 248 | 845, 748 | 3590, 2993 | 1688, 1803 |
| directus-nd-forks-L | 274, 253 | 836, 762 | 3202, 2679 | 1856, 1228 |
| directus-hd-default-D | 290, 276 | 882, 842 | 3382, 3156 | 2028, 1699 |
| directus-hd-default-L | 303, 287 | 924, 876 | 3140, 3076 | 1674, 1625 |
| element-web-nd-default-A | 526, 523 | 1544, 1529 | 1593, 1636 | 1543, 1584 |
| element-web-nd-default-D | 552, 515 | 1621, 1507 | 1575, 1649 | 1522, 1605 |
| element-web-nd-default-L | 559, 502 | 1643, 1466 | 1668, 1670 | 1624, 1618 |
| element-web-hd-default-D | 635, 591 | 1850, 1736 | 2563, 1999 | 2506, 1942 |
| element-web-hd-default-L | 585, 623 | 1710, 1834 | 2050, 2092 | 1992, 2035 |
| preact-browser-default-A | 12, 13 | 23, 25 | 520, 573 | 520, 573 |
| preact-browser-default-D | 12, 12 | 24, 25 | 572, 565 | 572, 565 |
| preact-browser-default-L | 11, 13 | 23, 27 | 528, 573 | 528, 573 |
| preact-browser-default-M | 12, 12 | 26, 24 | 575, 573 | 575, 573 |
| vuetify-browser-default-A | 81, 93 | 186, 225 | 3272, 3138 | 2000, 1783 |
| vuetify-browser-default-D | 84, 91 | 199, 217 | 3256, 2990 | 1794, 2145 |
| vuetify-browser-default-L | 82, 91 | 188, 219 | 3137, 2891 | 2192, 1977 |
| vuetify-browser-default-M | 80, 94 | 182, 229 | 3170, 3040 | 2178, 2160 |

Pass counts are equal within each suite across configs: directus 118867 passed / 7 failed (the same 7 in every config), element-web 8323 / 1 accepted, Preact 1486 / 0, Vuetify 1456 / 35. Directus's tree peak PSS is bimodal (about 2.2 GB or 3.2 GB) in every config, the A/A pair included, so single-run PSS differences there mean nothing.

Raw harness reports and thread samples: `data/b1.tgz`, `data/b2.tgz` (and `data/b3.tgz` once batch 3 finishes). Scripts: `scripts/` (`matrix.sh` drives the runs, `threads-sampler.mjs` samples every descendant process's threads and PSS every 250 ms, `table.py` builds the table above).

## Thread inventory

Who creates which threads, measured with the sampler (thread comm names) and confirmed in the sources:

| Pool | Created by | Where | Size | CPU used |
|---|---|---|---|---|
| `rolldown-worker` (tokio) | Rolldown binding `module_init`, eagerly at `require` | every process that loads Rolldown: Vitest's main process only | `ROLLDOWN_WORKER_THREADS` → `TOKIO_WORKER_THREADS` → `available_parallelism`; plus up to 4 blocking threads | element-web: 2.0 of 1507 CPU-s; directus: 2.6 of 491 |
| Rayon global pool (also named `rolldown-worker`, inherited) | first `par_iter` in a Rolldown build, lazily | same | `RAYON_NUM_THREADS` → cores | included above |
| `rolldown-deferr`, `rolldown-reclai` | Rolldown 1.3+ (defer-drop pool of 1, memory reclaim) | same | 1 each | ~0 |
| `tokio-rt-worker` | napi-rs default runtime, started in `module_register` for every addon that enables `tokio_rt`; here `@napi-rs/canvas`, which native-dom loads lazily for canvas | each process or worker env that touches canvas | `TOKIO_WORKER_THREADS` → cores | 0.00 CPU-s in every run |
| `libuv-worker` | Node | every process | 4 | ~0.5 CPU-s |

Forked test workers (realmPool, `forks`) never load Rolldown: directus's 390 worker processes had no `rolldown-worker` threads. Only workers that share the main process (`threads`, `vmThreads`, e.g. element-web's own config) sit beside Rolldown's pools. Rolldown transforms test files in the main process; Vite 8's `transformWithOxc` is synchronous on the JS thread, so the pools barely run.

napi-rs shuts its default runtime down when the last env using it is cleaned up (`thread_cleanup` in `napi/src/bindgen_runtime/module_register.rs`) and starts a new one at the next registration. Under the `threads` pool each worker thread that loads canvas therefore spawns a fresh set: element-web saw 16 `tokio-rt-worker` threads over a run by default, 5 with the 1/1 limit.

### Memory

Idle threads cost almost nothing. Loading `@napi-rs/canvas` alone (`scripts/load-cost.cjs`) adds 4 threads by default and 1 with `TOKIO_WORKER_THREADS=1`, but about 30 MB PSS either way: that is Skia, not the runtime. Thread stacks are reserved virtual memory (2 MB each for Rust threads) and only touched pages count in PSS. Rolldown uses mimalloc, so glibc's `MALLOC_ARENA_MAX` doesn't govern its heaps; mimalloc keeps per-thread heaps, which is why Rolldown 1.3 added the reclaim thread that abandons idle workers' heaps and purges arenas 500 ms after a build. Rolldown 1.1.8 (directus) has no reclaim, but its threads did so little work there that the retained memory is within noise.

### Contention on 4 CPUs

Vitest runs `min(maxWorkers, cores)` workers; realmPool caps at 4. Rolldown's and canvas's pools add 4 threads each per process, but they are idle while tests run, so they don't compete for CPU: tree CPU tracks wall time at about 2.9 of 4 cores in every config.

## Many-core simulation

Batch 3 forces 16-thread pools (`RAYON_NUM_THREADS=16 TOKIO_WORKER_THREADS=16`, H) against the default on element-web (threads pool, where workers share Rolldown's process) and directus (realmPool). Results are pending.

## Options considered for native-dom

- **Set thread limits internally** (zero-config): native-dom can't size Rolldown's pools, which are created in Vitest's main process before native-dom's code runs; setting `TOKIO_WORKER_THREADS` inside a worker would only affect canvas's runtime, whose threads measured at 0 CPU and ~0 MB. No gain to land.
- **Size pools by `maxWorkers`**: same reach problem, and no measured cost to remove.

## Upstream proposals (not filed)

None are justified by these numbers on 4 CPUs. If batch 3 or a many-core run shows a cost, the candidates, in order of reach:

1. **napi-rs** (`napi-rs/napi-rs`, `crates/napi/src/bindgen_runtime/module_register.rs`, `crates/napi/src/tokio_runtime.rs`): start the default tokio runtime lazily on first use instead of at module registration, and don't shut it down and rebuild it per worker env. Every `tokio_rt` addon that never runs async work (canvas in a test) would then spawn no threads.
2. **Rolldown** (`rolldown/rolldown`, `crates/rolldown_binding/src/lib.rs`, `runtime.rs`): build the tokio runtime lazily on the first bundle call, so processes that only use `rolldown/utils` sync APIs (Vite's `transformWithOxc`) create no workers.
3. **@napi-rs/canvas**: drop `tokio_rt` if its async APIs can use libuv's pool, or rely on (1).
