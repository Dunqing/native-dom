# Limiting native pools on a 16-core Mac

**Keep native-dom's pool defaults.** Limiting Rayon and Tokio took dozens of threads out of each run. It did not reliably make the suites faster or reduce peak physical memory. In the two rounds, 1/1 averaged 1.58 vs 1.59 s on Preact and exactly 19.44 s either way on Directus. Element Web's two default controls differed by 9.69 s in round two. Vuetify used Rollup and still shed threads. A worker-only Rolldown setting would miss the process creating them.

**For a memory limit, adjust Vitest concurrency per project.** Preact at eight workers used about 19% less CPU and 21% less peak memory with comparable wall time. Halving the other suites' workers saved memory but cost wall time, up to 83% on Directus.

## Measurements

All four tables use native-dom [24de314e4](https://github.com/Dunqing/native-dom/commit/24de314e42befadeab4ab05546b949ea6a42b10a), a clean release build with Stylo and layout, and monitor-native-dom [dd9e119](https://github.com/Dunqing/monitor-native-dom/commit/dd9e11962b8720ac57df7cebc60b7f7e56b95733). Apple M4 Max, 16 physical cores (12 performance, 4 efficiency), 64 GiB, macOS 27.0 (26A428), Node 26.15.0 arm64, on AC. Local runs only, with unrelated foreground apps closed and builds finished. System services, the desktop and the agent remained active. [Full pins and binding hash](data/environment.json).

Each cell shows **round 1 / round 2**. The order was default, 1/1, 4/4, half, A/A, 2/2 and then reversed. A/A repeats default. Each limit sets Rayon, Rolldown's Tokio scheduler and generic Tokio to the same value before launching Vitest. Half changes only `maxWorkers`. All DOM projects used `realmPool()` with isolation off. Each suite had a diagnostic warmup. The [scripts](scripts/README.md) document cache handling and the exact commands.

Wall and user + system CPU seconds come from macOS `/usr/bin/time -l` around Vitest. Memory is the largest **concurrent sum of physical footprint** over the CLI, forks and helpers sampled with libproc about every 50–60 ms. Peak threads are the largest simultaneous sum, including helpers. A short peak can fall between samples. [All runs](data/runs.csv) include the separate CPU components and RSS readings. [Raw traces](data/traces.tar.xz) include time output, PID samples and each workload hash with its failing test names.

### Preact `05d9e9bfbf`

Vitest 5.0.0 · Vite 8.2.2 · Rolldown 1.2.7

| Setting       |      Wall s |         CPU s |    Peak MiB | Peak threads |
| ------------- | ----------: | ------------: | ----------: | -----------: |
| Default       | 1.58 / 1.60 | 10.42 / 10.53 | 2580 / 2786 |    160 / 164 |
| Default (A/A) | 1.60 / 1.58 | 10.52 / 10.49 | 2728 / 2706 |    164 / 162 |
| 1/1           | 1.59 / 1.57 | 10.32 / 10.37 | 2618 / 2446 |    123 / 122 |
| 2/2           | 1.59 / 1.59 | 10.47 / 10.35 | 2798 / 2837 |    124 / 124 |
| 4/4           | 1.56 / 1.57 | 10.31 / 10.35 | 2601 / 2631 |    128 / 128 |
| Half workers  | 1.59 / 1.55 |   8.43 / 8.45 | 2133 / 2102 |    111 / 111 |

Browser project, 15 → 8 workers. All 12 runs passed 1,486 tests with 11 skipped. The 4/4 runs were 20–30 ms quicker than default, close to the 20 ms A/A differences. The 1/1 footprint crossed default between rounds.

### Directus `d1ce52c68d`

Vitest 5.1.2 · Vite 8.1.6 · Rolldown 1.1.8 (also 1.2.19 on a cold cache)

| Setting       |        Wall s |          CPU s |    Peak MiB | Peak threads |
| ------------- | ------------: | -------------: | ----------: | -----------: |
| Default       | 19.53 / 19.35 | 99.42 / 100.35 | 3965 / 4989 |    108 / 108 |
| Default (A/A) | 19.32 / 19.04 |  99.15 / 99.30 | 3859 / 4866 |    108 / 109 |
| 1/1           | 19.51 / 19.37 | 101.44 / 99.85 | 5057 / 4866 |      71 / 70 |
| 2/2           | 19.80 / 19.63 | 102.16 / 99.45 | 5056 / 3640 |      73 / 73 |
| 4/4           | 19.79 / 18.94 | 102.01 / 97.58 | 4878 / 3962 |      77 / 75 |
| Half workers  | 35.70 / 35.47 |  94.99 / 94.39 | 2879 / 2869 |      87 / 87 |

App, 4 → 2 workers. All runs passed 118,865 tests with 35 skipped and one todo. The default footprint moved by 1,024 MiB across rounds. Its largest child went from 1,732 to 2,900 MiB. The main process peaked below 660 MiB in both runs.

### Element Web `2673d3f7b5`

Vitest 5.1.2 · Vite 8.4.0 · Rolldown 1.3.4

| Setting       |        Wall s |           CPU s |    Peak MiB | Peak threads |
| ------------- | ------------: | --------------: | ----------: | -----------: |
| Default       | 33.10 / 42.82 | 459.79 / 612.13 | 9355 / 9761 |    278 / 270 |
| Default (A/A) | 35.74 / 33.13 | 500.15 / 461.84 | 9270 / 9259 |    264 / 262 |
| 1/1           | 34.13 / 42.29 | 476.74 / 596.86 | 9311 / 9322 |    191 / 190 |
| 2/2           | 38.94 / 32.13 | 549.55 / 446.72 | 9367 / 9267 |    198 / 194 |
| 4/4           | 33.55 / 35.89 | 464.61 / 503.97 | 9469 / 9182 |    204 / 204 |
| Half workers  | 43.77 / 44.15 | 392.65 / 396.59 | 5957 / 5802 |    187 / 187 |

DOM project, 15 → 8 workers. The harness kept the separate Node project on its configured threads pool. All runs passed 8,308 tests, skipped 151 and failed the same 16 (one accepted, 15 unexpected, including Mac keyboard shortcuts and date snapshots). These are timings of a failing suite. In round two, 2/2 beat default by 10.69 s but A/A also beat it by 9.69 s. In round one 2/2 lost by 5.84 s.

### Vuetify `9a5ca3b983`

Vitest 5.1.2 · Vite 7.3.6 · Rollup 4.55.1

| Setting       |        Wall s |         CPU s |    Peak MiB | Peak threads |
| ------------- | ------------: | ------------: | ----------: | -----------: |
| Default       | 40.73 / 40.95 | 72.34 / 71.94 | 2945 / 2962 |     94 / 110 |
| Default (A/A) | 40.66 / 40.69 | 71.35 / 71.58 | 2822 / 2759 |      95 / 93 |
| 1/1           | 40.72 / 40.89 | 71.59 / 71.93 | 2700 / 2951 |      65 / 64 |
| 2/2           | 40.84 / 40.69 | 71.21 / 71.30 | 2756 / 2748 |      63 / 64 |
| 4/4           | 40.65 / 40.62 | 71.98 / 71.62 | 2862 / 2744 |      66 / 69 |
| Half workers  | 73.64 / 73.75 | 72.97 / 72.80 | 2299 / 2090 |      65 / 64 |

Browser project, 4 → 2 workers. All runs passed 1,452 and failed the same 39 tests. Vite 7 loaded Rollup. A resolvable Rolldown 1.5.0 elsewhere in the checkout did not load. This control measures other consumers of the environment variables, especially canvas.

## Where the threads came from

The [Linux study at a7c445e](https://github.com/Dunqing/native-dom/blob/a7c445ecc/research/t629/FINDINGS.md) informed the hypotheses. These are independent Mac measurements. Two details matter here. The older bindings ignore generic Tokio limits and Element Web needs monitor's realm selection to override its DOM project's threads pool.

| Diagnostic warmup | Vitest worker cap | Distinct fork PIDs | Main peak threads | Main Rayon | Main Tokio schedulers | Forks loading Rolldown | Forks loading canvas |
| ----------------- | ----------------: | -----------------: | ----------------: | ---------: | --------------------: | ---------------------: | -------------------: |
| Preact            |                15 |                 15 |                55 |         16 |                    24 |                      0 |                    0 |
| Directus          |                 4 |                 36 |                77 |         16 |          24 + 24 late |                      0 |                    0 |
| Element Web       |                15 |                 87 |                72 |         16 |                    24 |                      0 |                    8 |
| Vuetify           |                 4 |                 12 |                13 |          0 |                     0 |                      0 |                    3 |

[Every process](data/processes.csv) has peak counts and sampled CPU. The peak number of live Vitest forks matched each cap. A separate Preact run counted 32 threads in the main process at binding load with `ps -M` and seven in each of the 15 workers at native-dom load. The main process reached 55 threads after bundling. More PIDs over a run reflect replacement. The [realm pool](../../packages/vitest/src/node/realm-pool.ts) reuses DOM forks, recycles under memory pressure and caps automatic single-project concurrency at four when Vitest supplies the needed flag. Vitest 5.0.0 lacks that flag and Preact fell back to 16 − 1. Element Web is multi-project.

### Which knob works

- [Rolldown 1.1.8](https://github.com/rolldown/rolldown/blob/v1.1.8/crates/rolldown_binding/src/lib.rs#L88-L116) and [1.2.7](https://github.com/rolldown/rolldown/blob/v1.2.7/crates/rolldown_binding/src/lib.rs#L107-L135) set the Tokio worker count explicitly in module initialization. They read `ROLLDOWN_WORKER_THREADS`, otherwise physical cores × 3/2. [1.2.19](https://github.com/rolldown/rolldown/blob/v1.2.19/crates/rolldown_binding/src/runtime.rs#L3-L26) and [1.3.4](https://github.com/rolldown/rolldown/blob/v1.3.4/crates/rolldown_binding/src/runtime.rs#L3-L26) also try `TOKIO_WORKER_THREADS` second and cap cores at available parallelism before multiplying. All four defaulted to 24. `ROLLDOWN_MAX_BLOCKING_THREADS` separately defaults to four. Blocking threads share the name `rolldown-worker`, so 26 or 28 named threads need not mean 26 or 28 scheduler workers.
- [Rayon Core 1.13.0](https://docs.rs/rayon-core/1.13.0/src/rayon_core/lib.rs.html#460-485) initializes its global pool on demand. With no override it used 16 here. `RAYON_NUM_THREADS` controls it. In the [staged probes](data/probe.csv), loading `rolldown/utils` added 24 named threads. A synchronous transform added none. A tiny bundle added 16 unnamed threads, or one when only Rayon was capped. The controlled difference identifies Rayon. The CLI also has unrelated unnamed threads. Vite's `transformWithOxc` calls [the synchronous transform](https://github.com/rolldown/rolldown/blob/v1.3.4/crates/rolldown_binding/src/transform.rs#L117-L126).
- [Canvas 1.2.1](https://github.com/Brooooooklyn/canvas/blob/v1.2.1/Cargo.toml) enables napi-rs's [web_stream](https://github.com/napi-rs/napi-rs/blob/napi-v3.16.1/crates/napi/Cargo.toml#L55-L66), pulling in `tokio_rt`. [Registration](https://github.com/napi-rs/napi-rs/blob/napi-v3.16.1/crates/napi/src/bindgen_runtime/module_register.rs#L1085-L1097) starts the [default runtime](https://github.com/napi-rs/napi-rs/blob/napi-v3.16.1/crates/napi/src/tokio_runtime.rs#L1400-L1431). These `tokio-rt-worker` threads followed `TOKIO_WORKER_THREADS` (16 → 1). The installed native-dom binding alone started neither pool.

With Rayon 3, Rolldown 2 and generic Tokio 1, all three Rolldown builds produced three Rayon and two Tokio threads. With only Rayon and generic Tokio set to one, Preact and Directus still produced 24 Tokio workers, Element Web one. `ps -M` and libproc agreed on all 252 staged snapshots.

### Why fewer threads did so little

**CPU.** The main process paid for one active Rolldown binding in the warm runs. Preact's peak main count went from 55 to 17 at 1/1, consistent with 23 fewer Tokio and 15 fewer Rayon threads. There were no such pools in its 15 forks. Across the Element Web warmup, all `rolldown-worker` threads together used about 5.55 CPU seconds, and even charging **all** unnamed main-process threads to Rayon adds only about 0.32 s, against 443.24 s tree CPU. The eight canvas forks created 128 Tokio workers over their lifetimes, with only about 6 ms sampled CPU combined. These are observed thread times, subject to sampling at exit.

Element Web did have CPU contention. Mean runnable threads were 20.1 / 20.5 at default and 19.8 / 20.1 at 1/1 on 16 cores. Cutting Vitest workers brought this down to 9.5 / 9.3 and reduced CPU from 460 / 612 s to 393 / 397 s, at the cost of a longer run. That is evidence for contention among test workers and their supporting threads. The hypothesized 16 copies of Rolldown's busy pools never materialized.

**Physical memory.** In the Preact binding probe after bundling, default vs 1/1 reserved 689.4 vs 80.2 MiB of stack address space, but resident stacks were 992 vs 320 KiB. The default malloc zone had 8,576 vs 8,480 KiB resident. [Rolldown uses mimalloc](https://github.com/rolldown/rolldown/blob/v1.3.4/crates/rolldown_binding/src/lib.rs#L29-L36), so the zone alone cannot account for all native allocations. Median whole-process footprint growth after the tiny bundle was 14.74 vs 11.74 MiB. In [a real Directus sample](data/directus-vmmap.txt) the main process had 53 threads and 722.6 MiB of stack reservations with 2,208 KiB resident. A 12-thread test fork already had 746 MiB physical footprint.

**Startup.** Across six fresh processes per configuration, median `require("rolldown/utils")` wall times for default vs 1/1 were 5.23 vs 4.76 ms (Preact), 5.43 vs 5.19 ms (Directus) and 7.22 vs 7.15 ms (Element Web). These differences include module loading noise. They are paid in the main process. Loading canvas took 71.47 vs 71.12 ms and grew footprint by 7.06 vs 5.31 MiB. The cap saves about 1.75 MiB per canvas process in that probe. It leaves the library load in place.

**Directus cache and workload.** A fresh Vitest module cache reproduced a late second binding load in the main process (1.1.8 followed by 1.2.19). It added 24 named workers but no second group of 16 unnamed threads. The warm diagnostic loaded only 1.1.8 and peaked at 55 threads. In the warm, 1/1 and cold diagnostics, the fork assigned [translations.test.ts](https://github.com/directus/directus/blob/d1ce52c68d5d14a1c1ed3000f95e707231de89ab/app/src/lang/translations.test.ts#L15-L28) was the largest child each time (2,612, 2,089 and 1,696 MiB). The file generates a test per locale and message. That locates the peak but does not distinguish heap growth from GC timing or establish the cause of every memory swing.

### Follow-up checks

Two additional quiet Preact blocks compared the same 1,486 passing tests. With just `RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1` they took 1.56 / 1.63 s, against 1.56 / 1.59 s at default. Eight Vitest workers took 1.54 / 1.55 s and 8.30 / 8.46 CPU seconds. Four workers needed 1.80 / 1.84 s and 7.06 / 7.07 CPU seconds. The evidence favors eight for this project on this machine.

The Element Web 1/1 diagnostic confirmed that all eight canvas forks ran one Tokio thread each, down from 16. No fork loaded Rolldown. A separate experiment set generic Tokio to one while holding Rolldown at 24 and leaving Rayon unset. External builds, copying and an unrelated Node benchmark overlapped the follow-ups and their rerun. Rows marked `excluded` retain those blocks for audit, including the additional Vuetify pair. There is no clean end-to-end estimate of the canvas-only effect.

All 48 primary runs had identical workload hashes within each suite. None showed a compiler among the ten busiest processes just before launch. These are spot checks, not proof of exclusive machine access. Some desktop activity was visible, including at the start of the second Vuetify 1/1 run. Two rounds and A/A can rule out a large consistent win here, but cannot resolve small effects or prove equivalence.

## What to change, in order

1. **Set Vitest concurrency for the constrained suite.** Eight workers is the best measured trade-off here for Preact. Directus and Vuetify ran much longer at two. Element Web at eight cut mean peak memory by 38% and CPU by 26%, with a 16% wall-time penalty relative to the two default runs. Keep its higher cap when latency matters. Worker count changes simultaneous JS heaps, environment creation and available test parallelism together.
2. **Keep native-dom's worker environment intact.** A cores-per-fork rule would divide the wrong resource. Vite has already loaded Rolldown when the pool can start a fork. The observed worker-side target was canvas, used by a minority of forks. Altering generic Tokio or Rayon variables would also change unrelated native modules or user code. For an explicit process-wide thread budget, set all three limits in the launcher, respecting existing user values. The measurements support that for thread count only.
3. **Consider lazy startup upstream for sync-only use.** napi-rs could avoid the default runtime for addons that never dispatch async work. Rolldown could defer its custom runtime for synchronous utilities. Vite would still need it for bundling. Changing Vite's global environment or sizing all bundling by Vitest worker count has no measured justification. The two drafts below target idle-thread savings. Neither has been filed.

## Upstream issue drafts

### napi-rs/napi-rs

**Title** Defer the default Tokio pool until an addon needs async work

**Body**

On a 16-core M4 Max, requiring `@napi-rs/canvas@1.2.1` in a fresh Node 26.15 process raises the thread count from 7 to 23 before any canvas call. Run `node -e 'require("@napi-rs/canvas"); setTimeout(() => {}, 30000)'` and count with `ps -M <pid>`. With `TOKIO_WORKER_THREADS=1` the count is 8. Across six processes per side, the median physical footprint increase was 7.06 vs 5.31 MiB.

In an Element Web Vitest run, eight forked processes loaded canvas and created 128 Tokio threads across their lifetimes. Together those threads accounted for about 6 ms of sampled CPU. Canvas enables `web_stream`, which pulls in `tokio_rt`, and registration calls `start_async_runtime()`.

Could the built-in backend defer constructing its first pool until a runtime-backed operation needs it? Preserve explicit startup, custom backends, runtime access from export hooks and shutdown/re-registration across Node worker environments. A regression test could register a sync-only addon, perform the first async call, then tear down and recreate the environment. The measured opportunity is fewer idle threads. I couldn't establish a suite speedup.

### rolldown/rolldown

**Title** [Feature Request] Defer Tokio startup for synchronous utilities

**Body**

**What problem does this feature solve?** With Rolldown 1.3.4 on Node 26.15 and a 16-core M4 Max, `require("rolldown/utils")` raises the process thread count from 7 to 31. Calling `transformSync("demo.ts", "export const n: number = 42")` leaves it at 31. A tiny bundle then brings it to 49, including 16 Rayon threads and two helpers. With `ROLLDOWN_WORKER_THREADS=1` the require step reaches 8 threads. In six fresh processes per side the median footprint increase at require was 6.67 vs 5.01 MiB with the native pools limited to one.

**What does the proposed API look like?** Keep the JS API and existing environment-variable precedence. Could the native binding supply a runtime factory to napi-rs so the first async operation constructs the configured runtime and synchronous utilities need none? Cover concurrent first use, restart after worker teardown and memory reclaim using the current runtime handle. Related cases include [#11936](https://github.com/rolldown/rolldown/issues/11936) and [#11937](https://github.com/rolldown/rolldown/issues/11937).

This would benefit processes that only use synchronous utilities. My Vite 8 suites also bundle and would still need the runtime. Limiting pools did not produce a repeatable end-to-end speedup there.
