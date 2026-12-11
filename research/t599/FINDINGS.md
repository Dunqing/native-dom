# t599: realm vs vm pools on lexical (blocked at the eligibility check)

Measured on main 8f0f758 (native-dom build: release binding, installed via bench:real:install), Node v22.23.5, 4 CPUs, one run per side, `bench:real:sweep --suite=lexical`. Lexical b753a6ad.

| side | exit | passed | failed | skipped | total | wall s | peak PSS MB |
|---|---|---|---|---|---|---|---|
| native-dom default | pass | 11804 | 0 | 14 | 11833 | n/a (sweep, see data) | |
| realm (native-dom, vmThreads) | FAIL | 6287 | 5389 | 14 | 11705 | 138 | 3875 |
| happy-dom vmThreads | FAIL | 6088 | 5284 | 318 | 11705 | 136 | 3067 |
| jsdom vmThreads | FAIL | 6287 | 5389 | 14 | 11705 | 138 | 3390 |

All three vm sides fail alike (262 of 506 files; realm and jsdom have identical counts), so the cause is the vm pool, not the DOM: 2327 x `TypeError: Object is not disposable.` from `using` (oxc `usingCtx` helper) in lexical's tests, e.g. `packages/lexical-extension/src/__tests__/unit/BlockIdExtension.structure.test.ts:338`, plus one `SyntaxError: Unexpected token 'export'`. Likely the `Symbol.dispose` of the vm context differs from the one lexical's objects define (not diagnosed). No timing is meaningful with half the tests failing, and the harness may not be changed in this task, so no timed rounds were run.

Needed: a harness/vm-pool fix for `using`/Symbol.dispose in vm contexts (apply to all three sides), then rerun.
