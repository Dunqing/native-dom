# t987: does Vitest PR #12443 make full bundle mode worth supporting in native-dom's browser mode?

**Answer: no, and t986's conclusion stands.** #12443 removes the cost that made bundling ruinous: with it, Preact bundled goes from 2.71x native-dom's unbundled time to 1.25x. That is the same as t986's Vite prototype A (1.24x), so the PR replaces A. But bundling is still slower or no faster on every suite: Preact +25%, bootstrap +69%, umbraco-ui −4% (inside the A/A spread). Chromium still gains more from bundling than native-dom does (Preact −13%, umbraco-ui −17%), so native-dom's ratio against Chromium gets worse with bundling on. The worker-side chunk reuse in the PR works in native-dom's realms, but native-dom's fetch-ahead defeats it. A 6-line fix (prototype G) restores it and halves the server fetches, but it doesn't change wall time. The remaining cost is mostly the initial bundle build, which sits on the critical path of every run. **Recommendation for 5.2: no opt-in and no native-dom change.** Keep G on the shelf, and re-measure when Vite can cache the dev bundle across runs.

All numbers are container numbers, one run at a time.

- **Machine:** 4 vCPU Intel Xeon @ 2.80 GHz, 15 GB, Linux 6.18.44, Node v22.24.0. This container is about 60% slower than t986's: Preact unbundled is 11.81 s here and was 7.27 s there. Compare t986 and t987 by ratios within each run, not by seconds.
- **native-dom:** `dab0f4b`, built here with monitor-native-dom `76cb650`'s `scripts/build-native-dom.sh` and installed with `bench:real:install`. The binding is a release build with stylo and layout, md5 `86ea3b99`. t986's had md5 `56d1cdd1` from another target dir; release builds aren't byte-identical across target dirs.
- **Vitest, PR side (every main side):** `872d4b5` with #12443's only commit `6d0c9e9` cherry-picked on top. It applied cleanly, giving local commit `6426355`, built and packed here because pkg.pr.new has no build of the PR. The PR head hasn't moved, and the PR is unmerged; main is still `872d4b5`. The build adds environment-gated probes and prototype B, all inert unless their variable is set (`patches/vitest-pr-build-probes.diff`).
- **Vitest, `-872` side:** the pkg.pr.new tarballs of `872d4b5`, as in t986, with t986's fetch-trace probe. A local build of `872d4b5` differs from them in one darwin-only debug line, so the two builds compare.
- **Vite:** 8.4.6. 8.5.0-beta.0 was checked for E.
- **Chromium:** Playwright's headless shell r1243, linked for each revision the suites expect.
- **Suites:** preact `05d9e9b`, umbraco-ui `7aa9032`, bootstrap `ace67b7`.

**Why the PR was rebuilt on `872d4b5`.** The PR's base, `aafd4c2`, is 6 commits behind `872d4b5`. The 872d4b5 commits it lacks are:

- `5c4d51d`: browser `vi.importActual` from helper files;
- `6145b11`: dependency updates;
- `67ef71f`: don't retain finished runners;
- `fc6cbef`: CI chore;
- `93f9936`: `VITEST_NO_AGENT`;
- `872d4b5`: limit compile cache writes.

Two of them touch runtime memory and the compile cache. Cherry-picking the PR onto `872d4b5` keeps the PR the only difference from t986's Vitest and from the `-872` side.

## What #12443 changes

- **Server side: a transform cache in Vitest.** `BundledTransformCache` is keyed by chunk name, etag and build generation, so Vite's `fetchBundledModule` runs once per chunk instead of once per request. t986's prototype A did the same inside Vite.
  - It works on native-dom. Per traced run, Vite transformed 128 chunks for Preact's 2655 bundled fetches, 155 for umbraco-ui's 6330 and 74 for bootstrap's 1975.
  - None of the fetches were "uncached", meaning ones the cache can't key.
- **Worker side: chunk reuse in Vitest's module runner.** `VitestModuleRunner.cachedModule()` resolves a relative chunk id (`./rolldown-runtime-*.js`) against its importer. When it finds a loaded chunk, it doesn't request the chunk again. t986's prototype F did this in native-dom's rpc wrapper.

## Fetches per run (step 3)

