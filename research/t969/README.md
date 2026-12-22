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
