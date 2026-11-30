# web-platform-tests

native-dom's correctness reference, next to the [happy-dom upstream suite](../happy-dom/README.md).

- Upstream: https://github.com/web-platform-tests/wpt (BSD-3-Clause)
- Pinned commit: `9b7a0c053ee44a9dac18000b6872596e5ff024ca`
- Runner: [`packages/bench/src/wpt/run.ts`](../../../packages/bench/src/wpt/run.ts)
- Results: [`report.json`](report.json); classifications: [`manifest.json`](manifest.json); expected pass counts: [`pass-counts.json`](pass-counts.json)

## Running

```sh
pnpm --filter @native-dom/bench wpt                          # native-dom, all folders
pnpm --filter @native-dom/bench wpt -- --dom=native-dom,jsdom,happy-dom
pnpm --filter @native-dom/bench wpt -- --folders=dom/nodes --dom=native-dom
pnpm --filter @native-dom/bench wpt -- --reclassify=../../tmp/wpt-raw-report.json
pnpm --filter @native-dom/bench wpt -- --update-pass-counts   # also records pass counts
```

`--report` and `--reclassify` paths are joined to `packages/bench`, even when absolute.

The runner makes a sparse checkout of the pinned commit in `.cache/wpt`, with the selected folders, `resources/`, and the helper scripts tests load by absolute path. Each testharness.js test (`.html`, `.any.js` and `.window.js`) runs in its own child process: the test page becomes a DOM window, its properties are installed on the process's global as Vitest environments do, and the page's scripts run in that global in document order. Results come from testharness.js's completion callbacks. A file that does not finish in 10 s counts as a timeout, and a process that crashes counts as a harness error for that file only.

With 4 jobs on 4 cores, the full selection takes about 23 minutes for native-dom and 17 each for jsdom and happy-dom. `--dom` also takes `jsdom` and `happy-dom`, which run through the same runner. Neither has layout or navigation, so their numbers show what is reachable without them. happy-dom runs with its own script evaluation and file loading turned off, as the runner executes the scripts.

`report.json` keeps per-folder and per-file totals and the first failures of each native-dom file. The run also writes every failure to `tmp/wpt-raw-report.json`, which `--reclassify` re-reads to apply manifest changes without running the tests. With `--report=<path>`, for example on a focused run, the raw failures go next to that report as `<name>.raw.json` instead, so the full run's file is kept.

## Classification

Every failing native-dom subtest gets one category from `manifest.json`:

Categories are tried in this order:

1. `harness-limitation` rules that match the failure message: testdriver.js input, module scripts and worker crashes.
2. `real-gap` covers files that `realGaps` lists with a reason, whatever else the file uses. Most reasons were generated from the run at the pinned commit; remove an entry once its file passes.
3. `harness-limitation`, `needs-navigation` and `needs-layout` rules that match the test file's source: testdriver.js input, iframes and other browsing contexts, workers and navigation, and geometry, hit testing and observers. Such a rule only says the file uses something the runner lacks, so it skips failures whose message names a missing API or a wrong result (`exceptMessage`: "is not a function", "is not defined", "did not throw", "is not a valid selector", a wrong exception type), unless the message goes through an iframe or testdriver.js.
4. Anything else is `unexpected`: a file that starts failing, or a new kind of failure in a file no rule covers.

5. A native-dom file that passes fewer subtests than [`pass-counts.json`](pass-counts.json) records adds the difference to `unexpected` (and to `below-pass-count`, which counts only these), whatever categories its failures got, and the file's entry in `report.json` gets `expectedPass`. Classifications are by file or by message, so without the counts a subtest that starts failing in a file `realGaps` lists, or with a message a rule matches, would count as classified: 384aef5 dropped `radio-disconnected-group-owner.html` from 6 to 1 of 8 with 0 unexpected.

The run prints the files below their count, and the files above it or with no count. Raise a count once its file passes more; lower one only when the drop is understood and accepted, and say why in the commit. `--update-pass-counts` writes this run's native-dom counts for every file it ran and keeps the rest, so a per-folder run refreshes only its folders; with `--reclassify` it records the counts of a saved run without rerunning it. The counts come from the release binding without layout; a layout binding passes more, which shows as files above their count.

