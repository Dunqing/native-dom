# t914: review of t913 (edge-child invalidation)

Machine: 4-vCPU cloud container, Node 22.24.0, Chromium 159.0.8154.112 (Playwright). Release bindings: main 835859b `dbefbb42`, t913 af68db9 `bc1fd52a`, c034efa `a26697d8`, final b0e3293 `e05bfd64` (eed3578 differs from b0e3293 in comments and docs only).

## Correctness

- Rust verify mode with the edge-only and `:has()`-over-edges sheets in `scripts/fuzz_tests-edge-sheets.rs` (`FUZZ_SHEET=edge|has`): af68db9 passed 240 seeds of 120 steps; b0e3293 passed 180 seeds (edge, has, default sheets). Mutants dropping the edge or later-sibling restyle fail 5/8 and 2/8 seeds.
- Chromium differential (`scripts/harness.js`, `run.mjs`, `compare.mjs`): 32 positional rules (`:first-child`, `:last-child`, `:only-child`, `:empty`, `:nth-*`, `:*-of-type`, `+`, `~`, inside `:is`/`:not`/`:where`/`:has`, `::slotted`, `:host`) over random insert, prepend, remove, move, text and class changes, light tree and a shadow tree, 300 seeds x 40 steps, two sheets (with and without `:has()`). af68db9 equals main in all 600 seeds. Results in `data/chromium-differential.txt`.
- Pre-existing on main, fixed in c034efa: `:empty + *` among a shadow root's children stayed stale after an earlier sibling's emptiness flipped (110 of 300 seeds; parent flags are read from a shadow root, which has none).
- t913 regression, fixed in b0e3293: `.x:has(~ div + .a)` stale after inserting `div` before `.a` (found by /code-review; main passes through its whole-container restyle).
- Remaining: 14 seeds differ from Chromium where Chromium itself is stale (Chromium with a forced full restyle equals native-dom at every step); 5 seeds of `:has(:first-child + .x)` are stale in native-dom on main too (verify mode aborts), cause not found.

## Restyle counts (instrumented af68db9, t905 counters plus t913's patch, one run each)

- antd: 42 child-list changes take the narrow path, 69 styled elements restyled instead of 232; 108,870 restyles in the run; 1980/2011 passed.
- Mantine: 1 change, 0 restyled instead of 1; 163,989 restyles; 14839/17275 passed.
- Not rerun on b0e3293.

## 1,000 appends with a style read after each (`scripts/append.mjs`, median of 3 per process, 3 interleaved rounds)

`data/append-final.txt` (main / af68db9 / b0e3293 / A/A main), ms: `:first-child` 2223-2955 / 153-208 / 161-196 / 2751-3296; `.row + .row` 2414-2941 / 160-179 / 170-258; `.row:has(b)` with `:first-child` 2488-4429 / 212-288 / 2910-3174; `.row:has(~ .row.on)` with `:first-child` 2782-3463 / 562-1055 / 2222-3487; no rule 149-211 / 149-239 / 153-196.

t913's own numbers (1.8-2.8 s -> 0.14-0.33 s) match its data in `research/t913/data/append-1000.jsonl`, except that one `:first-child` base round took 3.0 s, outside its stated 1.8-2.2 s; its head rows were measured on 86fa26a, not the landing commit. On this machine main is slower (2.2-3.7 s) and af68db9 0.15-0.28 s.
