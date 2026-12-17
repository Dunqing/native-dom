# t847: the two changes, measured

Base: main b9b0ec6, release binding md5 908bf851 (1024-node link chunks). New: the same plus (1) 256-node link chunks (`LINK_CHUNK_NODES`, `CHUNK_SHIFT`), release binding md5 c540cd08, and (2) DOMParser copying a repeated XML parse (`document-io.ts`). Node 22.23.5, 4 vCPU. Each side has its own binding (`/home/user/nc-base` linked into the base workspace) and its own runtime tarball.

## Microbenchmarks (`scripts/native.mjs`, `scripts/doc.mjs`)

- New store + held chunk + first link chunk: base 22.5 µs, new 14.5 µs (link chunk +9.1 → +3.0 µs).
- A 21-element SVG parsed again: base 234-287 µs, new 90-129 µs (copy of the parsed tree). Noisy (GC); ranges over two runs each.

## ckeditor's 8 files, CPU profile (one run each)

| | base (b9b0ec6) | XML copy only | both |
| --- | ---: | ---: | ---: |
| `parseFromString` inclusive | 610 / 608 ms | 458 ms | 411 ms |
| `#load` (link chunk on first read) | 70 / 71 ms | - | 37 ms |
| `createHTMLDocument` inclusive | 212 ms | 254 ms | 216 ms |

Worker CPU varies about ±1.5 s between runs of the same build (test and library code 12.7-14.1 s), so the whole-run totals don't resolve the ~0.25 s change.

## ckeditor's 8 files, timed (`scripts/rounds.sh`, 6 rotating rounds, one worker)

441 passing on every run. Summed passing-test time medians: base 23.39 s, new 24.20 s, A/A (new again) 23.41 s. new/base per round 1.021, 1.023, 1.022, 1.072, 0.979, 1.026; A/A/base 0.975, 1.034, 1.000, 1.026, 0.974, 0.939; A/A/new 0.955-1.011. The two runs of the same build differ by up to 8% in a round, so this can't resolve a 1% change either way (`rounds-A.txt`).

## Screen

`pnpm --filter @native-dom/bench screen -- --sides=base=<b9b0ec6 worktree>,head=<change> --runs=3` (`screen.txt`): one counter CHANGED, `parse/jsBytesPerOp` +5.0% (7,640 → 8,020 B per 100-row `innerHTML`): the store grows in that probe, and it now hands out a link and held typed array per 256 nodes instead of per 1024 (about 1.5 B of JS heap per node). `import-runtime/retainedBytes` +1.5% (under the 2% line). Times within spread. The first screen run was invalid: the base worktree's `packages/runtime/node_modules` was a symlink to the head checkout's, so base's runtime loaded the head binding (the AGENTS.md stale-binding gotcha).

## bits-ui (monitor-native-dom harness, `bench:browser --project=bits-ui --mode=native-dom`)

base 1,609/1,620 passed, 0 failed, 32.5 s wall; new 1,609/1,620, 0 failed, 32.6 s. One run each.
