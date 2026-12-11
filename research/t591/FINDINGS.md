# t591: realm mode vs happy-dom and jsdom on vmThreads vs native-dom default, radix-ui

Setup: one container (4 cores, 15 GB), nothing else running. native-dom main `b3254ee0e`, release binding with layout
(md5 `e130f792`), installed with `bench:real:install`; harness `bench:real:raw --suite=radix-ui`, one run per
invocation, `--runs=1 --warmup=0`, sides interleaved in rotating order by `scripts/rounds.sh`. Radix UI unit project at
`0c576f6a` (suite catalog). r0 (first run per side in a fresh root) is discarded; r1-r3 are timed. Wall and peak PSS come
from the harness JSON; CPU is user+sys of the run's reaped children (bash `times`, differenced). Data: `data/`.

## Eligibility (one run per side, `bench:real:sweep`, `data/sweep.json`)

| Side | Result | passed / total / skipped |
| --- | --- | --- |
| native-dom default | pass | 1188 / 1204 / 9 |
| realm (`--pool=vmThreads`) | pass | 1188 / 1204 / 9 |
| happy-dom vmThreads | pass | 1162 / 1204 / 35 |
| jsdom vmThreads | **fail** | 1187 / 1204 / 9 |

- jsdom vmThreads fails `focus-scope.test.tsx > unmount timer > does not read realm globals after the environment has
  been torn down` (`TypeError: Cannot redefine property: document` from `vi.stubGlobal('document', undefined)`; the
  test targets realm globals). Not timed, per the brief.
- happy-dom vmThreads executes a different test set: 26 more tests skipped (35 against 9), so per-test ratios are given.

## Results (medians of r1-r3; per-round values in brackets)

| Side | Wall s | CPU s | Peak PSS MB | Executed (passed) |
| --- | --- | --- | --- | --- |
| native-dom default | 11.2 [11.2, 11.0, 11.5] | 31.1 [31.5, 30.7, n/a] | 524 [514, 524, 533] | 1188 |
| **realm** | **7.9** [7.8, 8.1, 7.9] | 19.8 [19.8, 20.6, 19.5] | 822 [822, 850, 807] | 1188 |
| realm A/A (second invocation) | 7.9 [7.9, 7.7, 7.9] | 20.0 [20.0, 19.4, 20.0] | 856 [882, 856, 804] | 1188 |
| happy-dom vmThreads | 7.4 [7.4, 7.3, 7.6] | 17.5 [17.5, 17.2, 17.9] | 939 [939, 961, 920] | 1162 |
| jsdom vmThreads | not timed (fails, above) | | | |

(The r3 default run was re-run alone after a stale run of an aborted launch wrote that file, so it has no CPU figure.)

Ratios: realm / default wall 0.71, CPU 0.64, PSS 1.57x. Realm / happy-dom-vm wall 1.07, CPU 1.13, PSS 0.88x.
Per executed test (wall ms, CPU ms): default 9.4, 26.2; realm 6.6, 16.7; happy-dom-vm 6.4 (1162 tests), 15.1.
Realm is 6-7% slower in wall and 13% more CPU than happy-dom on the vm pool on this suite, with 12% less peak PSS;
it is 29% faster than native-dom default, at +57% PSS. A/A of realm agrees within 1% wall and 1% CPU (PSS 4%).

## Realm flakiness

Realm exits non-zero in some runs although all 1188 tests pass: two `ReferenceError: window is not defined` unhandled
errors from react-dom's `performWorkUntilDeadline` (a scheduler callback after teardown), originating in
`tabs.test.tsx` and `popper.test.tsx`. Counts: clean launch r0 and r1 of `realm` failed (2 of 8 realm-side runs; r2, r3
and all four A/A runs passed); in an earlier aborted launch (data discarded, partly overlapping runs) 3 more of 8 failed,
and a probe run failed after the passing sweep run. Wall and PSS of failing runs are in line with passing ones, so the
medians include them. This is a realm-mode defect to look at (a task for the realm-default switch, "realm passes where
default passes"); happy-dom vmThreads and native-dom default had no unhandled errors in any run.

## Caveats

Short runs (7-11 s), three rounds, 4 cores. Peak PSS is sampled (16 samples at this length), so differences under
about 5% are noise. No harness or main code changed.
