# t972 probe data

Review of the table task (t971 series rebased onto main 18024db as wip/perf-2-t972 113cb22).
Chromium 159.0.8154.112. "Worse" counts the boxes more than 1px off Chromium (t971's metric).

## t971's 2,000 sequences (gen971 seeds 101-105)

Head against main: better 1,030, worse 156, same 814 (t971 counted 157). Off boxes in all:
head 114,015, main 125,799. `min/n10x_N.txt` holds each worse sequence minimized (line 1 the
CSS, line 2 the case); `final_classes.json` gives its cause.

| Cause | Count | Caused by the task | Main right | Real pages |
| --- | --- | --- | --- | --- |
| C1 anonymous cell or row in a collapsing table loses its half borders; with no cell the table is 0x0 | 69 | yes | yes | low to medium (`tr{display:flex/block}`, moved nodes) |
| C2 nested table as a baseline-aligned cell's content: inner top border, spacing and padding counted twice | 26 | yes (t968's known gap) | yes (row height) | medium (nested-table layouts, resets setting `vertical-align:baseline`) |
| C3 cell baseline taken from a later line after a flex, grid or overflowing first child | 14 | yes (t961/t962 known gap) | yes | medium |
| C4 colspan past the last started column in a collapsing table: `half_borders` doesn't clamp | 7 | yes | yes | medium (`colspan` wider than the grid) |
| C5 `td` blockified in `tr{display:flex}` still shifted by `align_cell` | 6 | yes | yes | low to medium |
| C6 rowspan with non-row children of a row group (`display:block` rows or captions) or `rowspan=0` | 13 | yes | yes | low |
| D gaps main has, exposed (inline-table baseline with an empty cell, canvas with middle alignment, orphan captions) | 10 | no | no | - |
| E unclear, mostly sub-2px | 11 | ? | ? | low |

Repros:

- C1: `<table style='border-collapse:collapse;border:3px solid'><tr style='display:flex'></tr></table>`: Chromium and main 6x6, head 0x0.
- C2: inner `cellspacing=5` table in a baseline cell: shift 13 against Chromium's 6.
- C3: `td{vertical-align:baseline}` `<td><div>A</div></td><td><div style=display:flex><span>f</span></div>x</td>`: head shifts 16px.
- C4: `<table style='border-collapse:collapse;border:6px solid'><td colspan=2></td></table>`: Chromium and main 14, head 11.
- C5: `<table><tr style='display:flex'><td><span id=s>A</span></td><td style='height:40px'>B</td></tr></table>`: s at y 14 against Chromium 1.
- C6: n104_239: table 24 tall against Chromium and main 42.

## My generator (gen972.py, seeds 201-205, 211-212 float-heavy; 2,800 sequences)

Incremental against full layout (NATIVE_DOM_LAYOUT_VERIFY=1 release and fresh-engine
comparison): head 132 failing, main 133, head-only 0. Against Chromium: better 63, worse 8,
same 2,729. The 8 (`min/g*.txt`):

- C7, 3: a block-level abspos box after the start edge of a span with margin, border or padding
  keeps its static position on the line's top (`content_before` counts every `SpanStart` as
  empty); Chromium and main put it below. No table needed:
  `<span style='border:1px double'><span style='display:block;position:absolute'></span></span>`.
- 5 others: orphan `display:table-caption` (main has the gap), a table's min-content width over a
  float with flex content, nested anonymous rows with a float.

## Experimental one-line fixes (`proposed-fixes.diff`, not on the reviewed head)

Rerun on all 164 repros (`patchcount.py`): the `half_borders` clamp fixes the 7 C4 cases,
skipping the shift of a cell whose parent isn't a table row fixes 5 of 6 C5, `SpanStart =>
m.advance != 0.0` fixes the 3 C7; none makes a repro worse. Not run on the full sequences or
the suites.

## Other checks

- t968's 39 (bc): head exact 36, main 10; worse 2 (bc 7, 8: C2 and a nested table in a fixed-height block).
- Callgrind, release bindings: no-table page `LayoutEngine::update` -0.04%; 1,000-row table page
  update +6.3%, `table::compute` +8.7%.
- antd --layout 1893/2011 on both, same 85 failures. Trilium ckeditor5 3300/3337 on both (one
  flaky "scrollable bar" test each).
- 13 hand float/table cases: no incremental failure; head exact 10, main 9.

## b86884e (the reviewed version)

Same final geometry as 113cb22 on all 2,000 t971 sequences and all 2,800 of mine. Callgrind on
the no-table page: update +0.24% and +0.33% over main (two runs, noise 0.07%), against 113cb22's
-0.04%. Table page: update +6.8%, `table::compute` +9.1%. antd --layout 1893/2011 (85 failed,
as main); Trilium ckeditor5 3301/3337, 0 failed.
