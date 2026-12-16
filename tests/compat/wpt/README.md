# web-platform-tests

native-dom's correctness reference, next to the [happy-dom upstream suite](../happy-dom/README.md).

- Upstream: https://github.com/web-platform-tests/wpt (BSD-3-Clause)
- Pinned commit: `9b7a0c053ee44a9dac18000b6872596e5ff024ca`
- Runner: [`packages/bench/src/wpt/run.ts`](../../../packages/bench/src/wpt/run.ts)
- Results: [`report.json`](report.json); classifications: [`manifest.json`](manifest.json); recorded subtests: [`pass-counts.json`](pass-counts.json)

## Running

```sh
pnpm --filter @native-dom/bench wpt                          # native-dom, all folders
pnpm --filter @native-dom/bench wpt -- --dom=native-dom,jsdom,happy-dom
pnpm --filter @native-dom/bench wpt -- --folders=dom/nodes --dom=native-dom
pnpm --filter @native-dom/bench wpt -- --reclassify=../../tmp/wpt-raw-report.json
pnpm --filter @native-dom/bench wpt -- --update-pass-counts   # also records the subtests
pnpm --filter @native-dom/bench wpt -- --shard=2/8 --report=../../tmp/s2.json   # one shard of eight
pnpm --filter @native-dom/bench wpt -- --merge=../../tmp/s1.raw.json,../../tmp/s2.raw.json
```

`--report` and `--reclassify` paths are joined to `packages/bench`, even when absolute.

The runner makes a sparse checkout of the pinned commit in `.cache/wpt`, with the selected folders, `resources/`, and the helper scripts tests load by absolute path. Each testharness.js test (`.html`, `.any.js` and `.window.js`) runs in its own child process. The test page becomes a DOM window, its properties are installed on the process's global as Vitest environments do, and the page's scripts run in that global in document order. Microtasks run after each script. DOMContentLoaded follows the last script's microtasks, as in Chromium, and load fires from a later task, after style elements' load events and images; the runner can't mark either trusted. Results come from testharness.js's completion callbacks. As in browsers' WPT runs, testharness.js times a file out itself after 10 s, and each subtest that had not finished counts as TIMEOUT by name. A file gets at most `--timeout` (10 s by default). A file with a long `timeout` meta, which testharness.js gives 60 s, gets at most `--long-timeout` instead (60 s by default, so the harness's own timeout ends it first, and never less than `--timeout`), locally and in GitHub Actions. A few CPU-bound long files, such as `dom/nodes/NodeList-static-length-getter-tampered-{1,2,3}.html`, take about 8.5 s locally and from 10 to 27 s on a GitHub runner (run `49591516126` on `c60e70a`), so 10 s made them flaky and 30 s left little margin. Pass a lower `--long-timeout` to cut a run's time spent on long files that time out. At `d129bd7`, the 32 long files that time out added about 390 s to a 1500 s run at 10 s each, for 6 subtests; at 60 s they take about 50 s more each, roughly 1600 s of extra file time spread over the shards, which the run-time estimates below predate. The runner's timeout, 2 s past the harness's, `--timeout` or `--long-timeout`, also stops a file whose harness never completes, such as an `explicit_timeout` or a test that keeps the event loop busy. It names the unfinished subtests the harness registered. A process that crashes counts as a harness error for that file only.

With 4 jobs on 4 cores, the full selection takes about 27 minutes for native-dom (at `2ea2d75`) and 17 each for jsdom and happy-dom. `--dom` also takes `jsdom` and `happy-dom`, which run through the same runner. Neither has layout or navigation, so their numbers show what is reachable without them. happy-dom runs with its own script evaluation and file loading turned off, as the runner executes the scripts.

`report.json` keeps per-folder and per-file totals and the first failures of each native-dom file. The run also writes every failure to `tmp/wpt-raw-report.json`, which `--reclassify` re-reads to apply manifest changes without running the tests. With `--report=<path>`, for example on a focused run, the raw failures go next to that report as `<name>.raw.json` instead, so the full run's file is kept.

## In GitHub Actions

[`wpt.yml`](../../../.github/workflows/wpt.yml) runs the selection as parallel jobs. It runs every folder on each push to `main`, cancelling the previous push's run if it is still going, and by hand on any branch that has the workflow:

```sh
gh workflow run wpt.yml -R Dunqing/native-dom --ref <branch>                                  # every folder
gh workflow run wpt.yml -R Dunqing/native-dom --ref <branch> -f folders=dom/nodes,dom/events  # some folders
gh run watch <run id> -R Dunqing/native-dom --exit-status
```

