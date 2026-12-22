# t860: mimalloc transparent huge pages

Release bindings: base `b90a068` (md5 26fed8e7), head `6e2fc03` (md5 0606a7b8, `allow_thp` off at `.init_array` priority 101). Node 22.24.0, 4 vCPU / 15 GiB container, THP `madvise`, monitor-native-dom 4544c97.

- `scripts/thp-probe.mjs`: RSS, PSS, AnonHugePages and RSS in `MADV_HUGEPAGE` mappings of one process with a window (`node --expose-gc thp-probe.mjs <runtime dist/index.js> <repeats>`). `hg-maps.mjs` lists those mappings.
- `data/paired-*.json`: `bench:real:paired --rounds=10` (base, head, head A/A), summarised by `scripts/paired-stats.py` in `data/summary.txt`.
- `data/attr/`: tanstack-react-query on head with and without `MIMALLOC_ALLOW_THP=0` (3 rounds; round 1 is a cold first run), and `huge-samples.txt`, AnonHugePages per process during one head run (`scripts/huge-by-proc.sh`).
- `data/screen.json`: the measurement screen, no counter changed.

Results are in `docs/design/memory.md`, "Transparent huge pages".
