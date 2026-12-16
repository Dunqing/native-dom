# t702: the large-heap teardown collection on Linux

## Verdict

On Linux the large-heap collection (86e5f474, still on main at 11178ec) costs time and saves no memory. On Element Web at 4 workers, disabling it while keeping the back-off (variant d) was faster than both installs of 11178ec in 10 of 10 pairings: wall -12.4% and -7.5%, CPU -13.7% and -7.8%, peak PSS -1.4% and +0.1%. React Query at 4 workers was within noise. Under the landing rule, a change that costs time must buy memory, and this one doesn't on Linux. Nothing landed. The user decides between the options below.

## Setup

- Machine: this cloud container, 4 vCPUs (Intel Xeon @ 2.10GHz), 15 GiB, Linux 6.18. The Codespace was not reachable: the session's proxy refuses `user/codespaces`.
- Node 26.15.0 (V8 14.6.202.34), release bindings built per worktree with separate Cargo target dirs (19.1 MB each), installed from packed tarballs with monitor-native-dom 49f15c7 `bench:real:install`.
- Suites: Element Web pin 2673d3f7 and TanStack React Query, realm pool (`ND_COMPARE_POOL=realm`), `--maxWorkers=4`, per-install module cache, `--no-cache`, the benchmark reporter. CPU is the run's rusage from `wait4`. Peak PSS is the harness's 500 ms `smaps_rollup` sampler. Fork starts are counted by a `--require` hook on `vmForks.js` and `forks.js`.
- Variants: (a) 6e686c6; (b) 86e5f47; (c) 11178ec (main with t697); (c2) a second install of (c), the A/A control; (d) (c) with `if (collect && used < releaseHeapBytes)` (`variant-d.diff`).
- Order: a warmup round, then variant order shuffled each round (seed 702 for Element Web, 7021 for React Query). The orders are in `ew.txt` and `rq.txt`. Intervals are bootstrap 95% CIs of the median per-round ratio. "n/N up" counts rounds where the first variant was higher.
- Test outcomes matched in every run: Element Web 8323 passed, 152 skipped, 0 failed. React Query 447 passed.
- Caveats: round 4 of Element Web ran across a restart (the 2 h background limit). Its (d) run overlapped a 2-minute `npm install`, which can only have slowed (d). (b) to (c) also includes 692735c, which keeps realm forks across node-environment files, so (d) vs (c) isolates the large-heap collection and (c) vs (b) doesn't.

## Element Web, 4 workers (5 rounds)

| median            |      a |      b |      c |     c2 |      d |
| ----------------- | -----: | -----: | -----: | -----: | -----: |
| wall s            |  294.4 |  297.2 |  315.9 |  303.1 |  277.4 |
| CPU s             | 1073.3 | 1100.8 | 1177.3 | 1123.5 | 1016.1 |
| peak PSS MB       | 2690.8 | 2758.0 | 2842.1 | 2707.4 | 2768.4 |
| realm fork starts |     10 |      6 |      6 |      6 |      9 |
| leak warnings     |     22 |     12 |     12 |     12 |     18 |

| pair              | wall                         | CPU                          | peak PSS                     |
| ----------------- | ---------------------------- | ---------------------------- | ---------------------------- |
| d vs c            | -12.4% [-16.7, -1.8], 0/5 up | -13.7% [-18.0, -2.3], 0/5 up | -1.4% [-9.8, +1.2], 1/5 up   |
| d vs c2           | -7.5% [-12.3, -4.1], 0/5 up  | -7.8% [-13.9, -4.8], 0/5 up  | +0.1% [-21.1, +5.7], 3/5 up  |
| c2 vs c (A/A)     | -5.0% [-8.6, +6.0], 1/5 up   | -4.8% [-9.3, +5.9]           | -4.8% [-9.7, +15.2]          |
| b vs a            | -2.1% [-11.8, +19.4], 2/5 up | -1.4% [-13.0, +21.0]         | +6.7% [+0.6, +15.2], 5/5 up  |
| c vs a            | +6.2% [-1.0, +26.5], 3/5 up  | +6.4% [-1.3, +28.6]          | +5.9% [-2.0, +15.8], 4/5 up  |
| d vs a            | -5.3% [-12.8, +5.4], 1/5 up  | -6.8% [-14.8, +5.4]          | +4.3% [-0.8, +5.3], 4/5 up   |

