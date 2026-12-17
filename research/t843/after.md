# t843: the undici guard change, timed

Change: `perf(vitest)` on top of main f97a5d5 (`packages/vitest/src/node/environment.ts`): after 16,384 guarded reads of `Event`, `EventTarget` or `File`, the worker loads undici through `node:http`'s lazy `WebSocket` export, so later reads skip the call-site check. Release binding of f97a5d5 (md5 b09ec1e5..., 19,320,008 bytes) on every side; only `@native-dom/vitest`'s dist differs. Node 22.23.5, 4 vCPU.

## ckeditor5 (Trilium 30d9a544), 8 heaviest files, one worker

6 rotating rounds (base, new, new again as A/A), 441 tests passing on every side and run. Summed passing-test time:

| Round | base    | new     | A/A     | new/base | A/A/base | A/A/new |
| ----- | ------- | ------- | ------- | -------- | -------- | ------- |
| 1     | 29.19 s | 27.35 s | 26.87 s | 0.937    | 0.920    | 0.982   |
| 2     | 28.13 s | 26.55 s | 26.09 s | 0.944    | 0.928    | 0.983   |
| 3     | 28.49 s | 27.71 s | 26.60 s | 0.973    | 0.934    | 0.960   |
| 4     | 30.73 s | 27.05 s | 26.71 s | 0.880    | 0.869    | 0.987   |
| 5     | 29.28 s | 27.50 s | 27.10 s | 0.939    | 0.926    | 0.985   |
| 6     | 28.26 s | 26.37 s | 28.99 s | 0.933    | 1.026    | 1.100   |

Medians: base 28.84 s, new 27.20 s, A/A 26.79 s (new/base 0.938). Wall medians 34.9 / 33.2 / 32.8 s.

CPU profile of the same 8 files after the change (one sample): worker CPU 53.9 s -> 48.2 s; the guard bucket 2.75 s -> 0.55 s (the bounded checks before each worker loads undici).

Whole suite, 4 workers, 3 rounds: summed passing-test time base 263.7/252.2/241.8 s, new 263.4/227.4/241.7 s, A/A 245.7/254.6/223.9 s. The A/A ratio ranged 0.93-1.12, so the whole-suite run can't resolve a 5% change; the single-worker subset above can.

## bits-ui (monitor-native-dom harness checkout, realm default)

4 rotating rounds, 1,609 passing on every run. Summed passing-test time medians: base 148.8 s, new 144.1 s, A/A 149.7 s; new/base per round 1.049, 0.964, 0.917, 1.032 against A/A/base 1.001, 0.968, 1.023, 0.979. No change, as expected: bits-ui never reaches the guard (no guard samples in its profile).

## Screen

`pnpm --filter @native-dom/bench screen -- --sides=base=<f97a5d5 worktree>,head=<change> --runs=3`: no CHANGED row on the second run. The first run flagged `import-runtime` (retained +1.5%, CPU -51%) because the fresh base worktree had no code cache yet; the runtime is identical on both sides. The screen can't see this change: its env-setup probe doesn't read `Event` thousands of times.
