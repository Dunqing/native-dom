# Benchmark History

`packages/bench/src/microbench.ts` can append machine-local benchmark runs to
`benchmarks/history/microbench.jsonl`.

Run:

```sh
pnpm --filter @native-dom/bench bench:history
```

Each JSONL row records the git commit, Node/runtime metadata, benchmark config,
and per-case timings. This file is intentionally append-only so regressions can
be compared across commits on the same machine.
