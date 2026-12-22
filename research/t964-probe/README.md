# t964 probe (review of wip/perf-2-t962 48ba911; base 8aaa612; main 1950207)

`probe.sh` runs t962's `zz_probe` (research/t962-probe/probe.rs appended to layout/tests.rs) on a side.
`gen.py 1 300 8 > r1.txt`: 300 random tables with 8 mutations each (cell, row, row group moves
between two tables and divs; row, group, table and cell display/style changes; layout-read attributes;
30% batched). `r1.<side>.panics`: verify panics. Head and 8aaa612 panic on the same 15 cases, main on
9 of them. The 6 head-only ones minimize (`minimize.py`, `minhtml.py`) to `h62/h176/h249/h266.txt`:
a cell in a display:block row of a collapsing table, then any later relayout.
`m6.txt` case 0: incremental (m6.basenv / m4.head, release-like geometry) vs case 1 fresh vs Chromium
(`m6.chrome`); `m4.main`: main.
