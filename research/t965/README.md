# t965: review of t963 (2b646e6 on 14f32ac, main 1950207)

Not for main. `gen.py <seed> <count>` writes random mutation sequences (floats added/removed/moved/resized,
min-width and width keywords, replaced boxes' width/height attributes, display/position, moves between parents,
fieldset/legend) in t953's probe format. `probe5.rs` (appended to layout/tests.rs) is t953's probe4 printing every
step (`~k:`); debug builds verify every relayout against a full one. `run.sh zz_fuzz <side> <cases>`; `fcmp.py fuzz/zN`
compares head with 14f32ac (every step), lists panics, and final rects against Chromium 159 (`chromium.js`).

- fuzz/: seeds 1-5, 500 sequences each. head == 14f32ac at every step in all 2,500; verify panics only on seed 3 case 160
  (head and 14f32ac, not main).
- repro/p160m.txt: the minimized panic. repro/tbl*.txt: display:table (anonymous cell) context, float added or removed;
  tbl3 ran with verify off (`zz_fuzz_nv`, NOVERIFY=1) to show the geometry a release build reports.
