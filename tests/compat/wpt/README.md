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

With 4 jobs on 4 cores, the full selection takes about 16 minutes for native-dom and 20 for jsdom. `--dom` also takes `jsdom` and `happy-dom`, which run through the same runner. Neither has layout or navigation, so their numbers show what is reachable without them. happy-dom runs with its own script evaluation and file loading turned off, as the runner executes the scripts.

`report.json` keeps per-folder and per-file totals and the first failures of each native-dom file. The run also writes every failure to `tmp/wpt-raw-report.json`, which `--reclassify` re-reads to apply manifest changes without running the tests. With `--report=<path>`, for example on a focused run, the raw failures go next to that report as `<name>.raw.json` instead, so the full run's file is kept.

## Classification

Every failing native-dom subtest gets one category from `manifest.json`:

- `harness-limitation`, `needs-navigation` and `needs-layout` come from `rules`. Each rule matches the failure message or the test file's source: testdriver.js input and module scripts; iframes, other browsing contexts, workers and navigation; and geometry and hit testing. A rule that matches by source is a heuristic: a test that uses an iframe can also hit a real gap.
- `real-gap` covers files that `realGaps` lists with a reason. The list was generated from the run at the pinned commit, so it records today's failures; remove an entry once its file passes.
- Anything else is `unexpected`: a file that starts failing, or a new kind of failure in a file no rule covers.

A file that throws before it defines its tests reports one harness error. When several environments run, the subtests another environment ran in that file count as not run, so early errors do not shrink the totals. Files where native-dom times out partway and the tests repeat subtest names still undercount slightly. XHTML tests are skipped, because the runner parses test pages as HTML.

## Results

Pinned commit, measured against native-dom at 5a8281e, 4 cores:

| Folder                 | Files | native-dom subtests | jsdom subtests      | native-dom files fully passing | jsdom files fully passing |
| ---------------------- | ----- | ------------------- | ------------------- | ------------------------------ | ------------------------- |
| css/cssom              | 271   | 1014/2072 (48.9%)   | 1483/2078 (71.4%)   | 42                             | 117                       |
| css/selectors          | 300   | 609/4527 (13.5%)    | 1930/6500 (29.7%)   | 62                             | 36                        |
| dom/events             | 182   | 339/817 (41.5%)     | 461/822 (56.1%)     | 29                             | 55                        |
| dom/nodes              | 369   | 2597/10099 (25.7%)  | 7045/10099 (69.8%)  | 96                             | 211                       |
| dom/ranges             | 68    | 113/40538 (0.3%)    | 39300/40538 (96.9%) | 8                              | 32                        |
| dom/traversal          | 18    | 38/1610 (2.4%)      | 1582/1610 (98.3%)   | 7                              | 14                        |
| html/interaction/focus | 206   | 191/825 (23.2%)     | 231/863 (26.8%)     | 12                             | 21                        |
| html/semantics/forms   | 522   | 2192/4633 (47.3%)   | 3455/4634 (74.6%)   | 105                            | 209                       |
| total                  | 1936  | 7093/65121 (10.9%)  | 55487/67144 (82.6%) | 361                            | 695                       |

Of native-dom's 58,028 failing subtests, 54,686 are `real-gap` (in 950 files), 2,013 `needs-navigation`, 840 `needs-layout` and 489 `harness-limitation`. Subtest totals are dominated by a few generated files: `dom/ranges` and `dom/traversal` build their test trees with `document.createCDATASection()`, which native-dom lacks, so about 45,000 subtests in 30 files never run.
