# WPT expectation audit — per-group brief

Goal: find native-dom bugs hidden in WPT expectations as `needs-navigation`, `needs-layout` or
`harness-limitation`, and check `realGaps` entries. Expectation-only: do NOT edit any file in
/home/user/native-dom (read only). Write your output to the scratchpad path given in your prompt.

## Inputs
- Your group file (JSON): `rule_failures` (every failing native-dom subtest a manifest RULE classified,
  with `msg`, `cls`, and `chrome` = Chromium 159 stable's status for that subtest on wpt.fyi
  2026-12-16; `None` = subtest name not found in Chromium's run, `NOFILE` = file not in Chromium's run),
  `realgap_failures` (same, for failures a realGaps entry classifies), `realGaps_entries`.
  Data from WPT CI run on native-dom main 629917d (current main).
- Manifest and rules: /home/user/native-dom/tests/compat/wpt/manifest.json; runner classification
  explained in /home/user/native-dom/tests/compat/wpt/README.md ("Classification"). Order: message
  rules, then realGaps (by file, or by file+subtest when an entry has `"subtest"`), then source rules
  (needs-navigation: file source contains <iframe, .contentWindow, window.open(, location.href... ;
  needs-layout: getBoundingClientRect/offset*/client*/scroll*/observers; harness-limitation: testdriver).
  A source rule tags EVERY failure in a matching file unless the message matches exceptMessage
  ("is not a function", "is not defined", "did not throw", ...). So a file that uses an iframe in one
  subtest hides wrong results in its other subtests. That is what you are looking for.
- WPT sources at the pinned commit 9b7a0c053ee44a9dac18000b6872596e5ff024ca:
  `curl -sf --create-dirs -o /tmp/claude-0/s/996126189626/scratchpad/wptsrc/<path> https://raw.githubusercontent.com/web-platform-tests/wpt/9b7a0c053ee44a9dac18000b6872596e5ff024ca/<path>`
  (check /tmp/claude-0/s/996126189626/scratchpad/wptsrc/ first; other agents fetch there too).
  Support files (resources/, common/, folder-local helpers) too when a test loads them.
- The runner's environment: each test page becomes a native-dom window in Node; scripts run in
  document order. Layout is OFF (runtime switch), so geometry reads return 0. iframes exist as elements
  but do not load documents or run their scripts (contentWindow may exist but is empty/about:blank-ish);
  no navigation, no window.open, no workers, no WPT server-side handlers (.py, .sub. substitution is
  applied? check message), no testdriver input. Runtime source: /home/user/native-dom/packages/runtime/src
  (grep it to point at the likely file for a bug).

## What to do
1. For every file in `rule_failures` with any Chromium-PASS subtest: read the subtests' code and decide,
   per failing subtest, whether the failure is caused by the missing capability the rule names
   (iframe/frame/object document, navigation, window.open, worker, server handler, real geometry or
   hit testing with layout on, testdriver input) OR by a native-dom bug in something the runner does
   provide (same-document DOM, events, CSSOM, forms, focus via element.focus(), selection, parsing,
   createHTMLDocument/DOMParser documents, window.event, etc.). Timeouts: check what the subtest awaits.
   If a subtest touches an iframe only as a passive element (no contentDocument/contentWindow use, no
   load awaited) the failure is a bug. Be concrete: quote the assertion and say why.
   Skip Chromium-FAIL subtests unless the label is wrong in an interesting way (just count them).
2. For every `realGaps_entries` entry: does the file still fail (see `realgap_failures`; entries with
   no failures are stale and already known: just list them in `stale`)? Is the reason accurate against
   the current messages (reasons generated as "N of M subtests fail; first: ..." are acceptable only if
   the counts and first message still match; flag mismatched counts as `reason_fix`)? Does Chromium fail
   ALL of the entry's failing subtests (=> Chromium match; propose a reason that says "Chromium fails
   these too")? Are some or all of its failures really navigation/layout/testdriver (say so, low priority)?
3. Skip html/browsers/history entirely, and ProcessingInstruction-related dom/nodes and domparsing files
   (another task just audited them).

## Output (JSON at the path in your prompt)
{
 "group": "...",
 "files_reviewed": N,
 "classification_counts": {"correct_label": n, "native_dom_bug": n, "chromium_match": n, "harness_or_test_limitation": n, "stale": n}   // counted in failing SUBTESTS
 "new_realGaps": [ {"file": "...", "subtest": "<exact name, omit when every failure in the file is a bug>", "reason": "<one or two short sentences: what native-dom does wrong, what Chromium does. End with 'Chromium passes.'>", "evidence": "<assertion + why not navigation/layout/input>"} ],
 "reason_fixes": [ {"file": "...", "old": "...", "new": "...", "why": "..."} ],
 "chromium_match_entries": [ {"file": "...", "detail": "..."} ],
 "stale": ["file", ...],
 "bugs": [ {"title": "...", "files": ["..."], "subtests": n, "chromium": "Chromium 159 passes (wpt.fyi 2026-12-16)", "cause": "...", "likely_file": "packages/runtime/src/...", "fix_size": "S|M|L with a one-line estimate"} ],
 "notes": ["anything surprising, e.g. a rule regexp that is too broad"]
}
Use `subtest` entries when only some failures in a file are bugs, so the navigation failures keep
their label; one entry per subtest (exact name from the data). Do not propose a whole-file entry for a
file that also has genuine navigation failures. Reason text: plain, short, concrete, no hedges.
Final reply to the caller: under 200 words: counts, the top bug groups, the output path.
