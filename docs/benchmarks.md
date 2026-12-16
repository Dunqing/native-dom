# Benchmarks

- [Node mode](#node-mode-real-world-suites). In the full run on 2026-12-15 (native-dom `c379cb5`), with each project's worker settings, happy-dom took a median 1.19× as long as native-dom across 16 valid comparisons and jsdom 1.52× across 15. native-dom's peak memory was a median 5% below happy-dom's and 15% below jsdom's. The [dashboard](https://monitor-native-dom.void.app/) has current numbers for each project.
- [Worker reuse](#realm-mode). In the same run, `realmPool()` finished 12 of 14 suites sooner than the project's own pool, a median 1.47× faster, and used more peak memory on 12, a median 1.62×.
- [Browser mode](#browser-mode-vs-chromium). On all four projects, native-dom used less peak memory than Chromium with either pool. Managed forks finished sooner than Chromium on three and in about the same time on Umbraco.UI.

## How we measure

All figures in the summary, the Node mode section, the own-cost section, the browser-mode table and the targets come from the full [run 49610150164](https://github.com/Dunqing/monitor-native-dom/actions/runs/49610150164) on 2026-12-15. It used a release build of native-dom `c379cb5` on Linux GitHub Actions runners with Node 26.13.1, happy-dom 20.9.0 and Chromium 153. Compare columns within a row. Each project ran on its own runner.

The [published results](https://github.com/Dunqing/monitor-native-dom/blob/benchmark-data/results.json) include failed comparisons and the reasons for excluding them. A pair needs complete, passing runs on the same workload. Vitest checks test identities and outcomes. Jest checks counts. One reference can fail while another qualifies. In this run, Chatwoot, Element Web, MUI, Nuxt UI and Mattermost (against jsdom) didn't qualify, n8n and Vuetify didn't report, and Ariakit wasn't in the run. See the [dashboard](https://monitor-native-dom.void.app/) for other runs and monitor-native-dom's [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) for local measurements.

The browser-mode table shows **median wall time / median peak memory** for each configuration. Peak memory sums proportional set size (PSS) across the process tree, including Chromium's processes. For the rows shown, the harness warmed each configuration once and rotated the order of timed runs. A second install of the same native-dom build estimates variation on the project pool or browser `threads`. There is no separate A/A control for managed forks. Treat small differences as inconclusive.

## Node mode: real-world suites

The [benchmark dashboard](https://monitor-native-dom.void.app/) has current per-project numbers from monitor-native-dom's daily run on native-dom's `main`. It leads with native-dom on `realmPool()` against happy-dom and jsdom with isolation off, so its headline figures differ from the project-pool figures below.

In the [run 49610150164](https://github.com/Dunqing/monitor-native-dom/actions/runs/49610150164) (native-dom `c379cb5`, Node 26.13.1), with each project's own worker settings:

- happy-dom took a median 1.19× as long as native-dom (0.94-1.52×) across 16 valid comparisons. happy-dom finished Lexical sooner (0.94×) and Svelte and React Hook Form in about the same time (1.02-1.03×).
- jsdom took a median 1.52× as long (0.99-2.33×) across 15. Lexical took about the same time on both (0.99×).
- native-dom's peak PSS was a median 0.95× happy-dom's (0.66-1.13×) and 0.85× jsdom's (0.70-1.08×). It was higher than happy-dom's on Lexical (1.12×) and tldraw editor (1.13×), and higher than jsdom's on Lexical (1.08×), Svelte (1.04×) and Mantine (1.02×, within noise).
- Of the 14 suites with valid runs on both native-dom pools, 12 finished sooner with `realmPool()`, a median 1.47× faster (0.86-2.86×), and 12 used more peak memory, a median 1.62× (0.65-2.08×). VueUse went from 23.0 s to 8.1 s, and its peak PSS rose from 520 MB to 1,004 MB. Lexical, whose own pool is `vmThreads`, was slower with `realmPool()` (98.5 s to 115.0 s) and used less memory.

[Compare both pools on your suite](agents.md#compare-vitest-worker-pools) before choosing one.

## Earlier case studies

The following studies used different release builds and runners. Pass counts sometimes differed between environments. These timings are excluded from the Node 26 results above and below. Vue core used Node 22, Supabase Studio Node 26.15.0 and VS Code Node 24.22.3, each on four cores.

### VS Code browser tests

VS Code's browser tests (VS Code `14b51783`) normally run in one long-lived Electron window. With a Node Mocha runner on native-dom (09aaeff), 97.9% of the tests passed, and the 227-file core slice (4,004 tests) took 82.8 s against Electron's 298.2 s, passing 3,897 tests against 3,938. With the heap capped at `--max-old-space-size=1024` (3f35001), its peak PSS was 910 MB against Electron's 903 MB. Cap the heap only for a runner that keeps one window for the whole run, not for Vitest or Jest workers.

### Vue core

Vue core's DOM tests (Vue `c38f697`) at 0f0b83f on 2026-12-14, Vitest 5.1.2, medians of 3 runs, with only the environment changed from `jsdom` to `native-dom`.

| Project                                   | jsdom                   | native-dom             |
| ----------------------------------------- | ----------------------- | ---------------------- |
| unit-jsdom (32 files, 498 tests)          | 498/498, 12.4 s, 564 MB | 492/498, 4.8 s, 410 MB |
| 11 files with `@vitest-environment jsdom` | 549/549, 5.1 s, 578 MB  | 549/549, 3.1 s, 458 MB |

The six unit-jsdom failures rely on jsdom behavior Chromium doesn't share, such as `video.srcObject = {}` not throwing. Its e2e tests are under [Browser mode](#browser-mode-vs-chromium), realm-mode numbers under [Realm mode](#realm-mode).

### Supabase Studio

Supabase Studio's DOM tests (supabase `342e6e2`, `apps/studio`, 492 files, 3,107 tests) at 0f0b83f on 2026-12-14, with Studio's own Vitest 5.1.1 and jsdom 28.1.0, the default `forks` pool, medians of 3 runs:

|          | jsdom 28              | native-dom            |
| -------- | --------------------- | --------------------- |
| Wall     | 651 s (610, 651, 692) | 399 s (397, 399, 428) |
| Peak PSS | 2033 MB (1884-2059)   | 1456 MB (1306-1490)   |
| Tests    | 3107/3107             | 3031/3107             |

Of the 76 failures, 60 [replace `window.location`](migration.md#windowlocation-cant-be-replaced), which throws in Chromium too, and 16 depend on jsdom lacking `ClipboardItem`.

## Where the time goes

The monitor reports **own cost** separately from wall time. It adds median environment setup time (setup CPU time for Jest) to median CPU time spent in the DOM implementation. It collects CPU profiles separately from timed runs. An invalid profile rules out a CPU comparison even when the wall times are usable.

In the [run 49610150164](https://github.com/Dunqing/monitor-native-dom/actions/runs/49610150164) on each project's own worker settings, happy-dom's own cost was a median 2.64× native-dom's (0.57-4.93×) across 13 valid profiles, and jsdom's a median 5.55× (1.09-11.16×) across 13. Lexical is the exception: happy-dom's own cost was 0.57× native-dom's. The gaps in wall time were smaller because both sides still loaded the application's modules and ran its tests.

With Vitest's default isolated forks, each test file starts a fresh worker with an empty module graph. Loading modules took 62-74% of worker CPU under native-dom, against native-dom's own 1.6-1.8% (1eb1fe0). Environment setup cost about 75 ms per file against happy-dom's ~316 ms and jsdom's ~898 ms (38230ac).

Those measurements apply to isolated workers. They don't set a ceiling for managed forks, which can reuse compiled code. See [performance tuning](diagnostics.md#performance-tuning) for worker and runtime settings.

## Browser mode vs Chromium

The benchmark runs the browser API through `nativeDomBrowser()` in Node with layout enabled, and through Playwright in Chromium 153. Each row covers five timed rounds per configuration, from the [run 49610150164](https://github.com/Dunqing/monitor-native-dom/actions/runs/49610150164) at `c379cb5`. bits-ui, base-ui-solid and Vuetify ran different tests on the two sides or failed, so they have no row.

| Project    | Passed | native-dom, `threads` | native-dom, `realmPool()` |          Chromium |
| ---------- | -----: | --------------------: | ------------------------: | ----------------: |
| Bootstrap  |   1664 |      13.54 s / 534 MB |          12.10 s / 959 MB | 16.38 s / 1192 MB |
| Preact     |   1486 |       9.27 s / 672 MB |          5.23 s / 1066 MB |  6.29 s / 1095 MB |
| Umbraco.UI |   1122 |      19.16 s / 721 MB |         12.69 s / 1102 MB | 12.44 s / 1474 MB |
| VueUse     |    741 |      16.39 s / 387 MB |           8.67 s / 869 MB | 16.58 s / 1507 MB |

Both pools used less peak PSS than Chromium on all four projects: isolated threads 39-74% less, managed forks 3-42% less. Managed forks finished sooner than Chromium on Bootstrap, Preact and VueUse and took 2% longer on Umbraco.UI. Isolated threads finished sooner on Bootstrap, in about the same time on VueUse, and took longer on Preact and Umbraco.UI. See [compatibility](compatibility.md#browser-mode) for earlier whole-project results.

### Why small files are slower than in Chromium

An isolated Node worker loads the runtime for each file. Chromium can open a new iframe in an existing process. In an earlier Node 22 study at `2ea2d75`, those steps took about 172 ms and 6-10 ms respectively. Managed forks reuse compiled code across files, so the isolated-worker cost doesn't apply to every file.

### Vue Transition e2e

Vue core's e2e-browser project (88 tests, 0f0b83f, medians of 3) passes in full on both, in 17.5 s and 1,996 MB on native-dom against 17.9 s and 1,535 MB on Chromium 154.

The memory gap is three tests that build an array of 30 million objects, 1,373 MB in Node without pointer compression against 687 MB in Chrome; without them native-dom peaks at 335 MB against Chromium's 820 MB.

## Realm mode

[Realm mode](getting-started.md#realm-mode) lets a worker reuse compiled code across native-dom files. The [Node summary](#node-mode-real-world-suites) and [browser table](#browser-mode-vs-chromium) above compare managed forks with other pools on Node 26. The earlier studies below predate the plugins' switch to `realmPool()` (001f02f) and, except where noted, the release of realm host handles at teardown (bda5712). Results for Vitest's `vmThreads` and `vmForks` describe those pools specifically.

### Managed forks vs happy-dom

On six shared Preact files, all configurations passed the same 62 tests in all eight rounds. The table shows the median of the per-round differences in wall time as a percentage of happy-dom's time. Negative values mean native-dom finished sooner.

| native-dom setup                 | happy-dom pool | Wall time vs happy-dom |
| -------------------------------- | -------------- | ---------------------: |
| Plain environment, `realmPool()` | `vmThreads`    |                  −8.5% |
| Browser API, `realmPool()`       | `vmThreads`    |                  +9.1% |
| Plain environment, `vmThreads`   | `vmThreads`    |                  −6.1% |
| Plain environment, `vmForks`     | `vmForks`      |                 −10.1% |

The browser plugin changes setup, layout, globals and dependency optimization together. Every test ran in Node. The run couldn't distinguish the cost of `realmPool()` from native-dom's `vmForks` or reliably rank peak memory. The full Preact suite ran different tests across environments.

This study and the next one used an earlier release build on Linux arm64 with Node 26.15.0 and three workers. The six-file run used Preact `05d9e9bfb`, Vitest 5.0.0 and happy-dom 20.9.0.

Results varied by workload and build. In an earlier comparison at `8f0f758` with both DOMs on `vmThreads`, native-dom took 17% longer on Preact and 6% longer on Radix UI.

### Managed forks vs isolated threads and Chromium

In a separate study with Vitest's usual file order, only three of 18 comparisons ran matching workloads without errors. All three used `nativeDomBrowser()`. None of the plain Node comparisons qualified. On Directus the managed forks reported the same 118,878 passes as isolated forks but exited with four unhandled errors.

Each row shows the median percentage change over four rounds, using the average of two managed installs in each round. The isolated threads ran the same browser plugin with one worker per file. Chromium ran through Playwright.

| Suite      | Compared with      | Wall time | CPU time | Peak PSS |
| ---------- | ------------------ | --------: | -------: | -------: |
| Umbraco.UI | Chromium           |    −22.1% |    −2.3% |   +33.7% |
| Umbraco.UI | Isolated `threads` |    −31.2% |   −36.3% |  +214.6% |
| Preact     | Isolated `threads` |    −40.5% |   −47.8% |  +104.4% |

Managed forks finished sooner and used more peak memory in all three comparisons. On Umbraco.UI the memory gap with Chromium ranged from 24% to 44%. Chromium ran one extra Preact test, so the table omits that pair.

### Vue core by pool

These are medians of three runs at `0f0b83f`. The realm column uses `vmThreads` for the unit and per-file tests and `realmPool()` for e2e-browser.

| Project           | jsdom or Chromium       | native-dom, threads    | native-dom realm       |
| ----------------- | ----------------------- | ---------------------- | ---------------------- |
| unit-jsdom        | 498/498, 12.4 s, 564 MB | 492/498, 4.8 s, 410 MB | 492/498, 2.8 s, 660 MB |
| 11 per-file specs | 549/549, 5.1 s, 578 MB  | 549/549, 3.1 s, 458 MB | 549/549, 2.3 s, 576 MB |
| e2e-browser       | 88/88, 17.9 s, 1535 MB  | 88/88, 17.5 s, 1996 MB | 88/88, 16.1 s, 1959 MB |

The first column is jsdom, or Chromium 154 for e2e-browser. On unit-jsdom realm mode saved 2 s for about 250 MB more peak memory.

### Memory and isolation

- **Out of memory without settings.** Earlier runs exhausted memory on element-web and n8n, as happy-dom did on VM pools. The [managed pool](design/realm-mode.md#managed-forks) checks memory between files. Its thresholds can't prevent a spike during a file.
- **Suites that keep realms alive.** On Supabase Studio (0f0b83f, `vmForks`) no realm was freed: msw's `BroadcastChannel` and undici's `Request` signal listeners kept every realm reachable, a worker's heap grew about 42 MB per file, and the full suite was killed after about 250 files at 13.3 GB peak. On a 123-file subset, one run per side (two for the vm pools):

  | Subset, 123 files   | Wall      | Peak PSS     |
  | ------------------- | --------- | ------------ |
  | jsdom, forks        | 165 s     | 1320 MB      |
  | native-dom, forks   | 102-109 s | 1081-1139 MB |
  | native-dom, vmForks | 94-107 s  | 5521-5550 MB |
  | jsdom, vmForks      | 71-72 s   | 6632-6809 MB |

  Since bda5712 the realm pools close those channels and listeners at teardown. A prototype of that fix ran the full suite in 264 s at 2,710 MB peak (one run), against 399 s on `forks`.

- **Compare pass counts first.** Vitest's vm pools share Node built-ins and `process.env` across files, and `threads`-based pools share the time zone.

## Changes that didn't help

Tried, measured and rejected:

- An earlier worker reuse experiment (`9674d95`) reached up to 1.97x Chromium's speed, but pass counts changed. Its options were removed and now throw. The current managed pool gives each native-dom file a fresh realm.
- `isolate: false` with `@native-dom/vitest/reset`: still documented but not recommended, since only Vuetify kept the same passing tests.
- Node's compile cache as a default: 3-10% faster but +56-65 MB and a miscompile on Node 22 and 24, so it is left to the project (6d18f2f, [why](design/vitest-integration.md#what-native-dom-sets-by-default)).
- Raising realm limits to 1,024 MiB RSS / 768 MiB heap: base-ui-solid's peak went above Chromium's with no speed gain (d859282).
- A fixed cap of four `realmPool()` workers: on a 16-core M4 Max at `4b5e9043`, 12 workers ran Directus about 2x faster and Vuetify in 22% less wall time, at about twice the peak memory, so the cap now follows the machine (1c9d82a). V8's memory saver mode cut peak footprint 42-50% but doubled Element Web's wall time. See [Worker count](design/realm-mode.md#worker-count).
- Limiting `RAYON_NUM_THREADS` and `TOKIO_WORKER_THREADS` instead of workers: no change beyond noise ([worker count](design/realm-mode.md#worker-count)).
- Deferring window accessors to first use: about 3 ms less setup per file, no end-to-end change ([per-file setup](design/realm-mode.md#per-file-setup)).
- A GC-time budget for the realm hints: no single share fit every suite ([effect of the hints](design/realm-mode.md#effect-of-the-hints)).

## Targets

- **Node mode.** The target is to spend at most a quarter of happy-dom's time on environment setup and DOM work in every suite. In the [run 49610150164](https://github.com/Dunqing/monitor-native-dom/actions/runs/49610150164), four of 13 valid project-pool profiles met it (Element Plus, GitButler, tldraw editor and VueUse).
- **Browser mode.** The target is 1.5× Chromium's speed on both Vuetify and bits-ui. Neither produced a valid comparison in run 49610150164: Vuetify didn't report, and bits-ui ran different tests on the two sides.
