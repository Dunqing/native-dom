# t986: does Vitest's full bundle mode make native-dom's browser mode faster?

**Answer: no.** With bundling on, native-dom's browser mode got slower on both suites that ran: Preact +24% wall and umbraco-ui +5.5%. Those numbers already include a prototype fix to Vite; with stock Vite, Preact was +178%. Chromium got faster on both (−10% and −16%), so native-dom's standing against Chromium gets worse. Getting a third, larger suite (Vuetify) to run at all needs changes to the project's own Vite plugins, and it fails on Chromium as well. **Recommendation: do nothing for 5.2.** Re-measure when Vite stops re-transforming bundled chunks on every request and the module runner stops fetching a chunk again for each chunk that imports it. The scripts here rerun that measurement in about 15 minutes per suite.

All numbers are container numbers, taken one run at a time:

- Machine: 4 vCPU, 15 GB, Linux 6.18, Node v22.24.0.
- native-dom: `dab0f4b`, packed and installed through monitor-native-dom `76cb650`'s `bench:real:install`. Release binding with stylo and layout, md5 `56d1cdd1`.
- Vitest: `872d4b5`, the main branch after #11740 (`93d4271`), taken from pkg.pr.new (its version string reads `5.2.0-beta.3`). No beta on npm contains #11740. The same tarballs were used for every side and every suite (`scripts/use-vitest-872d4b5*.sh`).
- Vite: 8.4.6.
- Chromium: Playwright's headless shell r1243.
- Suites: preact `05d9e9b`, umbraco-ui `7aa9032`, vuetify `9a5ca3b`.

## Does native-dom run from the bundle?

Yes, and it needed no change in native-dom. With `experimental: { bundledDev: true }`, `nativeDomBrowser()` projects build a bundle for the `client` environment and their workers run it.

- **The files enter the bundle.** Vitest's `setupBundledEnvironmentsInput()` can't tell the Vite environment of a custom environment such as native-dom's, so it adds the test files and setup files (including `fetch-ahead.js` and `setup.js`) to every bundled environment's input.
- **The bundle is what runs.** A trace of every fetch that reaches the server (probe 1 in `probes.md`) shows the workers requesting the entries from the bundled `client` environment. The server answers with chunks: `dist/assets/fetch-ahead.js`, `setup.js`, `<test>.js` and `rolldown-runtime-*.js`. Unbundled, the same run fetches `/src/...` modules one by one.
- **Same tests pass.** The minimal project (`minimal/`) passes on Chromium and on native-dom with bundling on and off. So does every suite below, once the fixes listed under "What breaks" are applied.

## Results

Wall times are medians over 5 measured rounds after 1 warmup, with the order rotated each round. The range is min–max. CPU is user + sys time of the whole process tree. PSS is the peak for the whole tree. The per-file columns are means per test file in ms, from Vitest's file tasks (`scripts/phase-reporter.mjs`):

- **env**: `environmentLoad`.
- **fetch**: the time spent waiting for fetches during setup and collect.
- **eval**: the rest of setup and collect.
- **tests**: the test run itself.

The sides:

- **nd**: native-dom; **cr**: Chromium.
- **on** / **off**: bundling on or off.
- **on** with native-dom: uses prototype A, a cache of Vite's per-chunk transform. Without it, see **on-stock**.
- **on-stock**: stock Vite 8.4.6.
- **on-dd**: on, plus prototype F, a native-dom change that dedupes chunk fetches.
- **off-aa**: an A/A copy of off.

### Preact (105 files, 1484 passing tests, Vitest `pool: 'threads'`)

