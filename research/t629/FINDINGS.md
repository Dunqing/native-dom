# t629: Rolldown thread pools under Vitest workers

Measured on native-dom `9e78c72` (release binding), monitor-native-dom `617f1c8`, Vitest 5.1.2, in a 4-CPU, 15 GB Linux container. Suites: directus `d1ce52c68d` (Vite 8.1.6, Rolldown 1.1.8), element-web `2673d3f7b5` (Vite 8.4.0, Rolldown 1.3.4), and the browser-mode projects Vuetify `9a5ca3b983` and Preact `05d9e9bfbf`.

## Result

**Negative on this hardware.** Setting `RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1` (L), or 2/2 (M), changes neither wall time, CPU nor peak PSS beyond the A/A spread on any suite, pool or DOM. No native-dom change is proposed.

The only plausible way the user's observation holds is on a machine with many more cores than workers: every pool below is sized by `available_parallelism`. The user saw the gain on a 16-core Mac. Forcing 16-thread pools on 4 CPUs ([Many-core simulation](#many-core-simulation)) adds about 130 MB to element-web's main process and no CPU; the rest needs real cores, so [How to confirm on the Mac](#how-to-confirm-on-the-mac) gives the runs to make there.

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

Raw harness reports and thread samples: `data/b1.tgz`, `data/b2.tgz`, `data/b3.tgz`. Scripts: `scripts/` (`matrix.sh` drives the runs, `threads-sampler.mjs` samples every descendant process's threads and PSS every 250 ms, `table.py` builds the table above).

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

Batch 3 forces 16-thread pools (`RAYON_NUM_THREADS=16 TOKIO_WORKER_THREADS=16`, H), the sizes a 16-core Mac gets by default, against the default (4 here). Two interleaved rounds. The container was slower during this batch than batch 1 (directus D 249-265 s against 172-186 s), so compare only within this table.

| config | wall s | tree CPU s | peak PSS MB | main-process PSS MB | main-process threads |
|---|---|---|---|---|---|
| directus-nd-default-D | 249, 265 | 761, 814 | 2826, 2506 | 630, 599 | 22 |
| directus-nd-default-H | 250, 254 | 764, 776 | 3094, 3146 | 617, 616 | 34 |
| element-web-nd-default-D | 543, 542 | 1597, 1592 | 2154, 2051 | 2083, 1992 | 30-31 |
| element-web-nd-default-H | 532, 572 | 1553, 1672 | 2272, 2189 | 2222, 2123 | 64-65 |

- **Wall and CPU:** no change. Rolldown's threads used 2.1 CPU-s in H against 2.0 in D on element-web, and canvas's 64 `tokio-rt-worker` threads used 0.
- **Memory:** element-web's main process (where its `threads`-pool workers live) is about 130 MB larger with 16-thread pools, in both rounds. That's under the harness's documented noise of about 350 MB but consistent in direction. Directus's main process doesn't change. Its tree peak moves with the bimodal worker peak seen in the batch 1 A/A pair, not with the thread count.

So thread count alone costs a little memory, and only where test workers share a process with the pools. It costs no measurable time here.

## What a 4-CPU Linux container can't reproduce

- **Real core count.** Forcing 16 threads onto 4 CPUs adds threads but not cores. On a 16-core Mac Vitest runs `cores - 1` = 15 workers in run mode (`Math.max(count - 1, 1)` in Vitest 5.1.2; realmPool caps that at 4 unless `maxWorkers` is set), so up to 15 test workers compete with Rolldown's 16 tokio and 16 Rayon threads for 16 cores. Rayon workers spin briefly before sleeping, so a parallel Rolldown phase (Vite's dependency optimizer in browser mode, config bundling, or a `build` in global setup) can take cores from busy test workers. Here those phases are short and the pools barely run.
- **Apple Silicon core types.** A 16-core M-series chip mixes performance and efficiency cores. Extra runnable threads can push test workers onto E-cores.
- **Allocator.** Rolldown uses mimalloc on both platforms, but the rest of the process uses macOS's magazine malloc instead of glibc arenas, so `MALLOC_ARENA_MAX` has no macOS equivalent. macOS also reports memory as footprint (dirty plus compressed), not PSS, so idle thread stacks and purged mimalloc pages may count differently.

### How to confirm on the Mac

In monitor-native-dom, against the same native-dom build, alternate default and limited runs:

```sh
pnpm bench:real:raw --suite=element-web --dom=native-dom --runs=3 --warmup=1 --json
pnpm bench:real:raw --suite=element-web --dom=native-dom --runs=3 --warmup=1 --json --env=RAYON_NUM_THREADS=1 --env=TOKIO_WORKER_THREADS=1
# attribute the gain: Rolldown's tokio only, Rayon only, canvas's runtime only
pnpm bench:real:raw --suite=element-web --dom=native-dom --runs=3 --warmup=1 --json --env=ROLLDOWN_WORKER_THREADS=1
pnpm bench:real:raw --suite=element-web --dom=native-dom --runs=3 --warmup=1 --json --env=RAYON_NUM_THREADS=1
```

Repeat with `--suite=directus` (forks-based realmPool) and with `bench:browser --project=vuetify --mode=native-dom`. If the harness can't sample memory on macOS, wrap a single Vitest run in `/usr/bin/time -l` and compare "maximum resident set size" and "peak memory footprint". `ROLLDOWN_WORKER_THREADS` limits only Rolldown's runtime, `TOKIO_WORKER_THREADS` also limits napi-rs's default runtime (canvas), and `RAYON_NUM_THREADS` limits only Rayon, so the four runs show which pool matters.

## Fix options, ranked

1. **Upstream Rolldown: size Rayon by need, not cores, when used as a transformer** (`rolldown/rolldown`, `crates/rolldown_binding/src/lib.rs` and `runtime.rs`). Build the tokio runtime lazily on the first bundle call, and build Rayon's pool on first use with a cap that `ROLLDOWN_WORKER_THREADS` also governs. Vite's `transformWithOxc` and Vitest's transforms never need the pools, so a Vitest main process would carry none, and Vite builds keep full parallelism. This is the only option that reaches the process the threads actually live in. Gain: about 130 MB in element-web's main process at 16 threads (batch 3); time unmeasured on real cores.
2. **Upstream napi-rs: start the default tokio runtime lazily** (`napi-rs/napi-rs`, `crates/napi/src/bindgen_runtime/module_register.rs` `start_async_runtime` call in module registration, and `thread_cleanup`). Start it on the first `spawn`/`block_on`, and keep it across worker envs instead of shutting it down when one env's count reaches 0. Every `tokio_rt` addon that a test merely loads (`@napi-rs/canvas` here) would then spawn no threads, and `threads`-pool runs would stop creating 16 new threads per worker. Gain here: 0 CPU and ~0 MB, so this one is about thread count, not measured cost.
3. **native-dom sets thread counts for its workers internally** (zero-config). realmPool could put `TOKIO_WORKER_THREADS=1` in the forked workers' env, which caps canvas's runtime in each worker. It can't reach Rolldown's pools: Vite loads Rolldown, and its `module_init` builds the tokio runtime before native-dom's plugin runs, and Rayon's pool may already exist from bundling the config. The part it can reach measured 0 CPU and ~0 MB, so there is nothing to land.

Not proposed: a user-facing option (decisions.md 2026-12-11 ~14:05), and `MALLOC_ARENA_MAX`, which doesn't govern mimalloc and has no macOS counterpart.

## Upstream plan (needs the user's confirmation; nothing filed)

Hold until the Mac runs above show which pool carries the gain. Then, for the pool that does:

- **Rolldown issue**, title: "Create the tokio and Rayon pools lazily so transform-only processes (Vitest) don't carry them". Body: the binding builds a tokio runtime with one worker per core in `module_init`, and the Rayon global pool is sized by cores. In a Vitest run Rolldown only transforms in the main process, yet on a 16-core machine it carries 16 tokio and 16 Rayon threads beside 15 test workers. Measured on element-web (Vitest `threads` pool): 16-thread pools add about 130 MB to the main process and no CPU; `RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1` <Mac wall/memory numbers>. Proposal: build the runtime on the first bundle call, and cap Rayon through the same setting.
- **napi-rs issue**, title: "Start the default tokio runtime on first use instead of at module registration". Body: `start_async_runtime` runs for every env that registers a `tokio_rt` module, and `thread_cleanup` shuts the runtime down when an env's count reaches 0, so each Node worker thread that loads such an addon spawns `available_parallelism` new threads even if it never runs async work. Under Vitest's `threads` pool with `@napi-rs/canvas`, element-web created 16 runtime threads over a run on 4 CPUs (64 at 16 threads) with 0 CPU used.