"0 unexpected" therefore means every failure is classified, not that native-dom has none. `real-gap` failures count against native-dom; the other three categories are failures the runner cannot tell apart from a missing capability, and a file in them can still hide a real gap behind an assertion that only fails for lack of layout or a second document. The runner uses the default binding, without layout, so observer and geometry assertions count as `needs-layout`.

A file that throws before it defines its tests reports one harness error. When several environments run, the subtests another environment ran in that file count as not run, so early errors do not shrink the totals. Files where native-dom times out partway and the tests repeat subtest names still undercount slightly. XHTML tests are skipped, because the runner parses test pages as HTML.

## Results

Pinned commit, measured against native-dom at b2a9dd4 with the release binding, jsdom 29.1.1 and happy-dom 20.9.0, 4 jobs on 4 cores. The selection is every folder above, including `custom-elements` (2,140 files). The runs took 21.5 minutes for native-dom, 20.8 for jsdom and 19.4 for happy-dom.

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

Of native-dom's 8,456 failing subtests, 5,303 are `real-gap` (in 758 files), 1,863 `needs-navigation`, 193 `needs-layout` and 1,097 `harness-limitation`, with 0 unexpected. "Fully passing" counts files whose every subtest passes, including subtests only another environment ran. Totals differ between environments because a file's subtest count is the union of the names each environment ran. Subtest totals are dominated by a few generated files in `dom/ranges`, which native-dom now finishes, `Range-set.html` included. happy-dom lacks `createCDATASection()`, so its `dom/ranges` and `dom/traversal` files fail during setup. In `defaultSelection.html` the subtest names interpolate the element, which happy-dom stringifies as its markup, so its six names count as not run for the other two.

`html/semantics/document-metadata` (128 files) joined the selection later and has only native-dom results so far: 121 of 315 subtests (38.4%), with `css/cssom` rerun in the same run at 1,620 of 2,114 (76.6%); `report.json` holds those two folders from that run and the rest from the run above. Most of the folder's failures load stylesheets, `.sub.` substitutions or `.py` handlers from the WPT HTTP server, which the runner does not run; their `realGaps` reasons say so, and say where Chromium fails too ([wpt.fyi](https://wpt.fyi/results/html/semantics/document-metadata)).

`selection` (132 files) and `screen-orientation` (15 files) joined later, also with native-dom results only: 2 of 16 for `screen-orientation`, and for `selection` 33,792 of 34,084 subtests (99.1%; the files that add ranges create fewer subtests once detached ranges are ignored). `report.json` holds `selection` from a later run. Its remaining gaps are `Selection.modify` moves that need layout (by line or paragraph, and left/right in visual order across bidi text), anchor and focus rescoping out of shadow trees (tentative; Chromium fails it too), and tests that need declarative shadow DOM, `execCommand`, `user-select` or `content-visibility`. Every `screen-orientation` test but `lock-bad-argument.html` (which passes) imports a module or loads `WebIDLParser.js`, which the sparse checkout leaves out.

`css/cssom` and `dom/events` were rerun with native-dom only for `@import` rules and event handler slots (t29): 1,662 of 2,114 (78.6%) and 539 of 756 (71.3%); `report.json` holds those two folders from that run. Against main at e5a89c0 in the same container, `css/cssom` went from 1,620 to 1,662 and every other folder kept its count.

`html/semantics/document-metadata`, `css/selectors` and `css/cssom` were rerun with native-dom only for `<meta name=color-scheme>` (t43, release binding without layout): 132 of 315 (41.9%), 4,686 of 5,887 and 1,662 of 2,114; `report.json` holds those three folders from that run. All nine color-scheme files now pass; the `css/selectors` gain (4,681 to 4,686) is `:modal` and `:open` from t35.

`css/selectors` and `css/cssom` were rerun with native-dom only for the Servo prefs native-core enables and `CSS.supports()` answered by Stylo (t49, release binding without layout): 4,713 of 5,890 and 1,669 of 2,113; `report.json` holds those two folders from that run. Most of the gain is `CSS.supports()` (`CSS-supports.html` 3 to 10) and the selector parsing tests that check `CSS.supports("selector(...)")`. `parse-class-prefix.tentative.html` lost `:is(.foo-*)`, which passed only because `CSS.supports()` always returned true.