| side        | wall median | range       | CPU    | peak PSS | env  | fetch | eval | tests | bundle build |
| ----------- | ----------- | ----------- | ------ | -------- | ---- | ----- | ---- | ----- | ------------ |
| nd-off      | 7.27 s      | 7.20–7.62   | 21.4 s | 321 MB   | 36.0 | 5.0   | 32.4 | 29.9  | –            |
| nd-off-aa   | 7.33 s      | 7.11–8.25   | 21.5 s | 331 MB   | 35.2 | 5.1   | 32.8 | 30.2  | –            |
| nd-on       | 9.02 s      | 8.79–9.51   | 24.9 s | 670 MB   | 39.3 | 22.2  | 29.0 | 30.3  | 1249 ms      |
| nd-on-stock | 20.18 s     | 20.06–21.73 | 46.1 s | 762 MB   | 82.8 | 215.1 | 46.6 | 30.0  | 1222 ms      |
| cr-off      | 5.20 s      | 5.04–6.33   | 8.3 s  | 1148 MB  |      |       | 15.9 | 17.6  | –            |
| cr-on       | 4.66 s      | 4.55–4.90   | 6.6 s  | 1131 MB  |      |       | 11.9 | 16.6  | 1267 ms      |

- **One file** (`render.test.jsx`, 177 tests), 5 rounds:

  | side   | wall   | bundle build |
  | ------ | ------ | ------------ |
  | nd-off | 0.97 s |              |
  | nd-on  | 1.37 s | 413 ms       |
  | cr-off | 1.81 s |              |
  | cr-on  | 1.57 s | 502 ms       |

  Building the bundle up front costs most on a single file.

- **Cold caches**, 3 rounds: Vite's cache dir and Vitest's module caches were removed before each run.

  | side   | wall        | notes                    |
  | ------ | ----------- | ------------------------ |
  | nd-off | 8.12–8.54 s | fetch wait 32–36 ms/file |
  | nd-on  | 8.43–8.75 s | build 1.10–1.17 s        |
  | cr-off | 5.16–5.23 s |                          |
  | cr-on  | 4.44–4.59 s | build 1.21–1.26 s        |

  Vite's bundled dev keeps no persistent cache, so a cold bundle build takes as long as a warm one. Cold is where bundling comes closest on native-dom, because the unbundled side loses its fs module cache.

### umbraco-ui (87 files, 1122 passing tests, `realmPool()`)

| side      | wall median | range     | CPU    | peak PSS | env  | fetch | eval | tests | bundle build |
| --------- | ----------- | --------- | ------ | -------- | ---- | ----- | ---- | ----- | ------------ |
| nd-off    | 7.48 s      | 7.38–7.69 | 21.3 s | 785 MB   | 14.7 | 6.6   | 50.3 | 139.5 | –            |
| nd-off-aa | 7.61 s      | 7.32–7.82 | 21.6 s | 904 MB   | 14.8 | 7.2   | 49.0 | 139.7 | –            |
| nd-on     | 7.89 s      | 7.55–8.03 | 21.8 s | 1019 MB  | 15.4 | 40.6  | 32.3 | 130.8 | 351 ms       |
| nd-on-dd  | 7.68 s      | 7.57–7.81 | 21.2 s | 1205 MB  | 16.6 | 31.6  | 32.4 | 129.9 | 354 ms       |
| cr-off    | 7.65 s      | 7.63–7.69 | 8.1 s  | 1164 MB  |      |       | 36.3 | 121.8 | –            |
| cr-on     | 6.46 s      | 6.35–6.54 | 5.4 s  | 1204 MB  |      |       | 23.7 | 114.7 | 432 ms       |

The bundled side here uses prototypes A, B and E, and C for both browsers (see "What breaks"). Without B, C and E it doesn't pass.

### Where native-dom's time goes

- **Evaluation gets cheaper.** Per file, umbraco-ui drops 50 → 32 ms and Preact 32 → 29 ms: there are fewer, larger modules to instantiate.
- **Fetch wait grows, and outweighs it.** Per file, Preact goes 5 → 22 ms and umbraco-ui 7 → 41 ms. The bundle build (0.35–1.25 s) comes on top of that.
- **Environment setup and test time don't change.** umbraco-ui's tests are about 9 ms/file faster bundled, inside its spread.

The fetch wait has two causes.

