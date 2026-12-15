# t684: wrapper class lookup, string switch vs Map

- `gen.mjs` + `driver.mjs` + `cases.json`: generates `bench.mjs` (the runtime's 81 cases, both sides construct the wrapper). `node gen.mjs && node bench.mjs <switch|map> <TAG|mix> 1.4e7`. Results in `micro.jsonl` (Node 22.23.5, 24.22.3, 26.15.0; 4-core container; 2 processes per cell, best median taken).
- `screen.txt`: `pnpm --filter @native-dom/bench screen`, base cde837f against head 38d3d32 (alloc-counter bindings), 3 runs. No CHANGED row.
- `mantine-ab/`: 6 interleaved rounds (order alternating), `bench:real:raw --suite=mantine --own-cost`, base cde837f vs head 38d3d32 runtime JS, same release binding (md5 12f3b92d, built from 38d3d32; native-core unchanged), Node 22.23.5, monitor-native-dom e3303a4. Medians: wall 96.34 vs 96.13 s, domSelfCpu 28.59 vs 28.43 s (ratio 0.994), head lower in 3/6 rounds: no difference within noise.
