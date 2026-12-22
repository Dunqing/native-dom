# t969: float fix follow-ups (on wip/perf-2-t969)

Not for main. Scripts expect checkouts at /home/user/native-dom (head), /home/user/nd-main (main 1950207),
/home/user/nd-base (2b646e6), each with t965's probe5.rs appended to layout/tests.rs (plus a NOVERIFY env
check that sets doc.layout.verify = false), and t965's fuzz inputs/outputs (research/t965/fuzz, gunzipped,
z*.head renamed z*.base) in /home/user/data/fz.

- build.sh <side>: debug lib test binary per side (own target dir). run.sh <side> <in> <out> [nv]; fuzz.sh <side> z1..z5.
- cmp.py <prefix> head main: verify panics per side, final rects against Chromium 159: worse / partly worse cases.
- case.py, partly.py: show a case's mismatching elements. chromium-steps.cjs: Chromium rects after every step.
- fuzz/z*.head.gz: head 08d40f8 on t965's 2,500 sequences (0 panics, 0 worse, 27 partly worse).
- repro/: reg*.txt (anonymous-cell floats; reg2 became the regression test), cr.txt (compressible replaced),
  g*.txt (grid min-width), fs.txt (fieldset).
- partly/: the 27 partly-worse cases (pw.idx maps to zN case), head 08d40f8 outputs; run.sh attributes each to a
  mechanism with NO_AVOID/NO_MINKW/NO_WIDTHKW/NO_TABLE/NO_NATURAL switches (a temporary patch to min_width_plan
  and block_item_flags, not committed).

## Final (b2bd9ee)

- fuzz/z*.head.gz now b2bd9ee (t965's 2,500); fuzz2/: gen2.py seeds 11-15 x 450 (weighted to display:table anonymous
  cells and floats in floats), Chromium 159 / main 1950207 / head b2bd9ee. Same head output at every step on 871c006 and b2bd9ee.
- repro/fb.txt: fallback probes (inline min-width, compressible replaced, grid min-width, tables beside floats).
- perf/: callgrind LayoutEngine::update, blocks.mjs (t953), main 1950207 vs head; perf.txt head 871c006, perf2.txt head
  b2bd9ee (main numbers rerun). Run-to-run spread is mimalloc.
- trilium/: monitor-native-dom 76cb650 bench:browser trilium-ckeditor5, native-dom mode, head and main bindings with the
  same JS (b2bd9ee's; JS is unchanged since main), Trilium 11f3e3fe.
- gate.log: full gate + native-core commands + release:packages:pack on b2bd9ee.
