# t594: chatwoot, native-dom realm vs happy-dom / jsdom on vmThreads vs native-dom default

One container (4 cores, 15 GB), nothing else running during timing. Chatwoot at its pin (`829c3ab2`, Vitest 5.1.2, Vite 7.3.3, TZ=UTC).
native-dom built from main `b3254ee0e` (release binding, stylo, no layout; `bench:real:prepare`). Every side was measured on that commit.
Method as t583 (`scripts/bm.sh`, `mem-run.mjs`, `summarize.py`): one `bench:real:raw --suite=chatwoot --runs=1 --warmup=0` per run; wall and
tree peak PSS from the harness JSON, CPU (user+sys of all descendants, incl. ~1-2 s harness tsx) from mem-run. Sides: nd default, rm realm
(`--pool=vmThreads`), hv happy-dom vmThreads, jv jsdom vmThreads, plus A/A (ndAA, rmAA). Round 0 = one-run eligibility check in a fresh
root, discarded. Rounds 1-3 reported, rotating order. Data in `data/` (`bm.jsonl`, `rN-<side>.json/.log`, `summary.txt`).

## Eligibility (round 0, one run per side)

| Side | passed / failed / skipped | Notes |
| --- | --- | --- |
| native-dom default | 5568 / 2 / 90 | 2 accepted known failures (portal.spec.js, DOMHelpers.spec.js tests); exit 0 |
| realm | 5558 / 0 / 88 | exit 1: those two same files fail to LOAD ("Cannot use import statement outside a module", jsdom's parse5 ESM via CJS); so their ~12 tests do not run |
| happy-dom vmThreads | 5500 / 7 / 108 | 7 failures (commandBar x3, portalTheme x2, Email bubble, ReportDrilldownCard); exit 1 |
| jsdom vmThreads | 5557 / 1 / 88 | urlParamsHelper: `Cannot redefine property: window`; exit 1 |

No side is fully clean on the vm pools. Failures are ≤0.2% of tests, so all four sides were timed (as t583 did); the test sets differ slightly (see per-test ratios).

## Results (medians of rounds 1-3; per-round walls in brackets)

| Side | Wall s | CPU s | Peak PSS MB (max) | P / F / S |
| --- | --- | --- | --- | --- |
| native-dom default | 120.8 [120.8, 118.4, 132.0] | 389 | 961 (999) | 5568 / 2 / 90 |
| default A/A | 119.9 | 387 | 1004 (1059) | same |
| **realm** | **54.0** [42.8, 55.3, 54.0] | 170 | 1630 (1677) | 5558 / 0 / 88 |
| realm A/A | 50.7 [44.8, 50.7, 54.6] | 160 | 1620 (1758) | same |
| happy-dom vmThreads | 46.2 [43.1, 46.2, 48.8] | 127 | 6763 (6784) | 5500 / 7 / 108 |
| jsdom vmThreads | 50.0 [50.0, 47.8, 58.1] | 142 | 6263 (6568) | 5557 / 1 / 88 |

A/A ratios (wall, CPU, PSS): default 0.99 / 0.99 / 1.04; realm 0.94 / 0.94 / 0.99. The vm sides are noisy here (spread 15-25%; realm
rounds 42.8-55.3 s), so wall differences under ~10-15% are not resolved with 3 rounds. Memory and the large ratios are solid.

| Ratio | Wall | CPU | Peak PSS |
| --- | --- | --- | --- |
| realm / default | 0.45 | 0.44 | 1.70x |
| realm / happy-dom vm | 1.17 | 1.33 | 0.24x |
| realm / jsdom vm | 1.08 | 1.20 | 0.26x |
| happy-dom vm / jsdom vm | 0.92 | 0.90 | 1.08x |

Per passed test, realm / happy-dom wall 1.16 (realm runs 5558 vs 5500 passed; sets differ by 42 tests plus the 2 realm load failures).

## Reading

- Realm is 2.2x faster in wall and CPU than default for 1.7x its peak PSS.
- Against the vm pools of the other DOMs, realm is about 8% (jsdom, within noise) to 17% (happy-dom) slower in wall and 20-33% more CPU, but uses 0.24-0.26x of their peak PSS (1.6 GB vs 6.3-6.8 GB).
- Realm's one eligibility gap: two files load jsdom's parse5 as ESM-in-CJS and fail to load, the same files default mode already lists as known failures.
- Caveats: 3 rounds, noisy vm-side spread; CPU includes the harness's tsx process; no Chromium side (not requested).
