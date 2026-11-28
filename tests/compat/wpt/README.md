# web-platform-tests

native-dom's correctness reference, next to the [happy-dom upstream suite](../happy-dom/README.md).

- Upstream: https://github.com/web-platform-tests/wpt (BSD-3-Clause)
- Pinned commit: `9b7a0c053ee44a9dac18000b6872596e5ff024ca`
- Runner: [`packages/bench/src/wpt/run.ts`](../../../packages/bench/src/wpt/run.ts)
- Results: [`report.json`](report.json); classifications: [`manifest.json`](manifest.json)

## Running

```sh
pnpm --filter @native-dom/bench wpt                          # native-dom, all folders
pnpm --filter @native-dom/bench wpt -- --dom=native-dom,jsdom,happy-dom
pnpm --filter @native-dom/bench wpt -- --folders=dom/nodes --dom=native-dom
pnpm --filter @native-dom/bench wpt -- --reclassify=tmp/wpt-raw-report.json
```

The runner makes a sparse checkout of the pinned commit in `.cache/wpt`, with the selected folders, `resources/`, and the helper scripts tests load by absolute path. Each testharness.js test (`.html`, `.any.js` and `.window.js`) runs in its own child process: the test page becomes a DOM window, its properties are installed on the process's global as Vitest environments do, and the page's scripts run in that global in document order. Results come from testharness.js's completion callbacks. A file that does not finish in 10 s counts as a timeout, and a process that crashes counts as a harness error for that file only.

With 4 jobs on 4 cores, the full selection takes about 23 minutes for native-dom and 17 each for jsdom and happy-dom. `--dom` also takes `jsdom` and `happy-dom`, which run through the same runner. Neither has layout or navigation, so their numbers show what is reachable without them. happy-dom runs with its own script evaluation and file loading turned off, as the runner executes the scripts.

`report.json` keeps per-folder and per-file totals and the first failures of each native-dom file. The run also writes every failure to `tmp/wpt-raw-report.json`, which `--reclassify` re-reads to apply manifest changes without running the tests. With `--report=<path>`, for example on a focused run, the raw failures go next to that report as `<name>.raw.json` instead, so the full run's file is kept.

## Classification

Every failing native-dom subtest gets one category from `manifest.json`:

- `harness-limitation`, `needs-navigation` and `needs-layout` come from `rules`. Each rule matches the failure message or the test file's source: testdriver.js input and module scripts; iframes, other browsing contexts, workers and navigation; and geometry and hit testing. A rule that matches by source is a heuristic: a test that uses an iframe can also hit a real gap.
- `real-gap` covers files that `realGaps` lists with a reason. The list was generated from the run at the pinned commit, so it records today's failures; remove an entry once its file passes.
- Anything else is `unexpected`: a file that starts failing, or a new kind of failure in a file no rule covers.

A file that throws before it defines its tests reports one harness error. When several environments run, the subtests another environment ran in that file count as not run, so early errors do not shrink the totals. Files where native-dom times out partway and the tests repeat subtest names still undercount slightly. XHTML tests are skipped, because the runner parses test pages as HTML.

## Results

`report.json` was last regenerated for native-dom alone, with every folder above plus `custom-elements` (2,140 files): 63,745 of 71,517 subtests pass (89.1%), with 0 unexpected failures. The table below is the earlier three-environment run.

Pinned commit, measured against native-dom at 9ebd7b7 with the release binding, 4 cores:

| Folder                 | Files | native-dom subtests | jsdom subtests      | happy-dom subtests | native-dom fully passing | jsdom fully passing | happy-dom fully passing |
| ---------------------- | ----- | ------------------- | ------------------- | ------------------ | ------------------------ | ------------------- | ----------------------- |
| css/cssom              | 271   | 1078/2093 (51.5%)   | 1483/2099 (70.7%)   | 1046/2099 (49.8%)  | 62                       | 117                 | 44                      |
| css/selectors          | 300   | 3298/5462 (60.4%)   | 1930/7435 (26.0%)   | 943/5959 (15.8%)   | 119                      | 36                  | 17                      |
| dom/events             | 182   | 342/855 (40.0%)     | 461/860 (53.6%)     | 260/860 (30.2%)    | 30                       | 54                  | 20                      |
| dom/nodes              | 369   | 5265/10103 (52.1%)  | 7045/10103 (69.7%)  | 2435/10103 (24.1%) | 122                      | 210                 | 108                     |
| dom/ranges             | 68    | 18948/40584 (46.7%) | 39300/40584 (96.8%) | 141/40584 (0.3%)   | 13                       | 32                  | 9                       |
| dom/traversal          | 18    | 742/1610 (46.1%)    | 1582/1610 (98.3%)   | 36/1610 (2.2%)     | 9                        | 14                  | 7                       |
| html/interaction/focus | 206   | 191/829 (23.0%)     | 231/867 (26.6%)     | 200/860 (23.3%)    | 11                       | 20                  | 14                      |
| html/semantics/forms   | 522   | 2358/4646 (50.8%)   | 3455/4647 (74.3%)   | 2149/4647 (46.2%)  | 114                      | 208                 | 100                     |
| total                  | 1936  | 32222/66182 (48.7%) | 55487/68205 (81.4%) | 7210/66722 (10.8%) | 480                      | 691                 | 319                     |

Of native-dom's 33,960 failing subtests, 30,727 are `real-gap` (in 845 files), 1,965 `needs-navigation`, 242 `needs-layout` and 1,026 `harness-limitation`. "Fully passing" counts files whose every subtest passes, including subtests only another environment ran. Subtest totals are dominated by a few generated files in `dom/ranges`: native-dom does not finish `Range-set.html` (10,920 subtests) within the runner's timeout, which jsdom does. happy-dom lacks `createCDATASection()`, so its `dom/ranges` and `dom/traversal` files fail during setup.

`custom-elements` (204 files) joined the selection after that run, so `report.json` does not cover it yet. Run on its own at 14e6530: native-dom passes 746 of 4,864 subtests (15.3%) and 20 files fully, jsdom 3,421 of 4,866 (70.3%) and 76 files, happy-dom 745 of 4,867 (15.3%) and 18 files. Its 152 failing native-dom files are in `realGaps`.