`intersection-observer` (161 files) and `resize-observer` (36 files) joined when observations moved to the rendering step, with native-dom results only (release binding, without layout): 81 of 344 subtests and 22 of 48. At e5a89c0, before the move, they were 22 of 203 and 21 of 48; no file passes fewer subtests now. Nearly all failures need layout (positions, sizes and clipping, which default builds do not compute) or other browsing contexts; the one `real-gap` is a lazy-loading image that never loads.

The whole manifest (2,631 files) was rerun with native-dom only after a custom element upgrade fix (t60, release binding without layout): 99,052 of 106,472 subtests (93.0%) with 0 unexpected, in about 25 minutes, and `report.json` now holds every folder from that run. Per-folder runs since ad002d7 had missed 12 unexpected failures in `custom-elements/state` and `dom/events/EventTarget-add-listener-platform-object.html`: once window named properties were looked up live, elements parsed before `customElements.define()` no longer had wrappers, and the first wrapper, created by the upgrade scan, ran the constructor directly and skipped `connectedCallback`. A change that can reach more than one folder is checked against the whole manifest before it lands (see `AGENTS.md`).

Before t103, source rules were tried before `realGaps` and matched a file whatever its failure said, so any file with an `<iframe`, `srcdoc`, `scrollTop`, `test_driver.click` or an observer filed every failure as navigation, layout or harness (audit C1). Reclassifying the full-manifest run at 382ecfa (release binding without layout) with the order above moved 597 failures in 47 files to `real-gap` (from 405 `needs-navigation`, 102 `needs-layout` and 90 `harness-limitation`), each file with a reason checked against Chromium 158: selector parsing (`[foo i ='bar']`, 194), scoped custom element registries (179), `createValueRange()` (98), `showPopover()` (23), `caretPositionFromPoint()`/`caretRangeFromPoint()` (18), the form validity pseudo-classes (21), `setHTMLUnsafe()` (13), `:filtered` and `:active-option` (10, which Chromium rejects too), customized-builtin names in `define()` (8), `IntersectionObserver` constructor errors (7), `appendChild(null)` (6), `requestClose()` (5), and single files for `CSSStyleSheet` base URLs, form named properties, `setFormValue()`, `showPicker()` and two tentative APIs Chromium lacks. Three failures in `constructor-from-another-window.window.js` need the iframe's window but read as a missing throw, so they count as `real-gap` too. The whole manifest was then rerun at 384aef5, which makes the form validity pseudo-classes valid selectors: those files now fail only on testdriver.js input and left `realGaps`, as did six older entries whose files pass now. That run, which `report.json` holds, passes 99,245 of 106,579 subtests (93.1%) with 0 unexpected: 4,791 `real-gap`, 1,434 `needs-navigation`, 330 `needs-layout` and 779 `harness-limitation`. `dom/ranges` and `selection` hold 74,632 of the subtests; without them native-dom passes 25,109 of 31,947 (78.6%). 1,151 of the 2,631 files pass whole. `report.json` now holds a later full-manifest run, at `7164b26` plus the radio group fix: 99,257 passing, 4,779 `real-gap`, the other classifications unchanged, 0 unexpected.

`pass-counts.json` was seeded from full-manifest runs at dbe70bd and c28edb3 (release binding without layout, 4 jobs on 4 cores), which gave the same pass count for every file (99,271 of 106,580, as t113's run at dbe70bd did), and refreshed from runs at f7e3407 (99,300; ten `css/cssom` and form files passing more after the computed style and fieldset `:disabled` fixes, none fewer) and 80b26d5: 99,301 of 106,580, 0 unexpected. The `pattern` fix, run at 4abcdf3, raised four pattern files (99,306, none fewer). Unchecking a radio group when a checked radio is inserted, run at 765194e, raised `radio-disconnected-group-owner.html` from 6 to 8 (99,309, none fewer); `report.json` holds that run.

The previous three-environment run, at 9ebd7b7 without `custom-elements` (1,936 files), had native-dom at 32,222 of 66,182 subtests (48.7%), jsdom 55,487 of 68,205 (81.4%) and happy-dom 7,210 of 66,722 (10.8%). On those same 1,936 files, native-dom now passes 59,900 of 67,345 (88.9%), while jsdom (55,487 of 68,879) and happy-dom (7,210 of 67,396) pass the same number of subtests as before.
