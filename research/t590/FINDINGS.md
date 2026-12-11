# t590: realm vs vm pools on tldraw-editor

Measured on main b3254ee0e (realm side built from main, native-dom 0.0.0 packed install), one 4-core/15 GB container, one run at a time, tldraw-editor at the harness's pinned commit. `bench:real:raw --runs=1 --warmup=0` per invocation (`--pool` is per invocation), 3 interleaved rounds (default, realm, happy-dom vmThreads, realm A/A). The first run in the fresh root (native-dom default, `data/elig-default.json`) was discarded. CPU = user+sys of the whole harness process tree. Scripts: `scripts/rounds.sh`; raw data: `data/`.

## Eligibility (one run each)

| side | result |
|---|---|
| native-dom default | pass 1185/1289, 104 known failures skipped |
| native-dom realm (`--pool=vmThreads`) | pass 1185/1289, 104 skipped |
| happy-dom vmThreads | pass 1185/1289, 107 skipped (3 more known `window.alert` failures) |
| jsdom vmThreads | FAIL: 1183/1289, 2 failures in `UserPreferencesManager.test.ts` ("should work in server environment (no window)", "should handle empty disposables set"): `TypeError: Cannot delete property 'window' of [object Window]`. A jsdom vm-context limitation, not a harness bug. Untimed per the brief (eligibility run: 5.23 s wall, 1146 MB PSS). |

## Timing (median of 3 rounds)

| side | wall | CPU (user+sys) | peak PSS | tests |
|---|---|---|---|---|
| native-dom default | 11.64 s | 35.8 s | 557 MB | 1185/1289 |
| native-dom realm | 5.14 s | 15.1 s | 945 MB | 1185/1289 |
| realm A/A (second set) | 4.93 s | 14.9 s | 929 MB | 1185/1289 |
| happy-dom vmThreads | 4.46 s | 12.9 s | 1043 MB | 1185/1289 |

Per-round walls: default 11.81/11.64/11.53; realm 4.90/5.14/5.15; A/A 4.98/4.93/4.93; happy-dom 4.30/4.54/4.46. Realm vs A/A differ by about 4%, so the noise floor is about that.

## Findings

- Realm is 2.3x faster than native-dom default in wall time and 2.4x in CPU, but uses about 1.7x the peak PSS (945 vs 557 MB).
- On this suite happy-dom on vmThreads is faster than realm: about 13% less wall (4.46 vs 5.14 s) and 15% less CPU, beyond the A/A noise. It uses about 100 MB more PSS. Realm does not beat happy-dom vm here.
- jsdom vmThreads fails 2 tests (a jsdom limitation) and was not timed.
- Counts match across the three passing sides (1185 passed of 1289; happy-dom skips 3 more known failures).
