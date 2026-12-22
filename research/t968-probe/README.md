# t968 probe (review of the second table task: main 1950207..0b0b4b8)

Head: `wip/perf-2-t968` = `wip/perf-2-t967` 0b0b4b8. Main: 1950207 (unchanged during the review).

## Harness

- `t968probe.rs`: `zz_t968`, appended to `packages/native-core/src/layout/tests.rs` (not committed).
  Case file: first line CSS, then `html<TAB>step<TAB>step...`; a step is ops joined by ` ;; `
  (one relayout per step), an op's fields by `|`: `s|id|style`, `a|id|name|value`,
  `r|id|name`, `ap|parent|child`, `ib|parent|child|ref`, `rm|id`, `tx|id|text`.
  `T968_MODE=verify` keeps debug verify on; `fresh` turns it off and compares every element with
  a fresh `LayoutEngine` after each relayout (release-like geometry). Output per case:
  `n<TAB>ok|diff ...|panic ...<TAB>final [id] geometry`.
- `gen968.py <seed> <cases> <steps>`: own generator (tree model, so every op is valid): 1-3
  tables with captions, colgroups/cols, thead/tbody/tfoot, rowspan 0/2/3, colspan, `valign`,
  `cellspacing`/`border`/`cellpadding`, nested tables in cells, fixed-height/overflow/flex
  blocks, canvases, `<br>` lines, inside block/flex/grid/inline-block/rtl wrappers. Steps batch
  1-3 ops: style rewrites per element kind (collapse/separate, border styles incl. hidden/none/
  double, display changes of every table part, vertical-align incl. sub/super/lengths,
  visibility:collapse cols, caption-side, rtl, fixed layout, ...), layout-read attributes set and
  removed, appendChild/insertBefore anywhere valid, removeChild and reinsertion, text changes.
  `cases/c1..c6.txt` = seeds 1-6 x 400 x 8 steps (2,400 sequences), split in `chunks/` of 50.
- `run.sh <side>`: verify and fresh run of every chunk. `chrome968.js`: same ops in Chromium
  159.0.8154.112 (getBoundingClientRect). `cmpg.py`: per-case rect comparison.
- `minimize.py case out [needle]`: removes steps, ops, elements, attributes, declarations while
  head still fails (`MIN_MODE=fresh` for geometry diffs).
- `instrument-head.diff` / `instrument-main.diff`: layout counters (computes, laid_out_baseline's
  extra layouts, restores) and `T968_NORESTORE` (head) used for the depth and restore checks.

## Results

1. Sweep (outputs/sweep-out.tgz): head 82 failing cases (verify 82, fresh 80), main 83; head-only
   3, main-only 4. All 3 head-only cases minimize to one family (`ho_*.min.txt`, `mf.txt`,
   `mfv.txt`, `mfw.txt`): a collapsing table that is a "cell" in another collapsing table's grid
   (a direct child of its row, or the child of a td/th moved directly into its row group), then
   a relayout that changes another cell (text or width). Incremental != full layout on head
   (inner table loses its collapsed border: html 5 vs 6, e9 35 vs 36 wide); main consistent.
   Same on 48ba911 (`*.b.*`), so not from t967's commits.
2. Depth (outputs/depth.*-instrumented.txt): nested baseline tables in fixed-height blocks,
   depth 1-12, 4 layouts each (first, 2 width changes, innermost text change): computes grow
   linearly on both sides (depth 12: 314 vs 290, %-width tables 456 vs 408, flex blocks 608 vs
   512, overflow:hidden 504 vs 504); extra layouts 2-4 per level; restore never reached.
   Restore: `rs.txt` (120 cases, table in shrink-to-fit/flex/grid/abspos/cell wrappers with
   width and sibling changes) reaches the restore 16 times; with it disabled
   (`T968_NORESTORE=1`) geometry and verify results are identical. Whole sweep with the restore disabled (outputs/sweep-norestore.tgz): restore reached 1,809
   times, 0 outputs differ from head's (verify and fresh).
3. Chromium 159 (`bc.txt`, 39 baseline and collapsed-border cases incl. 3 mutation sequences):
   head matches in 36, main in 9; head never further from Chromium than main; no verify panic.
4. Screen, runs=3, twice (outputs/screen*.log): no counter CHANGED; run 1 flagged one time row
   (parse gcMsPerKop), absent in run 2.
5. No-table page (time.mjs notable 3, callgrind, release bindings): LayoutEngine::update
   370,444,642 (main) -> 373,148,755 (head), +0.73%; set_unrounded_layout self 6.70M -> 8.54M,
   compute_child_layout self 12.05M -> 12.94M, inline::compute 68.06M -> 68.73M.
6. /code-review high: `rf*.txt` cases.
7. Real-world (monitor-native-dom 76cb650, release bindings): antd --layout 1893/2011 both, the
   same 85 failing tests; Trilium ckeditor5 browser mode head 3301/3337 0 failed, main 3300/3337
   with the accepted flaky scrollable-bar failure.

Gate on 0b0b4b8 (main 1950207): cargo fmt check, check, docs:links, typecheck, test, build,
pack:js:check, test:consumer, clippy -D warnings, napi release build, runtime build+test,
native-core test (484 passed), build, typecheck:dts, pack --dry-run, release:packages:pack: all passed.
