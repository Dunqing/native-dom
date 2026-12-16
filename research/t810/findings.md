# t810: setup budget regression between d79bb92 and 269aea4

## Result

The +10% on `load/browser` and `load/node` in Setup budget run 49810520791 (269aea4) comes from GC timing in the bench's bare worker. A real Vitest worker doesn't show it. Each bench worker runs one major GC in its first few hundred milliseconds. At d79bb92 that GC falls just after `environment.setup()`, outside the timed window. The runtime has since grown by about 200 KB of heap after import (mostly code: the script source and function metadata the code cache brings back), so the GC now starts inside `setup()`. No commit adds setup work. The first step comes from 12afe3e (the xml-rs parser port, +2000 lines of runtime), and later commits push the GC further into the window (98f4d03's 412 accessors among them).

Nothing in `packages/runtime` or `packages/vitest` needs a fix. The proposed fix is in the bench (below).

## Setup

- 4-core container, Node 24.24.0 (the workflow's Node 24). Node 22.23.5, this container's default, doesn't show the effect: good 9.4 ms vs bad 9.5 ms setup, 200 rounds.
- Sides built with `screen:side` (release binding with `alloc-counter`, about 19 MB each; 5c20a96 and 98f4d03 share an md5, as no native file changes between them). One shared `CARGO_TARGET_DIR`, built one after another.
- `bench:load` = `packages/bench/src/screen/load.ts` (interleaved, code cache warm). `gcprobe*.mjs` use the same worker `execArgv` and record `gc` performance entries per phase.

## Measurements

`bench:load`, setup medians (ms). Each block is one interleaved run:

| side             | commit  | browser, 60 rounds | node, 60 rounds |
| ---------------- | ------- | ------------------ | --------------- |
| good             | d79bb92 | 10.7               | 13.5            |
| b13              | 14931de | 10.4               | 12.8            |
| b26              | 3467229 | 10.7               | 12.5            |
| b39              | 0de62cf | 14.4               | 15.3            |
| p98              | 5c20a96 | 14.6               | 14.6            |
| c98              | 98f4d03 | 14.5               | 15.0            |
| bad              | 269aea4 | 12.9               | 15.6            |

| side | commit  | browser, 80 rounds | node, 80 rounds |
| ---- | ------- | ------------------ | --------------- |
| b26  | 3467229 | 12.8               | 11.1            |
| c27  | 12afe3e | 16.2               | 13.2            |
| c30  | 89cbbd1 | 14.7               | 13.6            |
| c38  | d668b0a | 15.8               | 14.2            |
| b39  | 0de62cf | 15.9               | 13.5            |

Import time doesn't move beyond noise (p25-p75 spread about ±8 ms on this machine). An earlier run, 100 rounds, good vs bad: setup 12.8 vs 16.4 ms browser, 12.1 vs 15.9 ms node, close to CI's +3.5 ms total.

Major GCs (`kind` 4) per worker, browser options, 40 rounds per side (`gcprobe2.mjs`):

| side | commit  | in import | in setup | in the 300 ms after | setup with / without one in setup (ms) |
| ---- | ------- | --------- | -------- | ------------------- | -------------------------------------- |
| good | d79bb92 | 0.00      | 0.03     | 0.97                | 16.6 / 10.0                            |
| b26  | 3467229 | 0.00      | 0.00     | 1.00                | - / 10.0                               |
| c27  | 12afe3e | 0.03      | 0.15     | 0.82                | 16.5 / 10.6                            |
| main | 8c62aee | 0.10      | 0.65     | 0.25                | 14.9 / 9.9                             |

Used heap right after import: 15.18 MB (d79bb92), 15.16 (3467229), 15.28 (12afe3e), 15.37 (8c62aee). On the main thread (`prof.mjs`, CPU profile of `setup()` alone, 14 runs per side) 3467229 and 12afe3e take 11.1 and 10.3 ms with the same profile, so `setup()` runs no new code.

With a fixed DOM workload after setup in the same bare worker (`gcprobe3.mjs`, 50 rounds), the totals still differ: import+setup+work 119.1 / 122.0 ms (d79bb92, twice) against 129.3 ms (main). There the GC that d79bb92 takes during the workload costs less than the one main takes in setup.

## A real Vitest worker

40 one-test files, `environment` pointed at each side's `packages/vitest/dist/index.js`, Vitest's own `environmentSetupDuration` per file (`envbench-reporter.mjs`), sides interleaved, `--maxWorkers=1`:

| pool    | runs per side | d79bb92 median (p25-p75) | 8c62aee median (p25-p75) |
| ------- | ------------- | ------------------------ | ------------------------ |
| threads | 8             | 79.5 (71.1-86.5 range)   | 79.2 (67.4-92.0 range)   |
| forks   | 20            | 88.9 (84.4-92.8)         | 88.4 (85.7-94.3)         |

With 4 workers, 6 runs: threads 93.4 vs 93.3, forks 93.5 vs 94.5.

The bench worker imports only `@native-dom/vitest`. A Vitest worker has already loaded Vitest's runner, so its heap is larger before the environment loads. In `gcprobe4.mjs` the worker first imports `vitest/dist/index.js`, then the bench body (40 rounds). Both sides then take their one major GC during the environment import (1.00 per worker) and none in setup: setup 10.1 ms (d79bb92) vs 10.7 ms (main), import 57.3 vs 56.4 ms.

## Proposed fix

In `packages/bench/src/screen/load.ts`, have the worker import Vitest's worker-side modules before `t0`, as a Vitest threads worker has them loaded when it imports the environment. The timed window then sees the same heap state as a real worker, and a threshold crossing stops counting as a regression. Verify by dispatching Setup budget on a branch with the change (both sides are measured in the same run, so the baseline in `benchmarks/setup-budget.json` doesn't need to move).

Alternative: move the baseline to current main. That needs the user's approval, and the next ~100 KB of code would trip it again in the same way.

Not checked: CI's runners (they're faster, about 34 ms total against about 70 ms here). The workflow's own run would confirm the fix there.