1. **Vite re-transforms chunks for every request.** Vite 8.4.6's `fetchBundledModule` runs `ssrTransform` on the whole chunk, re-parses its source map and re-inlines it, for every request, with no cache. Preact makes 2542 bundled fetches per run, and its 305 KB setup chunk is transformed once per file. This is why nd-on-stock takes 20 s. Prototype A caches the result per build generation and chunk, which brings Preact from 20.2 s to 9.0 s.
2. **Shared chunks are fetched once per importer.** Chunks import each other by relative id (`./rolldown-runtime-*.js`), and both Vite's module runner and native-dom's fetch-ahead key those per importer. So a file fetches a shared chunk again for every chunk that imports it. On umbraco-ui that is 6505 server fetches for 87 files, 1747 of them the rolldown runtime. The unbundled side asks for each module once, mostly answered from the fs module cache. Prototype F keys relative chunk ids by their resolved file in native-dom's rpc wrapper, about 25 lines. It cuts the fetches to 3833 and the fetch wait to 32 ms/file: −0.2 s wall, which brings the bundled side inside the A/A spread (7.68 s against 7.48 / 7.61 s) but still not faster than unbundled. A fix in the module runner, which would cover jsdom and happy-dom too, would do better than a wrapper.

### Against Chromium

The table gives Chromium's wall time divided by native-dom's. Above 1 means native-dom is faster.

| suite      | both off | both on | native-dom off, Chromium on |
| ---------- | -------- | ------- | --------------------------- |
| Preact     | 0.72     | 0.52    | 0.64                        |
| umbraco-ui | 1.02     | 0.82    | 0.86                        |

On umbraco-ui with prototype F, "both on" is 0.84.

Chromium gains for the same reason native-dom loses: in the browser, a chunk is one HTTP request that the page caches. Chromium has no module runner, no `ssrTransform` and no per-importer refetch, so its per-file evaluation drops (Preact 16 → 12 ms, umbraco-ui 36 → 24 ms) and nothing grows to offset it. A project that turns bundling on for Chromium would widen the gap to native-dom even if native-dom stayed unbundled (last column).

### Memory

Native-dom's peak PSS rises with bundling: Preact 321 → 670 MB, umbraco-ui 785 → 1019 MB (the A/A side varies 785–904 MB there). The main process keeps the whole bundle and its source maps in memory, and the workers get each chunk with an inline source map. Chromium's peak barely changes (1148 → 1131 and 1164 → 1204 MB).

## What breaks

The first two items are needed on every browser; the rest affect native-dom only.

- **Module mocking.** Vitest refuses `vi.mock`, `vi.importActual`, `vi.resetModules` and namespace spies in a bundled environment. Among the browser suites, these are ruled out by it:

  | suite         | files using it |
  | ------------- | -------------- |
  | base-ui-solid | 31             |
  | vueuse        | 6              |
  | bits-ui       | 1              |
  | vuetify       | 1              |

  Preact, umbraco-ui and bootstrap use none. Preact's `vi.spyOn(options, ...)` spies on an object, not a namespace. Trilium wasn't checked.

- **Project build and plugin config leaks into the dev bundle.**
  - umbraco-ui's library build (`build.lib`, `rolldownOptions.external: [/^lit/, /^culori/]`, `preserveModules`) shapes the test bundle. On Chromium, 86 of 87 files fail with `Failed to resolve module specifier "lit"`. On native-dom the externals load through Node instead. The fix (C) drops `build` for bundled runs.
  - Preact's own `rename-mangle-properties` plugin Babel-parses `__vitest_orchestrator__.html`, which the bundle sends through `transform`, and Chromium fails to build. The fix (D) skips `.html` ids.
  - Vuetify fails in every file on both browsers, and I didn't fix it.
    - native-dom: `describe is not defined`, because the `unplugin-auto-import` globals aren't injected.
    - Chromium: `Vue is not defined` in its setup file.
  - Vuetify also needs Vite 7 → 8.
  - Each of these is the project's to fix, not native-dom's.
