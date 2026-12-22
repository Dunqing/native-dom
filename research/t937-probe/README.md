# t937 probe (review of t936, 305a1f1..e8e8ec0; fixes 44ffb59, 091d3c8)

Not for main. `probe4.rs` is appended to `packages/native-core/src/layout/tests.rs` (an ignored
test, `zz_probe`) in each side's worktree; `run.sh <cases.txt> <side>` runs it (`*.base` 305a1f1,
`*.head` e8e8ec0, `*.fix` 091d3c8) and `chromium.js` runs Chromium 159 (`*.chrome`), 800x600. A case
line is HTML, then tab-separated `id`, mutation pairs: a style, `@attr=value`, `@attr` (remove) or
`>id` (append that element). `cmp.py x.chrome x.A x.B` prints rects of B that differ from Chromium,
and panics (debug builds check incremental against full layout).

`time.mjs <side> table|notable <ops>` times relayout of a 1,000-row table or a no-table page;
`patho.mjs` / `patho-chrome.cjs` time pathological span tables. Timings: timing1.txt (base vs
e8e8ec0), timing3.txt (base, e8e8ec0, 091d3c8; noisy). Screens: screen.log (base vs e8e8ec0),
screen3.log (base vs 091d3c8).
