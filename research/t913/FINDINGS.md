# t913: child-list changes under positional selectors

Landed change: `perf(native-core): restyle only the children a child-list change moves` (the commit below this one). Why and the rules are in `docs/design/incremental-restyle.md`.

Machine: 4-vCPU cloud container, Node 22.24.0. Base 1e67b41 (release binding md5 e4a1f98e), head 7ff13e8 (abeb3e1d; same code as the landing commit before its rebase). monitor-native-dom f397ba0.

- `data/append-1000.jsonl` (`scripts/append.mjs`, median of 3 per process, 3 interleaved rounds base/head/A-A): 1,000 rows appended with a style read after each. `:first-child` 1.8-2.2 s -> 0.16 s; `.row + .row` 1.9-2.8 s -> 0.17 s; `:empty` 1.8-2.4 s -> 0.14-0.33 s; no rule 0.16 s both; `:nth-last-child(2)` 1.8-2.1 s both (whole container, as in Gecko). These head rows are from the first head (86fa26a, binding 23728a60); 7ff13e8 only adds the `:has()` exception, re-checked at 0.16 s for `:first-child`.
- `scripts/hascx.mjs`: WPT `has-complexity.html` steps. Without the `:has()` exception, 25,000 appends took 55 s (base 0.12 s); with it 0.12 s.
- Restyle counts (t905's counter patch, one run per side; flush counts differ between runs, so totals are noise-level): antd 109,045 -> 108,556 restyles, Mantine 160,620 -> 163,626. Direct count with `patches/instrument-narrow-path.diff` on 7ff13e8: antd 36 child-list changes take the narrower path, restyling 67 styled elements instead of the 215 under their parents; Mantine 1 change, 1 element.
- `data/paired.json` (`bench:real:paired`, 3 rounds + warmup): antd head/base -0.5% [-1.2%, +5.8%], A/A +4.2%; Mantine -2.7% [-2.9%, -0.3%], A/A -0.2%; both within noise, pass counts equal (1980/2011, 14839/17275).
