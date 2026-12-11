# t605: realm mode vs native-dom default vs Chromium, umbraco-ui

Setup: one container (4 cores, 15 GB), nothing else running. native-dom main `9b63a88`, release binding with
layout (md5 `d36ddceb`), two installs (`.ndA`, `.ndB`, `scripts/install.sh`). Project: Umbraco.UI `7aa90326`, root
browser tests, Vitest 5 (the suite's). `scripts/bm.sh` runs 4 sides in rotating order, own `--fsModuleCachePath`
each, timing and tree peak PSS from `scripts/mem-run.mjs`:

- `chromium`: the project's own browser project (Playwright, default isolation).
- `ndD`: native-dom default (`nativeDomBrowser()`, pool threads), `.ndA`.
- `ndR`: native-dom realm, `.ndA` with `--pool=vmThreads` on the command line (config `vitest.package.config.ts`).
- `ndR2`: A/A of `ndR` on the `.ndB` install.

r0 is the eligibility run (cold cache, first in a fresh root) and is discarded from the medians; r1-r3 are the
three timed rounds. No harness or main code changed (bench:browser has no `--pool`, so the project's Vitest ran
directly, as the brief allows). Data: `data/` (`bm.jsonl`, per-run JSON reports and gzipped logs).

## Results (medians of r1-r3; per-round values in brackets)

| Side | Wall s | CPU s | Peak PSS MB | Passed / failed / skipped |
| --- | --- | --- | --- | --- |
| chromium | 9.9 [9.7, 10.3, 9.9] | ~25 (note) | 1443 [1547, 1443, 1424] | 1122 / 0 / 0 |
| ndD native-dom default | 13.4 [13.1, 13.4, 15.4] | 38.8 | 616 [511, 640, 616] | 1122 / 0 / 0 |
| **ndR native-dom realm** | **9.3** [8.8, 9.3, 10.8] | 27.4 | **986** [943, 1157, 986] | 1122 / 0 / 0 |
| ndR2 A/A of ndR | 9.1 [9.1, 8.5, 9.1] | 27.2 | 980 [980, 1026, 956] | 1122 / 0 / 0 |

All sides run 87 files and 1122 tests in every run, eligibility included. Ratios: realm / default wall 0.69,
CPU 0.71, PSS 1.60x; realm / Chromium wall 0.94, PSS 0.68x.

CPU note: for Chromium, `mem-run`'s `times` figure (12 s) misses Chromium's processes that aren't reaped
as children of the wrapper; the sampled per-pid figure (about 25 s) is the usable one. The native-dom sides agree
on both.

## Verdict

(a) Realm peak PSS below Chromium: **yes**, 986 MB against 1443 MB (0.68x), in all three rounds
(max realm 1157 against min Chromium 1424).
(b) Realm passes where default passes: **yes**, 1122/1122 on both, no failures or skips on any side.

Realm is also faster than default (0.69x wall) and level with Chromium's wall (0.94x, within noise).
Realm uses more memory than default (+370 MB), as expected for a kept worker.

Noise: runs are 9-15 s, so each wall time is a handful of rounds on a short suite; A/A of the realm side is
within 2% on wall and 1% on median PSS, but single-run PSS spreads by about 200 MB (realm 943-1157). Three
rounds only. Not verified: that `--pool=vmThreads` was applied beyond the observable differences (wall, CPU and PSS
differ from default in every round as realm mode does).