1. **Plan** restores the WPT checkout and the file times of the latest run, and runs `--plan-shards=<shards>`, which prints the split: at most `shards` (8 by default), and at most one per 50 files. **Build** builds the release binding and every package's `dist`, once per commit.
2. Each **Shard i/n** job runs `--shard=i/n --timings=<file times>`. Every shard sorts the selected files, deals them heaviest first to the shard with the least time so far, and keeps its own; with the same files and times they agree on the split without being told it ([`shard.ts`](../../../packages/bench/src/wpt/shard.ts)). Without times, every file weighs the same, which spreads each folder over all shards. A file is the unit, as each already runs in its own process, so a shard's results are the same as in a whole run.
3. **Merge and classify** runs `--merge` over the shards' raw reports. It fails when a selected file is missing from every shard or ran twice, so a shard that died can't pass for a smaller, green run. It then applies `manifest.json` and `pass-counts.json` to the whole run as `--reclassify` does, and fails on any unexpected failure. The run's summary gives per-folder totals and the files with unexpected failures; the `wpt-report` artifact holds `report.json` and the raw report. It also saves each file's time for the next run's plan.

The run doesn't write `pass-counts.json`. To record subtests a run gained, download its raw report and run `--reclassify=<raw report> --update-pass-counts` locally with the same checkout.

A shard runs one job per core, the runner's default, on a 2-core runner. Most files wait on timers and timeouts rather than the CPU, but a few CPU-bound ones run close to the timeout: at `a194e34`, `dom/nodes/NodeList-static-length-getter-tampered-{1,2,3}.html` took 12 s with 4 jobs on 4 cores, and timed out, losing their recorded subtest, with 8. They have a long `timeout` meta and get `--long-timeout` (60 s). So don't raise `--jobs` above the core count, locally or here. Estimated from the local full run, about 27 minutes with 4 jobs on 4 cores: 8 shards take about 7 minutes of tests each, and a run 15 to 20 minutes end to end depending on whether the cargo build is cached, or about 75 runner minutes, which are free on standard runners now that the repository is public. Replace the estimate with measured times after the first runs.

## Classification

Every failing native-dom subtest gets one category from `manifest.json`, tried in this order:

1. `harness-limitation` rules that match the failure message: testdriver.js input, module scripts and worker crashes.
2. `real-gap` covers files that `realGaps` lists with a reason, whatever else the file uses. Remove an entry once its file passes.
3. `harness-limitation`, `needs-navigation` and `needs-layout` rules that match the test file's source: testdriver.js input, top-level `await` in a module script, iframes and other browsing contexts, workers and navigation, and geometry, hit testing and observers. Such a rule only says the file uses something the runner lacks. It skips failures whose message names a missing API or a wrong result (`exceptMessage`: "is not a function", "is not defined", "did not throw", "is not a valid selector", a wrong exception type), unless the message goes through an iframe or testdriver.js.
4. Anything else is `unexpected`: a file that starts failing, or a new kind of failure in a file no rule covers.

Then [`pass-counts.json`](pass-counts.json) records, for each native-dom file, the names of the subtests it passed and failed. A recorded passing subtest that now fails adds one to `unexpected`, whatever category its failure got. So does a recorded subtest that no longer runs, passing or not, after a timeout or crash partway. Each also adds one to `pass-record`, which counts only these. A subtest nothing classified is unexpected already and isn't counted twice. The file's entry in `report.json` gets `expectedPass` and the `dropped` names. A file the record does not list adds one too. Classifications are by file or by message. Without the record, a subtest that starts failing in a file `realGaps` lists, or with a message a rule matches, would count as classified. Comparing names rather than counts also catches a passing subtest swapped for a failing one at the same count, and files that pass nothing, whose subtests can still stop running. Recorded subtests a run does not reach count as not run, so a timeout cannot shrink the denominator.

The run prints the files whose recorded subtests stopped passing or running, the files with no record, and the files with subtests that pass now or are new, and exits non-zero when native-dom has any unexpected failure. `--update-pass-counts` writes this run's native-dom subtests for every file it ran and keeps the rest, so a per-folder run refreshes only its folders. With `--reclassify` it records a saved run's subtests without rerunning it. A raw report from before subtest names were recorded has to be rerun. It refuses to write when a file would lose a recorded passing subtest or a subtest that ran. Add `--allow-pass-drops` only once each drop is understood and accepted, and say why in the commit. A run that writes the record exits non-zero only for failures no rule classifies. The record comes from runs with layout off, the runner's setting. A run with layout on passes more, which shows as subtests that pass now.

