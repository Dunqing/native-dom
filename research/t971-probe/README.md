# t971 probe (last table fix round: M1, M2, no-table cost)

Head: `wip/perf-2-t971` 48374fe = 0b0b4b8 + 64e52c4 (M1), 8a2b673 (M2), 56ce2fe (no-table cost),
48374fe (a table taking a cell's place, found by the sweep). Main: 1950207 (main later moved to
18024db, the float fix; not rebased). Base: 0b0b4b8.

## Harnesses and data

- t968's `zz_t968` (`research/t968-probe/t968probe.rs`) and t967's `zz_probe`
  (`wip/perf-2-t967-data:research/t967-probe/probe.rs`), appended to `layout/tests.rs` in a
  worktree per side (not committed). Debug test binaries per side.
- `gen971.py`: gen968.py weighted to nested tables moved into rows, row groups, cells and tables,
  absolutely/fixed positioned content (alone, before/after text or blocks) moved between cells,
  and vertical-align changes on cells and rows. `cases/n101..n105` = `gen971.py <seed> 400 8`.
- `run.sh <side> <bin> <prefix>`: verify and fresh (release-like geometry against a fresh
  engine after every relayout) per 50-case chunk. `run967.sh`: t967 harness, head only (main's
  outputs reused from t967's data). `runbase.sh`: 0b0b4b8, fresh, new seeds.
- `cmp971.py <prefix>...`: failing cases per side, head-only. `chromecmp.py` / `show.py`:
  final geometry against Chromium 159.0.8154.112 (`chrome968.js` from t968).
- `outputs/sweep-out.tgz`: every run's output (`out/`, `out967/`). `chrome-n10x.tgz`: Chromium.
- `repros/`: M2 Chromium cases (`m2/`), the two head-only sweep cases and their minimized forms
  (`ho_*`), the line/static-position checks (`lb.*`, `fx.*`), `w339*` (n104:339 minimized).
- `cg.sh`, `diffcg.py`, `time.mjs`: callgrind runs (release bindings per worktree);
  `outputs/cg.*.self.txt` per-function self costs.

## Results

1. Incremental against full, head vs main (verify and fresh):
   - new seeds 101-105 x 400 x 8 (2,000): head 39 failing cases, main 42, head-only 0
     (56ce2fe had 2, n101:383 and n105:34, fixed by 48374fe).
   - t968's seeds 1-6 x 400 x 8 (2,400): head 79, main 83, head-only 0 (t968: 3, all M1).
   - t967's seeds 11-18 x 300 x 8 and t964's seed 1 x 300 (2,700): head 175, main 176,
     head-only 0.
2. Chromium 159, new seeds, final geometry, boxes off by more than 1px: head 114,015, main
   125,797, base 114,112 (of 158,325). Per case: head closer than main in 1,030, same 813,
   further in 157 (base: 160). Head against base: better in 88, worse in 11 (4 are base's own
   M1 incremental bug; 7 are one out-of-flow box each, see below).
3. The 7: head places a block-level out-of-flow box at its line's top when no content precedes
   it, as Chromium does in isolation (`fx`, `lb`, `w339.min`: head = Chromium, base and main
   16px low), but in these larger cases Chromium has the box ~15px lower: another offset that
   base's below-the-line error hid. Not classified further.
4. Instructions (callgrind, release bindings): no-table page (time.mjs notable 3)
   LayoutEngine::update main 370,444,334, base 373,291,787, head 370,506,632 (+0.02%);
   1,000-row table: table::compute base 99,731,674, head 99,310,180.

## After the rebase on main 18024db (r22 pass 103)

Rebased head: `wip/perf-2-t971` b86884e (the same tree as 1e1a302, which the gate and sweeps
ran on): 16 commits on 18024db. The rebase kept main's `FieldsetRole` (so the legend no longer
moves into `Rare`) and, because main's `block_item_candidate` took the padding the table flag
used, moved the flag into `Rare::table` (LBox stays 368 B, Rare 152 B). Scripts in `rebase/`;
side `rh` = rebased head, `m2` = main 18024db, `rb` = rebased base 8e7dd4d.

- Gate: full gate plus native-core commands and release:packages:pack passed on 1e1a302
  (`outputs/gate-1e1a302.out`).
- Instructions (callgrind, release bindings): no-table page LayoutEngine::update m2 371,273,719,
  rh 372,169,055 (+0.24%); 1,000-row table table::compute rb 99,732,620, rh 99,635,056
  (`rebase/cg2.log`, `outputs/cg.18024db.*`).
- Sweeps (stopped at the coordinator's request, r23 pass 111): rh finished every t968 and
  new-seed chunk (176 of 176 outputs): 118 failing cases, the same set as 48374fe. m2 got 108 of
  176 outputs: t968 seeds 1-6 in full and 300 of n101's 400; n101's rest and n102-n105 not run
  on m2. t967's seeds (`run967.sh` part) not run on either side. On the 54 chunks both sides
  finished: rh 82 failing, m2 86, head-only 0 (`rebase/partial-cmp.txt`).
- Chromium 159, new seeds, fresh final geometry: rh 114,015 boxes off by >1px over all 2,000
  (48374fe: 114,015). On the 300 n101 cases with m2: rh 16,187, m2 17,917; rh closer in 228,
  same 40, further in 32 (listed in `rebase/partial-cmp.txt`). 7 of 4,400 rh cases differ in
  final geometry from 48374fe (main's float fix).
- `outputs/sweep-out.tgz` now holds `out/` and `out967/` with the rh and m2 outputs;
  `outputs/*.tgz` are force-added (the repository ignores `*.tgz`).