These are fetches that reached Vitest's server, from one traced run per side (`T986_TRACE`).

| suite      | side                         | all fetches | bundled | rolldown runtime | t986 (bundled / runtime) |
| ---------- | ---------------------------- | ----------- | ------- | ---------------- | ------------------------ |
| Preact     | nd-on-872 (no PR)            | 2866        | 2760    | 1072             | 2542 / –                 |
| Preact     | nd-on (PR)                   | 2761        | 2655    | 967              |                          |
| Preact     | nd-on, no fetch-ahead (diag) | 1180        | 1074    | 105              |                          |
| Preact     | nd-on-dd (PR + G)            | 1396        | 1290    | 105              |                          |
| umbraco-ui | nd-off                       | 2922        | 0       | 0                |                          |
| umbraco-ui | nd-on (PR)                   | 6418        | 6330    | 1660             | 6505 / 1747              |
| umbraco-ui | nd-on, no fetch-ahead (diag) | 2246        | 2158    | 87               |                          |
| umbraco-ui | nd-on-dd (PR + G)            | 3572        | 3484    | 87               | (F: 3833)                |
| bootstrap  | nd-on (PR)                   | 2019        | 1975    | 624              |                          |

Preact has 105 files and umbraco-ui 87.

- **The PR's reuse works in native-dom's realms.** With fetch-ahead turned off (a diagnostic, `T987_NO_AHEAD=1`), each file fetches the rolldown runtime exactly once, through `realmPool()` on umbraco-ui as well.
- **native-dom's fetch-ahead defeats it.** Fetch-ahead fetches every static import of every chunk the server returns. It keys a relative id by its importer, so it requests a shared chunk once per importing chunk, before the runner would have skipped it. The runner then never asks for those requests, so they are wasted server work: the runtime is fetched 967 times on Preact instead of 105.
- **Prototype G**, about 6 lines in the installed `vitest-internals-2e606721.js` (`patches/native-dom-vitest-internals-G.diff`), sides ending in `-dd`, has two parts:
  1. It keys a relative chunk id by the file it resolves to, so fetch-ahead fetches a shared chunk once per realm, and the runner's first request matches it.
  2. It skips a chunk the runner has already loaded (`state.evaluatedModules`, the check #12443 makes). Without this part, chunks loaded before the wrapper was installed (fetch-ahead.js's own imports) were fetched again: 210 runtime fetches on Preact instead of 105.

  With G, the runtime is fetched once per file. Bundled fetches drop to 1290 on Preact and 3484 on umbraco-ui, about half of stock.
- **G doesn't make bundling faster** (below), so it isn't worth landing until bundling is.

## Results (step 2)

The method is t986's (`scripts/time-sides.mjs`):

- One warmup, then 5 interleaved rounds with the order rotated each round.
- An A/A side, and one run at a time.
- Wall time, CPU (user + sys of the whole tree) and the tree's peak PSS.
- Per-file means from Vitest's file tasks, in ms. **fetch** is the time waiting for fetches during setup and collect, and **eval** is the rest of setup and collect.
- The bundle build time, from a Vite probe.

**This host's noise is correlated within a round.** For example, round 5 of umbraco-ui was fast for every side. So next to each median, the tables give **paired**: the median over rounds of the side's wall time divided by nd-off's in the same round (`scripts/paired.py`).

The sides:

- **nd**: native-dom; **cr**: Chromium.
- **on** / **off**: bundling on or off.
- Every main side runs the PR build.
- **-872**: Vitest `872d4b5` with no prototypes (t986's "on-stock").
- **-dd**: with prototype G.
- **off-aa**: an A/A copy of off.

### Preact (105 files, 1484 passing tests, the same set on every side)

| side      | wall median | range       | paired | CPU    | peak PSS | env   | fetch | eval | tests | bundle build |
| --------- | ----------- | ----------- | ------ | ------ | -------- | ----- | ----- | ---- | ----- | ------------ |
| nd-off    | 11.81 s     | 10.78–13.00 | 1      | 35.0 s | 340 MB   | 58.0  | 7.5   | 53.4 | 45.9  | –            |
| nd-off-aa | 12.17 s     | 11.14–12.90 | 1.031  | 36.0 s | 340 MB   | 60.3  | 7.7   | 55.9 | 46.6  | –            |
| nd-on     | 15.15 s     | 12.96–15.86 | 1.249  | 42.4 s | 625 MB   | 65.5  | 22.7  | 49.2 | 49.7  | 2087 ms      |
| nd-on-dd  | 14.97 s     | 12.73–16.31 | 1.299  | 41.8 s | 655 MB   | 66.2  | 21.7  | 47.8 | 50.1  | 2277 ms      |
| nd-on-872 | 32.71 s     | 29.18–34.91 | 2.707  | 74.1 s | 770 MB   | 135.5 | 336.9 | 76.6 | 45.9  | 2067 ms      |
| cr-off    | 9.34 s      | 7.73–10.19  | 0.784  | 15.1 s | 1085 MB  |       |       | 32.3 | 29.0  | –            |
| cr-on     | 7.88 s      | 6.61–8.83   | 0.679  | 11.6 s | 1197 MB  |       |       | 23.0 | 25.4  | 2292 ms      |

- **One file** (`render.test.jsx`, 177 tests), 5 rounds:

  | side   | wall   | paired | bundle build |
  | ------ | ------ | ------ | ------------ |
  | nd-off | 1.50 s | 1      | –            |
  | nd-on  | 1.99 s | 1.352  | 578 ms       |
  | cr-off | 2.64 s | 1.766  | –            |
  | cr-on  | 2.34 s | 1.552  | 754 ms       |

- **Cold caches**, 3 rounds (`scripts/cold.sh`, which removes Vite's cache dir and Vitest's module caches before each run):

  | side   | wall        | notes                    |
  | ------ | ----------- | ------------------------ |
  | nd-off | 11.8–13.4 s | fetch wait 46–52 ms/file |
  | nd-on  | 12.2–13.3 s | build 1.6–1.9 s          |
  | cr-off | 7.6–8.9 s   |                          |
  | cr-on  | 6.4–7.4 s   | build 1.8–2.2 s          |

  As in t986, cold is where bundling comes closest on native-dom, about even, because the unbundled side loses its fs module cache. t986's `cold.sh` kept only the last side's `results.json` in each round directory. The fixed script writes one directory per side, and this run's results are in `data/preact-cold/all-results.jsonl`.

### umbraco-ui (87 files, 1122 passing tests, `realmPool()`, the same set on every side)

| side      | wall median | range       | paired | CPU    | peak PSS | env  | fetch | eval | tests | bundle build |
| --------- | ----------- | ----------- | ------ | ------ | -------- | ---- | ----- | ---- | ----- | ------------ |
| nd-off    | 11.28 s     | 9.61–12.30  | 1      | 33.5 s | 867 MB   | 22.7 | 8.9   | 80.3 | 210.5 | –            |
| nd-off-aa | 11.79 s     | 9.86–12.10  | 1.026  | 34.8 s | 880 MB   | 23.3 | 9.2   | 80.7 | 213.9 | –            |
| nd-on     | 11.12 s     | 9.53–11.81  | 0.960  | 32.4 s | 1021 MB  | 25.1 | 40.0  | 50.6 | 190.4 | 590 ms       |
| nd-on-dd  | 9.94 s      | 9.72–12.09  | 0.962  | 28.6 s | 1155 MB  | 22.5 | 31.1  | 45.2 | 175.6 | 555 ms       |
| cr-off    | 11.24 s     | 10.06–12.22 | 1.004  | 12.9 s | 1174 MB  |      |       | 62.2 | 153.5 | –            |
| cr-on     | 9.39 s      | 8.58–10.44  | 0.838  | 9.1 s  | 1226 MB  |      |       | 40.8 | 152.5 | 663 ms       |

- **nd-on-dd's median looks 1.3 s faster**, but paired it matches nd-on, and its range overlaps everything.
- **A second run** of the native-dom sides alone, 8 rounds (`data/umbraco-timing2/`), settles it:

  | side      | median  | paired |
  | --------- | ------- | ------ |
  | nd-off    | 10.78 s | 1      |
  | nd-off-aa | 10.75 s | 0.985  |
  | nd-on     | 10.62 s | 0.961  |
  | nd-on-dd  | 10.85 s | 0.972  |

  Bundling is neutral here, perhaps 2–3% faster beyond the A/A.
- **Prototypes used on every umbraco-ui side** (inert unbundled): B and E, because `menu-item.test.ts` imports a `.css` file, and C on both browsers' bundled runs. Without B or without E, that file fails, so the run passes 1057 tests.

### bootstrap (43 files, 1664 passing tests, the same set on every side; step 4)

| side      | wall median | range       | paired | CPU    | peak PSS | env  | fetch | eval  | tests | bundle build |
| --------- | ----------- | ----------- | ------ | ------ | -------- | ---- | ----- | ----- | ----- | ------------ |
| nd-off    | 11.98 s     | 11.51–12.40 | 1      | 17.2 s | 755 MB   | 22.4 | 2.3   | 21.3  | 718.8 | –            |
| nd-off-aa | 11.83 s     | 11.72–11.97 | 0.982  | 16.7 s | 766 MB   | 22.6 | 1.9   | 20.3  | 707.2 | –            |
| nd-on     | 20.29 s     | 19.13–21.00 | 1.693  | 31.5 s | 1291 MB  | 28.6 | 530.8 | 26.6  | 730.2 | 7798 ms      |
| cr-off    | 18.75 s     | 17.36–19.95 | 1.549  | 18.1 s | 1097 MB  |      |       | 252.4 | 735.2 | –            |
| cr-on     | 19.45 s     | 18.93–21.21 | 1.645  | 16.1 s | 1233 MB  |      |       | 25.4  | 703.6 | 7274 ms      |

- **It runs on Vite 8 without changes to the project.** Its pin is already on Vite 8.3.7 and Vitest 5.1.0, and it uses no module mocks.
- **Moving it to the PR build** needed `npm install --legacy-peer-deps`: plain `npm install` with the overrides was still resolving after 10 minutes at 8 GB. It also needed Playwright headless-shell revision 1255 linked.
- **The wrappers** are bootstrap's harness config and its own config with `experimental.bundledDev` toggled. `collapse.spec.js` is excluded on every side, as the harness does.
- **The bundle build takes 7.3–7.8 s** for 159 output files on both browsers, against 0.6 s for umbraco-ui's 325. I didn't find out why. It is nearly all of bundling's cost here: the per-file fetch wait of 531 ms is files waiting for the build.

### Against Chromium

The table gives Chromium's wall time divided by native-dom's, from the same run. Above 1 means native-dom is faster.

| suite      | both off    | both on     | native-dom off, Chromium on |
| ---------- | ----------- | ----------- | --------------------------- |
| Preact     | 0.79 (0.72) | 0.52 (0.52) | 0.67 (0.64)                 |
| umbraco-ui | 1.00 (1.02) | 0.84 (0.82) | 0.83 (0.86)                 |
| bootstrap  | 1.57        | 0.96        | 1.62                        |

The numbers in brackets are t986's.

### Before and after, against unbundled native-dom in the same run

| suite      | side                    | t986           | t987 (#12443) |
| ---------- | ----------------------- | -------------- | ------------- |
| Preact     | nd-on, stock (no A/PR)  | 2.78           | 2.71 (-872)   |
| Preact     | nd-on with the fix      | 1.24 (A)       | 1.25 (PR)     |
| Preact     | nd-on + dedupe          | –              | 1.30 (PR + G) |
| Preact     | cr-on                   | 0.64           | 0.68          |
| Preact     | single file, nd-on      | 1.41           | 1.35          |
| umbraco-ui | nd-on with the fix      | 1.05 (A+B+C+E) | 0.96 (PR+B+C+E) |
| umbraco-ui | nd-on + dedupe          | 1.03 (F)       | 0.96 (G)      |
| umbraco-ui | cr-on                   | 0.86           | 0.84          |
| bootstrap  | nd-on                   | –              | 1.69          |

- **#12443 is as good as A.** On Preact, 1.25 against A's 1.24. On umbraco-ui it does a little better (0.96 against 1.05), within the spread of both runs.
- **The runner-side reuse doesn't show in wall time on native-dom.** Fetch-ahead overrides it, and restoring it with G gains nothing measurable. t986's F gained about 3% on umbraco-ui, inside the A/A spread.

### Where native-dom's time goes now

Per-file deltas, bundled minus unbundled, from the 5-round tables:

| suite      | fetch wait     | eval           | env     | bundle build |
| ---------- | -------------- | -------------- | ------- | ------------ |
| Preact     | +15 ms         | −4 ms          | +8 ms   | 2.1 s        |
| umbraco-ui | +31 ms         | −30 ms         | +2 ms   | 0.6 s        |
| bootstrap  | +528 ms (build wait) | +5 ms    | +6 ms   | 7.8 s        |

- **The initial bundle build is on the critical path.** Workers wait for it before their first fetch, and Vite's bundled dev keeps no persistent cache, so cold and warm builds cost the same (t986, and the cold runs above). Subtracting the build alone from the paired difference gives:

  | suite      | bundling without the build |
  | ---------- | -------------------------- |
  | Preact     | +8%                        |
  | umbraco-ui | −10%                       |
  | bootstrap  | +4%                        |

  Even a free build would leave native-dom at most about 10% faster bundled on one suite of three.
- **Fetch wait stays above unbundled, with the server transform gone.** Each realm still receives every chunk it imports as one string, with an inline source map, over the worker rpc. Preact's setup chunk is about 305 KB of code. Unbundled modules come from Vitest's fs module cache and warm-modules snapshot instead, which native-dom's wrapper reads without source maps. Bundled chunks go through neither (t986).
- **Evaluation gets cheaper**, as in t986: there are fewer, larger modules.

### Memory

Peak PSS of the tree, medians:

| suite      | native-dom off → on                     | Chromium off → on |
| ---------- | --------------------------------------- | ----------------- |
| Preact     | 340 → 625 MB (G: 655; t986 321 → 670)   | 1085 → 1197 MB    |
| umbraco-ui | 867 → 1021 MB (A/A 880, G 1155)         | 1174 → 1226 MB    |
| bootstrap  | 755 → 1291 MB                           | 1097 → 1233 MB    |

- **The PR's caches add no memory beyond what A added.** Preact uses 625 MB with the PR against 670 MB with A in t986.
- **Bundled native-dom still holds the bundle and its maps in the main process,** and each worker receives chunks with inline maps.
- **On bootstrap, bundled native-dom's peak passes Chromium's.**

## What still breaks

The first three items affect every module-runner environment; the last two are as in t986.

- **CSS imports.** Two upstream fixes are still needed, and both are still needed with #12443 and with the newest Vite, 8.4.6 stable and 8.5.0-beta.0.
  - **The repro:** `css-repro/`, one test that imports a `.css` file and checks `getComputedStyle`, and one test without it. `scripts/repro-matrix.sh` runs it; the results are in `data/css-repro.txt`.
  - **Who is affected:** every module-runner environment with bundling on. That is native-dom's browser mode, and Node mode with jsdom or happy-dom and `test.css: true`. Chromium isn't affected.

  | environment                     | unbundled | bundled, stock (Vite 8.4.6 or 8.5.0-beta.0) | bundled, B only    | bundled, E only        | bundled, B + E |
  | ------------------------------- | --------- | ------------------------------------------- | ------------------ | ---------------------- | -------------- |
  | native-dom (browser mode)       | 2/2       | CSS file fails: `@vite/env`                 | fails: `.accept`   | fails: `@vite/env`     | 2/2            |
  | jsdom, `test.css: true`         | 2/2       | CSS file fails: `@vite/env`                 | fails: `.accept`   | fails: `@vite/env`     | 2/2            |
  | happy-dom, `test.css: true`     | 2/2       | CSS file fails: `@vite/env`                 | fails: `.accept`   | fails: `@vite/env`     | 2/2            |
  | Chromium (browser mode)         | 2/2       | 2/2                                         |                    |                        |                |

  The errors:
  - **`@vite/env`:** `Error: Cannot find package '@vite/env' imported from …/vite/dist/client/client.mjs`. The bundled CSS module imports Vite's client by its file path. Vitest maps only `/@vite/client`, `@vite/client` and `<base>bundledDevClient.mjs` to its stub (`transformService.ts`), so Node loads the real client. Prototype B maps the file path too, in Vitest.
  - **`.accept`:** `TypeError: Cannot read properties of undefined (reading 'accept')`. Vite's `createBundledModuleHotContext()` returns `undefined` without an HMR client, which is the case in Vitest's workers. The code Rolldown emits for a CSS module calls `hot.accept()` and `hot.prune()` unconditionally. This code is unchanged in 8.5.0-beta.0. Prototype E returns a no-op context, in Vite.
  - **With `test.css` off** (jsdom and happy-dom's default), the file loads bundled and unbundled alike, and only the test's own color assertion fails, as expected. So `test.css: true` projects are the ones affected in Node mode.
- **Module mocking.** Vitest refuses it in bundled environments, which rules out base-ui-solid, vueuse, bits-ui and vuetify, as in t986. Bootstrap uses none.
- **Project build and plugin config leaks into the dev bundle.**
  - umbraco-ui needs C, dropping its library `build`, on both browsers.
  - Preact needs D, skipping `.html` in its mangle plugin, on every side (t986's configs).
  - bootstrap needed nothing.
- **Nothing new in native-dom's own parts.** Pass sets match on every suite and side, on both Vitest builds. The minimal project (`minimal/`) passes 13/13 on native-dom and Chromium, bundling on and off, on both the PR build and `872d4b5`.

## What native-dom would need

- **For #12443's chunk reuse to apply: prototype G**, about 6 lines in `vitest-internals.ts`'s `fetchAhead()`/`aheadKey()`, plus a test. It halves server fetches but gains no measured wall time, so don't land it now.
- **A docs line on the mocking limits**, if bundling is ever documented.
- **Nothing else in native-dom.** The remaining costs and failures are upstream:
  - **Vite:** a persistent cache for the dev bundle, or starting workers before the bundle is built. The initial build is what keeps bundling from paying off.
  - **Vite:** a no-op hot context in module runners without HMR (E).
  - **Vitest:** map Vite's client file path to its stub (B).
  - #12443 itself replaces t986's A and F.

Per the brief, nothing was posted upstream.

## Recommendation for 5.2

Don't add an opt-in, and don't change native-dom for 5.2. With #12443, bundling works on native-dom and passes the same tests. But it is 25% and 69% slower on two suites and neutral on the third. It still needs B and E upstream before a project that imports CSS runs. And it widens Chromium's lead rather than closing it.

Step 5 (a Node-mode suite with `nativeDom()`) was skipped: bundling on isn't clearly faster than off for native-dom.

Re-measure when Vite caches the dev bundle across runs. `scripts/time-sides.mjs` with these configs reruns a suite in about 10 minutes.

## Files

- `minimal/`, `css-repro/`: the minimal project and the CSS repro. `scripts/make-pkg.mjs` writes their `package.json` for a Vitest tarball directory, Vite version and packed native-dom.
- `scripts/`:
  - `time-sides.mjs`: t986's runner, plus `-872`, `-dd` and `-na` sides, suite environments, fetch counts with `--trace`, and the bootstrap suite;
  - `paired.py`, `summarize.py`, `brief.mjs`;
  - `cold.sh`, fixed so each side writes its own directory;
  - `use-vitest.sh` and `use-vitest-npm.sh`, which move a checkout to the Vitest tarballs in `$TARBALLS`;
  - `patch-vite-e.sh` (E, opt-in with `T987_HOT_STUB=1`) and `patch-vite-build-time.sh` (t986's build-time probe);
  - `repro-matrix.sh`.
- `patches/`:
  - `vitest-pr-build-probes.diff`: the probes and B (opt-in with `T987_CLIENT_STUB=1`) in the PR build;
  - `native-dom-vitest-internals-G.diff`: G (`T987_DEDUPE=1`) and the no-fetch-ahead diagnostic (`T987_NO_AHEAD=1`).
- `data/`, per run:
  - `results.json`, `summary.txt`, `paired.txt` and the first round's per-file phases;
  - traced first runs, with their fetch traces as `*.trace.gz`: `preact-check*`, `umbraco-check`, `bootstrap-check`;
  - `umbraco-noBE/` and `umbraco-noE/`: the runs that show B and E are needed;
  - `css-repro.txt`.