- **CSS imports, Vite side (E).** A bundled CSS module calls `hot.accept()` and `hot.prune()` unconditionally. Vite's module runner returns no hot context when HMR is off, so the file fails at load with `Cannot read properties of undefined (reading 'accept')`. This affects every module-runner environment (native-dom, and jsdom or happy-dom with `test.css` on). Prototype E returns a no-op context. umbraco-ui's `menu-item.test.ts` imports a `.css` file.
- **CSS imports, Vitest side (B).** The bundle imports Vite's client by its file path for `updateStyle`. Vitest only maps `/@vite/client` and `bundledDevClient.mjs` to its stub, so Node loads the real client and fails with `Cannot find package '@vite/env'`. Prototype B maps the file path to the stub too.
- **External dependencies.** In native-dom's bundle, the dependencies Vitest externalizes for the module runner stay outside the bundle and load through Node in every realm, as they do unbundled. These include `vitest` itself, `chai`, `prop-types`, `lit`, `culori` and `axe-core`. Inlined ones, such as the Vitest browser client and `preact` in the minimal project, are bundled. Chromium's bundle includes all of them.
- **Each realm loads its own chunks.** Each file's realm fetches and evaluates every chunk it imports, because the fetch counts are per file. Whether V8's isolate compilation cache reuses the compiled code across realms wasn't measured.
- **No conflicts in native-dom's own parts.** I found none with fetch-ahead, the rpc wrapper, `readCachedModule`, the client optimizer or `deps.inline`.
  - Bundled chunks don't go through Vitest's fs module cache, so `readCachedModule` has almost nothing to read. On umbraco-ui, Vitest's summary reports 1 module from disk with bundling on and 387 with it off.
  - fetch-ahead still runs: its requests appear in the trace. Its per-importer keys are cause 2 above.
  - The pass sets matched on every suite that ran.
- **Vitest version, not bundling.** Preact's two `portals.test.jsx` failures (`Invalid Chai property: toHaveBeenCalled`) come from moving the suite from Vitest 5.0.0 to `872d4b5`. They fail on all sides; one cold Chromium run passed them.

## What native-dom would need

Support itself would be small:

- a line in the browser-mode docs on the mocking limits;
- possibly prototype F (about 25 lines in `vitest-internals.ts`, with a test).

That would not make bundling worth turning on, though. Even with A, B, E and F, native-dom is no faster bundled than unbundled. The changes that matter are upstream:

- **Vite:** cache `fetchBundledModule`'s transform per chunk (A).
- **Vite:** return a no-op hot context in module runners without HMR (E).
- **Vite or Vitest:** resolve relative chunk ids before the runner's cache, so a chunk is fetched once per realm.
- **Vitest:** map Vite's client file path to `/@vite/client` (B).

Per the brief, nothing was posted upstream.

## Recommendation

Do nothing in 5.2, and don't add an opt-in. Bundling costs native-dom 5–24% on the suites that run, and up to 2.8x on stock Vite. It needs upstream fixes before a project that imports CSS can run at all, and it helps Chromium more than native-dom. Re-measure once Vite 8.5 or Vitest 5.2 ship. `scripts/time-sides.mjs` and the configs here rerun it. Step 4, Node mode with `nativeDom()`, was skipped because step 2 showed no gain.

## Files

- `minimal/`: the minimal project.
- `configs/<suite>/`: the bundle-toggle wrappers and the suite manifest diffs.
- `scripts/`:
  - `time-sides.mjs` (the timing runner), `phase-reporter.mjs`, `summarize.py`, `cold.sh`;
  - `use-vitest-872d4b5*.sh`, which move a checkout to Vitest `872d4b5`.
- `probes.md`: every change to installed packages, with prototypes A–F.
- `patches/`: their diffs.
- `data/`: results, summaries and per-file phases for each run.
  - `vuetify-check/` has only the unbundled native-dom run's `results.json`. The two failing bundled runs (native-dom 53.8 s, Chromium 8.4 s, both failing in every file) are in the tail logs.
  - For the Vuetify runs, bundled native-dom's phases were 272 ms/file of fetch wait and a 4.0 s build, against 91 ms unbundled. Evaluation stopped at the first `describe`.
