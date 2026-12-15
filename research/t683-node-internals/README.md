# t683: monomorphic access to node internals (raw data)

Research for the board task t683 (`coord/perf-2`), not for `main`. 4-core Linux container,
Node 22.23.5, 24.22.3 and 26.15.0. Variants: `main` = cde837f, `a` = d277b0e (step a, symbol-keyed
listener table), `b` = 0fd6da7 (step b on a, dropped; branch `wip/perf-2-t683-b-negative`),
`c` = 1046541 (step c on a). Release binding built from cde837f for all (native code unchanged).

- `poly2.mjs`, `mix.mjs`, `mkvariant.sh`: t678's scripts (wip/perf-2-t678 b6251d4) with local paths.
- `runpoly.sh` + `agg.py`: poly2 at K=1 and 16, variants interleaved, 5 rounds. `poly-a.jsonl`
  (main/sym/a; `sym` is t678's patch-listeners.py prototype), `poly-b.jsonl`, `poly-c.jsonl`.
- `mix-*.jsonl` + `aggmix.py`: mix.mjs many:16. `mix-c.jsonl` is 10 rotated rounds of main/a/c.
- `paired-a.*`: monitor-native-dom bench:real:paired, mantine and mui-material, base cde837f vs head d277b0e.
- `screen-a.log` (base vs a), `screen-c2.log` (a vs c): measurement screen, sides from screen:side.
- `owncost/` + `owncost.sh` + `aggoc.py`: own-cost runs (`--runs=0 --own-cost`), base/a/c rotated per round.
