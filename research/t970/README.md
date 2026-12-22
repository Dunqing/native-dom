# t970: independent review of the float fix (1950207..b2bd9ee)

Not for main. Head reviewed: b2bd9ee plus 18024db (doc sentence) on wip/perf-2-t970.

- gen970.py <seed> <count>: own generator (tree model, op class first, then target). Weighted to display:table
  anonymous cells, real tables with floats in cells, nested floats, width/min-width/max-width keywords,
  canvas/img with attributes and percentage max-width, shrink-to-fit roots. Ops: style, @attr, >append, <c,r insert
  before, move to a display:none bin.
- probe.rs: appended to layout/tests.rs (test zz_t970) in worktrees fz-main (1950207) and fz-head (b2bd9ee);
  build.sh builds the release-profile lib test binary. run.sh <side> <in> <out> [1]: with 1, NATIVE_DOM_LAYOUT_VERIFY=1
  (verify_full panics -> '#verify'); without, verify off and every step compared with a fresh full layout
  ('#stale' lines), then final rects (release geometry).
- chrome970.cjs: Chromium 159.0.8154.112 (Playwright), final rects; chrome970p.cjs adds parent id, display, float.
- fz/: seeds 701-705 x 450 = 2,250 sequences; outputs gzipped. cmp.py fz/s1 ... (case level), elem.py (element
  level), classify.py (partly-worse cases by a heuristic), show.py <prefix> <case>.
- repro/cr.txt: replaced boxes beside floats (code-review finding, percentage height, max-content containers).
- perf.sh / cgrun.sh: callgrind inclusive LayoutEngine::update, t953's blocks.mjs (1,500 sections, 1 layout + 5 width
  relayouts), native-dom checkout's JS, bindings built from fz-main / fz-head; perf.txt.
- screen.log: pnpm --filter @native-dom/bench screen, sides 1950207 and b2bd9ee, runs=3.
- tri.txt: monitor-native-dom 76cb650 bench:browser trilium-ckeditor5, Trilium 11f3e3fe, release bindings, same JS.
