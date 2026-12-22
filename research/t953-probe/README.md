# t953 probe (review of t935, rebased on main 702a760 as eedaf86; head 33a7345 adds known differences to the doc)

Not for main. `probe4.rs` (t937's) is appended to `packages/native-core/src/layout/tests.rs` in each side's
worktree; `run.sh <cases.txt> <side>` runs it in a debug build (incremental layouts checked against full ones,
a panic is printed as `#panic`), `chromium.js` runs Chromium 159 (`*.chrome`), 800x600. `cmp.py x.chrome x.base x.head`
prints head rects that differ from Chromium. Cases: f (boxes beside floats), n (no floats; intrinsic min-width),
m (mutation sequences: float add/resize/remove, sizes, attributes), g and n2 (the review findings: replaced boxes with
max-width, border-box percentage padding). `blocks.mjs` is the block-heavy page for callgrind (callgrind.txt).
Screen: screen.log (base 702a760 vs head, runs=3).