"0 unexpected" means every failure is classified, not that native-dom has none. `real-gap` failures count against native-dom. The other three categories are failures the runner cannot tell apart from a missing capability, and a file in them can still hide a real gap behind an assertion that only fails for lack of layout or a second document. The binding always includes layout, but the runner keeps the runtime's layout switch off, as the environments do by default, so observer and geometry assertions count as `needs-layout`.

A file that throws before it defines its tests reports one harness error. When several environments run, the subtests another environment ran in that file count as not run, so early errors do not shrink the totals. Files where native-dom times out partway and the tests repeat subtest names still undercount slightly. XHTML tests are skipped, because the runner parses test pages as HTML.

## Results

The latest full-manifest run (3,011 files, layout off, at `2ea2d75`): native-dom passes 111,043 of 126,684 subtests (87.7%) with 0 unexpected failures. Two generated folders, `dom/ranges` and `selection`, hold about 78,800 of those subtests. `report.json` mixes folders from different runs (see `AGENTS.md`), so take totals from a full run, not from the file.

The last three-environment comparison, against native-dom at b2a9dd4 with jsdom 29.1.1 and happy-dom 20.9.0 on the folders selected then (2,140 files), is below. native-dom passes more now in most folders.

| Folder                 | Files | native-dom subtests | jsdom subtests      | happy-dom subtests | native-dom fully passing | jsdom fully passing | happy-dom fully passing |
| ---------------------- | ----- | ------------------- | ------------------- | ------------------ | ------------------------ | ------------------- | ----------------------- |
| css/cssom              | 271   | 1565/2093 (74.8%)   | 1483/2099 (70.7%)   | 1046/2099 (49.8%)  | 119                      | 117                 | 44                      |
| css/selectors          | 300   | 4681/5951 (78.7%)   | 1930/7435 (26.0%)   | 943/5959 (15.8%)   | 173                      | 36                  | 17                      |
| custom-elements        | 204   | 3865/4876 (79.3%)   | 3421/4878 (70.1%)   | 745/4879 (15.3%)   | 69                       | 76                  | 18                      |
| dom/events             | 182   | 445/873 (51.0%)     | 461/878 (52.5%)     | 260/878 (29.6%)    | 34                       | 53                  | 20                      |
| dom/nodes              | 369   | 8143/10795 (75.4%)  | 7045/10795 (65.3%)  | 2435/10795 (22.6%) | 177                      | 209                 | 108                     |
| dom/ranges             | 68    | 40326/40548 (99.5%) | 39300/40548 (96.9%) | 141/40548 (0.3%)   | 41                       | 32                  | 9                       |
| dom/traversal          | 18    | 1603/1610 (99.6%)   | 1582/1610 (98.3%)   | 36/1610 (2.2%)     | 15                       | 14                  | 7                       |
| html/interaction/focus | 206   | 195/829 (23.5%)     | 231/867 (26.6%)     | 200/860 (23.3%)    | 12                       | 20                  | 14                      |
| html/semantics/forms   | 522   | 2942/4646 (63.3%)   | 3455/4647 (74.3%)   | 2149/4647 (46.2%)  | 132                      | 208                 | 100                     |
| total                  | 2140  | 63765/72221 (88.3%) | 58908/73757 (79.9%) | 7955/72275 (11.0%) | 772                      | 765                 | 337                     |

"Fully passing" counts files whose every subtest passes, including subtests only another environment ran. Totals differ between environments because a file's subtest count is the union of the names each environment ran. happy-dom lacks `createCDATASection()`, so its `dom/ranges` and `dom/traversal` files fail during setup.

Most failures in `html/semantics/document-metadata` load stylesheets, `.sub.` substitutions or `.py` handlers from the WPT HTTP server, which the runner doesn't run. Their `realGaps` reasons say so, and say where Chromium fails too. Nearly all `intersection-observer` and `resize-observer` failures need layout or other browsing contexts. Every `screen-orientation` test but `lock-bad-argument.html` imports a module or loads `WebIDLParser.js`, which the sparse checkout leaves out. In `html/browsers/history` (at `ac583a7`), native-dom passes 255 of 401 subtests. 89 failures navigate another document or the window, which native-dom doesn't do. 56 are `realGaps` entries: 34 need the WPT server, its other hosts or cross-origin frames (`007.html`, `008.html`, most `ancestorOrigins` files), 8 need a pushState/replaceState rate limit, which Playwright's Chromium turns off, 5 navigate a frame, 4 need `<frame>` or `<object>` browsing contexts, 2 use the Navigation API and 2 fail in Chromium too. The last is a native-dom bug: `<body onpopstate>` isn't forwarded to the window (`005.html`). 1 is a module script with top-level `await`.
