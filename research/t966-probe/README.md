# t966 probe: regressions on main 1950207 since packages-v0.0.14?

Answer: none found. v0.0.15 ships no layout regression these probes can see.

## Setup

`probe.rs` is t962's `zz_probe` (appended to `packages/native-core/src/layout/tests.rs`) plus a
`PROBE_FRESH` hook: after the mutations it lays the same DOM out with a new `LayoutEngine` (a full
layout). `probe.sh v14|main cases out` runs it on a worktree of `packages-v0.0.14` (b90a068) or main
`1950207`. Outputs per input `X.txt`: `X.<side>` debug verify (panics), `X.<side>.nv` release-like
incremental geometry (`PROBE_NOVERIFY=1`), `X.<side>.fr` fresh full layout (`PROBE_NOVERIFY=1
PROBE_FRESH=1`), `X.chrome` Chromium 159.0.8154.112 (`chromium.js`). `cmp.py`/`cmp2.py X` compare
them: an incremental regression is an element whose v14 incremental equals v14 fresh while main's
does not; a full-layout change is v14 fresh != main fresh, checked against Chromium (0.1px).

## t964's 9 cases (`nine.txt`, gen.py seed 1 cases 6 52 76 84 99 127 147 239 285)

All 9 panic on v0.0.14 with the same message as on main, and the incremental and fresh geometry
are the same on both sides (only case 4 differs, by a text-width change that also shows in the
fresh layout). Pre-existing: they predate v0.0.14, so no bisect.

Minimized (`mini.py main`, `min/N.txt`, `mins.txt`), they are one cause: a tbody or tr with a
non-table display (block, flex) that is a direct child of a table after another row group. The
moves in the random cases only build that shape; `var2.txt` case 0 shows it without a move:

```
CSS td{padding:1px} u{display:inline-block;width:10px;height:40px;vertical-align:top}
<table id=t0><tbody id=g1></tbody><tbody id=g0><tr id=r0><td id=c0><u id=s0></u></td></tr></tbody></table><div id=d></div>
1. g0.style = 'display:block'   2. d.style = 'width:5px' (any later relayout)
```

| | incremental | fresh | Chromium 159 |
| --- | --- | --- | --- |
| t0 | 0x0 | 0x0 | 20x50 |
| c0 | (0,0) 12x42 | 0x0 | (4,4) 12x42 |
| s0 | (1,1) 10x40 | 0x0 | (5,5) 10x40 |

The full layout drops the box (no anonymous table wrapper for a non-table child of a table, CSS 2
17.2.1), and the incremental layout keeps stale geometry for its descendants. Both are wrong
against Chromium, identically on v0.0.14 and main. Without the earlier row group (`var.txt` 0, 4)
the box is laid out but unwrapped (t0 12x42 vs Chromium 20x50), the same on both sides.

## 300 new random cases (gen.py seeds 2, 3, 4; 100 cases x 8 steps each: `r2.txt`..`r4.txt`)

- Debug verify panics: seed 2: 5/5 (v14/main), seed 3: 2/2, seed 4: 3/3, the same cases with the
  same messages on both sides.
- Incremental regressions (v14 incremental = fresh, main not): 0 in all 300.
- Full-layout changes v14 -> main: 17, 20, 19 cases. No element where v14 matches Chromium and
  main does not. By distance to Chromium over the changed elements, main is closer in 45, v14 in
  5, tie in 6. The 5 where v14 is closer (r2 0, 91; r3 45; r4 11, 33) are rowspan/colspan tables
  that both sides lay out wrong: main's cell `height:50px` now gives a 52px border box as Chromium
  (`h.txt` case 0: v14 50, main 52, Chromium 52), which moves the wrong rowspan rows further, or a
  sub-pixel text width.