The user's Codespace run measured (b) vs (a) at +3.6% wall (4/4). This run doesn't reproduce that (-2.1%, 2/5). Round-to-round drift on this machine is ±10%, so only within-round pairs are compared.

## React Query, 4 workers (20 rounds)

Medians: wall 6.0-6.5 s, CPU 20.3-22.3 s, peak PSS 1267-1311 MB, 4 realm forks and 11 leak warnings on every variant. d vs c: wall -1.0% [-4.2, +0.6], CPU -1.5% [-3.4, -0.3], PSS +0.6% [-3.0, +2.2]. d vs c2: wall +3.1% [-0.9, +5.4], CPU +2.4% [-1.1, +4.7], PSS -0.5% [-2.5, +3.4]. In this run c2 vs c was -4.6% [-7.0, -2.9]. A separate A/A probe of three installs of (c), 10 rounds, gave -0.2%, -1.1% and +0.3% wall (`aa.txt`), so that gap was drift, not an install effect.

## Why it costs time here

A logging copy of (c) (`trace/gc-ct.jsonl`, one Element Web run, 294.9 s wall) recorded each `v8CollectGarbage` call:

- Teardowns with 256 MB or more of used heap: 195 collections, median pause 190 ms, max 434 ms, 39.7 s in all. 185 freed a realm. Median used heap 287 MB, live heap 162 MB, 122 MB freed.
- Small teardowns: 159 collections, median pause 152 ms, 25.4 s in all. (d) keeps these.
- No report ran with 256 MB or more of external memory, so t697's change (11178ec) never triggered on Element Web.

realm-mode.md gives the M4 Max a 12.6 ms median for small collections and 23-41 ms for large ones. Here each pause is 6-12 times longer. The pause blocks the worker's thread, and with 4 workers on 4 CPUs, V8's parallel GC helpers have no idle core. That reading is not verified. Neither is the reason CPU rose more than the pause (39.7 s of pause against 86-161 s of CPU): it may be the memory-reducing GC flushing compiled code that the next file then recompiles. The collections free realms (fork starts 6 instead of 9, leak warnings 12 instead of 18) without lowering peak PSS. The peak comes inside heavy files, and the dispose notification frees the same realms at V8's next mark-compact.

## Options

1. Keep the large-heap collection (no diff). Linux, Element Web 4w: +8.1-14.2% wall and +8.5-15.9% CPU against (d), peak PSS within noise, 3 fewer fork starts and 6 fewer leak warnings per run. Mac: the user's numbers for 86e5f474 (Element Web 12w/4w within noise, Directus 4w RSS -5.3%).
2. Gate it by platform: collect at large teardowns only on macOS (`option-B-gate-darwin.diff`). Linux numbers are (d)'s and Mac numbers are 86e5f474's. The mechanism points at free cores rather than the OS (an assumption, not measured): a 4-core Mac or a 32-core Linux machine may get the other side's trade. Gating by heap size doesn't help here, because all 195 large collections had a live heap under 512 MB.
3. Revert the large-heap part and keep the back-off (`option-C-revert-large-heap.diff`, variant (d) plus comments and realm-mode.md). Linux numbers are (d)'s. On the Mac this gives up what large-heap collection alone measured there: Element Web 12w RSS -2.4% for +2.2% wall, and Directus 4w RSS -7.6%. Directus was not measured on Linux.

Options 2 and 3 fail three tests in `packages/vitest/src/node/realm-gc.test.ts` that assert the large-heap collection: "collects at large teardowns too, by a quarter of the live heap, without the dispose notification", "widens the collection margin after one that frees no realm, and resets after one that does", and "frees finished realm contexts synchronously through the built binding". They need a large-heap fake that expects the dispose notification, or a platform stub for option 2. They are not written yet. Not measured: Umbraco.UI and VueUse (Umbraco.UI runs only through `bench:browser`, and VueUse isn't set up here); (c) and (d) differ only at teardowns with 256 MB or more of used heap, which those suites rarely reach.

## Files

`drive.py` (driver), `forkhook.cjs`, `analyze.py`, `run-all*.sh`, `data/` (Element Web and React Query records and harness reports), `aa/` (A/A probe), `trace/` (logging run), `ew.txt`, `rq.txt`, `aa.txt`, `variant-d.diff`, `option-B-gate-darwin.diff`, `option-C-revert-large-heap.diff`.
