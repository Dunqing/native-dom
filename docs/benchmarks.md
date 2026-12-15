# Benchmarks

- [Node mode](#node-mode-real-world-suites). With each project's worker settings, happy-dom took 1.15-1.54× as long as native-dom across 10 valid comparisons. jsdom took 1.11-2.39× as long across 11. The other 21 comparisons failed the workload or run checks.
- [Worker reuse](#realm-mode). Of 11 Vitest suites with results for both native-dom pools, 10 finished sooner with `realmPool()`. Peak memory increased in 10. Svelte took slightly longer and TanStack Lit Query used about the same memory.
- [Browser mode](#browser-mode-vs-chromium). The choice of pool reversed the Preact result. Isolated threads used less memory than Chromium but took longer. Managed forks, which turn off per-file isolation, finished sooner on all four projects, with more memory than Chromium on Preact and Umbraco.UI and less on Bootstrap and VueUse.

## How we measure

The [full run](https://github.com/Dunqing/monitor-native-dom/actions/runs/49318076056) used native-dom `eba6ce61c`. A [targeted rerun](https://github.com/Dunqing/monitor-native-dom/actions/runs/49333323119) used `198161fc4` after fixes to the benchmark harness. Both used release builds on Linux GitHub Actions runners with Node 26.13.1. Compare columns within a row. Each project ran on its own runner.

The [archived results](https://github.com/Dunqing/monitor-native-dom/blob/fe59da95abd9a90ad481909bcdc170c98e9e4272/results.json) include failed comparisons and the reasons for excluding them. Of 93 comparisons across 30 entries in the full run, 43 qualified (21 on the original Node worker settings, 20 with managed forks and two against Chromium). A pair needs complete, passing runs on the same workload. Vitest checks test identities and outcomes. Jest checks counts. One reference can fail while another qualifies. A dash means no valid comparison was available. The comparisons left out include some where native-dom was slower: in the full run happy-dom finished Ariakit, Lexical and Svelte sooner or in about the same time, and the daily run on `main` on Dec 15 shows the same for those three. See the [dashboard](https://monitor-native-dom.void.app/) for other runs, including the daily run on `main`, and monitor-native-dom's [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) for local measurements.

The Node 26 tables show **median wall time / median peak memory** for each configuration. Peak memory sums proportional set size (PSS) across the process tree, including Chromium's processes. For the rows shown, the harness warmed each configuration once and rotated the order of timed runs. A second install of the same native-dom build estimates variation on the project pool or browser `threads`. There is no separate A/A control for managed forks. Treat small differences as inconclusive.

## Node mode: real-world suites

In the full run (`eba6ce61c`), the project pool column uses the same worker settings as happy-dom and jsdom. Only the `realmPool()` column changes how native-dom runs the files. The references keep their original pool.

| Suite                | Pool      | Passed | Rounds | native-dom, project pool | native-dom, `realmPool()` |         happy-dom |              jsdom |
| -------------------- | --------- | -----: | -----: | -----------------------: | ------------------------: | ----------------: | -----------------: |
| Element Plus         | `forks`   |   2406 |      2 |        53.12 s / 1201 MB |         31.89 s / 2019 MB | 79.67 s / 1700 MB |  88.16 s / 1462 MB |
| GitButler            | `forks`   |    454 |      5 |         10.00 s / 621 MB |          5.09 s / 1333 MB |  13.96 s / 623 MB |   15.40 s / 683 MB |
| Mantine              | Jest      |  15084 |      2 |        93.92 s / 2075 MB |                         – |                 – | 104.25 s / 2085 MB |
| Radix UI             | `forks`   |   1162 |      5 |         12.95 s / 533 MB |          9.45 s / 1234 MB |  16.99 s / 605 MB |   26.97 s / 780 MB |
| Svelte               | `forks`   |   8457 |      2 |        31.98 s / 1306 MB |         33.08 s / 1407 MB |                 – |  38.10 s / 1300 MB |
| TanStack Lit Query   | `forks`   |    307 |      5 |          4.23 s / 644 MB |           3.69 s / 639 MB |   4.99 s / 668 MB |                  – |
| TanStack React Query | `forks`   |    447 |      5 |          7.43 s / 653 MB |          4.17 s / 1243 MB |   9.28 s / 690 MB |   11.61 s / 791 MB |
| TanStack Solid Query | `forks`   |    259 |      5 |          3.71 s / 510 MB |           2.87 s / 732 MB |   5.13 s / 464 MB |    7.22 s / 714 MB |
| Tiptap               | `forks`   |   2562 |      2 |         28.03 s / 642 MB |         14.73 s / 1342 MB |  41.43 s / 624 MB |   59.06 s / 669 MB |
| tldraw editor        | `threads` |   1185 |      5 |         11.20 s / 636 MB |          5.75 s / 1296 MB |  17.24 s / 585 MB |   26.82 s / 781 MB |
| tldraw UI            | `threads` |    314 |      2 |        33.55 s / 1272 MB |         27.78 s / 2087 MB | 38.63 s / 1931 MB |  45.13 s / 1495 MB |
| VueUse               | `forks`   |    900 |      5 |         18.37 s / 526 MB |          6.74 s / 1645 MB |  24.04 s / 525 MB |   35.19 s / 735 MB |

On VueUse, reusing workers cut the median from 18.37 s to 6.74 s and raised peak PSS from 526 MB to 1,645 MB. On Svelte the two medians differed by about 3%, within the variation seen between installs. [Compare both pools on your suite](agents.md#compare-vitest-worker-pools) before choosing one.

In the **targeted rerun** (`198161fc4`), React Hook Form passed on all three DOMs. The gap between native-dom and happy-dom was smaller than the variation between the two native-dom installs. Nuxt UI still failed the workload check.

| Suite           | Pool | Passed | Rounds | native-dom, project pool | native-dom, `realmPool()` |        happy-dom |            jsdom |
| --------------- | ---- | -----: | -----: | -----------------------: | ------------------------: | ---------------: | ---------------: |
| React Hook Form | Jest |   1985 |      5 |         8.92 s / 1233 MB |                         – | 9.05 s / 1358 MB | 9.40 s / 1321 MB |

## Earlier case studies

The following studies used different release builds and runners. Pass counts sometimes differed between environments. These timings are excluded from the Node 26 tables. Vue core used Node 22, Supabase Studio Node 26.15.0 and VS Code Node 24.22.3, each on four cores.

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

In the full run (`eba6ce61c`) on the original worker settings, happy-dom's own cost was 1.67-5.34× native-dom's across nine valid profiles. jsdom's was 1.99-12.17× across 11. The gaps in wall time were smaller because both sides still loaded the application's modules and ran its tests.

With Vitest's default isolated forks, each test file starts a fresh worker with an empty module graph. Loading modules took 62-74% of worker CPU under native-dom, against native-dom's own 1.6-1.8% (1eb1fe0). Environment setup cost about 75 ms per file against happy-dom's ~316 ms and jsdom's ~898 ms (38230ac).

Those measurements apply to isolated workers. They don't set a ceiling for managed forks, which can reuse compiled code. See [performance tuning](diagnostics.md#performance-tuning) for worker and runtime settings.

## Browser mode vs Chromium

The benchmark runs the browser API through `nativeDomBrowser()` in Node with layout enabled, and through Playwright in Chromium. Each row covers five timed rounds per configuration. Only Bootstrap qualified in the full run. The other three rows come from the targeted rerun.

| Project    | Build       | Passed | native-dom, `threads` | native-dom, `realmPool()` |          Chromium |
| ---------- | ----------- | -----: | --------------------: | ------------------------: | ----------------: |
| Bootstrap  | `eba6ce61c` |   1664 |      14.84 s / 518 MB |         12.75 s / 1031 MB | 19.91 s / 1162 MB |
| Preact     | `198161fc4` |   1486 |      14.08 s / 658 MB |          7.78 s / 1198 MB |  9.84 s / 1067 MB |
| Umbraco.UI | `198161fc4` |   1122 |      11.18 s / 733 MB |          7.46 s / 1635 MB |  8.58 s / 1484 MB |
| VueUse     | `198161fc4` |    741 |      12.16 s / 401 MB |          6.56 s / 1069 MB | 11.59 s / 1475 MB |

In the rerun, managed forks finished sooner than Chromium on all three projects. Peak PSS was higher on Preact and Umbraco.UI and lower on VueUse. Isolated threads used less memory but took longer on all three. VueUse excluded the IndexedDB and WebSocket fake-timer files from every timed configuration. See [compatibility](compatibility.md#browser-mode) for earlier whole-project results.

### Why small files are slower than in Chromium

An isolated Node worker loads the runtime for each file. Chromium can open a new iframe in an existing process. In an earlier Node 22 study at `2ea2d75`, those steps took about 172 ms and 6-10 ms respectively. Managed forks reuse compiled code across files, so the isolated-worker cost doesn't apply to every file.

### Vue Transition e2e

Vue core's e2e-browser project (88 tests, 0f0b83f, medians of 3) passes in full on both, in 17.5 s and 1,996 MB on native-dom against 17.9 s and 1,535 MB on Chromium 154.

The memory gap is three tests that build an array of 30 million objects, 1,373 MB in Node without pointer compression against 687 MB in Chrome; without them native-dom peaks at 335 MB against Chromium's 820 MB.

## Realm mode

[Realm mode](getting-started.md#realm-mode) lets a worker reuse compiled code across native-dom files. The [Node](#node-mode-real-world-suites) and [browser](#browser-mode-vs-chromium) tables above compare managed forks with other pools on Node 26. The earlier studies below predate the plugins' switch to `realmPool()` (001f02f) and, except where noted, the release of realm host handles at teardown (bda5712). Results for Vitest's `vmThreads` and `vmForks` describe those pools specifically.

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
- Node's compile cache as a default: 3-10% faster but +56-65 MB and a miscompile on Node 22 and 24, so it is left to the project.
- Raising realm limits to 1,024 MiB RSS / 768 MiB heap: base-ui-solid's peak went above Chromium's with no speed gain.

## Targets

- **Node mode.** The target is to spend at most a quarter of happy-dom's time on environment setup and DOM work in every suite. In the full run (`eba6ce61c`), four of nine valid project-pool profiles met it (Element Plus, GitButler, tldraw editor and VueUse). TanStack Lit Query had valid timings but an invalid CPU profile.
- **Browser mode.** The target is 1.5× Chromium's speed on both Vuetify and bits-ui. Neither produced a valid comparison in the full run. Both had test failures and mismatched workloads.
