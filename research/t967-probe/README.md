# t967 probe (fix of t964's must-fix; base 48ba911, main 1950207)

Head: wip/perf-2-t967 714e08d (fix) + 765e412 (perf).

- `probe.rs`: t962's zz_probe (append to layout/tests.rs) plus `PROBE_FRESH=1`: verify off,
  each relayout compared with a fresh LayoutEngine on the same DOM (release-like geometry),
  `#diff step N id` on the first differing box per step.
- `gen2.py`: t964's gen.py extended (border-collapse toggles incl. borders/rtl, rowspan 0/2/3
  and colspan 2/3 set and removed, vertical-align, row/cell/group display changes incl. a
  display:block row from the start, attribute-only changes on cell content, rows and groups,
  moves of cells/rows/groups between 2-3 tables, cells into row groups). `s11`..`s18` =
  `gen2.py <seed> 300 8` (2,400 sequences); `r1.txt` = t964's `gen.py 1 300 8`.
- `run.sh <bin> <side> cases...`: verify run and fresh run per file. `cmp.py`: per-case sets.
- `out/`: main 1950207 vs 5bad9f0 (first fix, same semantics as 714e08d); `outf/`: 765e412.
- `time.mjs`: t962's (plain 1,000-row table). callgrind numbers in results/t967-a1.json.

Result: every case and every step with an incremental-vs-full difference on head also has one
on main (head 175 cases / 474 steps, main 176 / 475; head-only 0). Seed 1: the same 9 cases
as main (t966's pre-existing family); 48ba911 had 15.
