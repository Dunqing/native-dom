# t855: Directus realmPool/forks ratio 0.38 -> 0.60

Cause: Node 26.14.0, not a native-dom commit. The default (forks) pool got faster; realmPool did not get slower.

- Monitor CI job logs (`ci-shards.txt`, from `ci-shards.py` over the Directus "Measure part" jobs of runs #27 #30 #31 #32): in one run, the shard on Node 26.13.1 has realm/main 0.34-0.42 and the shard on 26.15.0 0.61-0.65. #27 both shards on 26.13.1 (0.38), #30/#31 one each (0.46), #32 on both on 26.15.0 (0.60). Part 2 realm 35.9 s (#27, 26.13.1) vs 35.4 s (#30, 26.15.0); part 2 forks 98.6 s vs 58.3 s.
- Local, 4 CPU / 16 GiB container, release bindings (be9a13d md5 0fe7f0f8..., 04343e1 md5 82f51c56...), `run.sh` (warmup + 2 interleaved rounds, rotating order), 118,865/118,901 passed in every run (`summary.txt`, `runs/`):
  - 26.13.1 forks 232, 233 (04343e1), 284, 196 (be9a13d) s; realm 89, 85, 89, 67 s.
  - 26.15.0 forks 148, 148, 152, 170 s; realm 91, 82, 80, 89 s.
  - Vitest summed import phase, forks: 524-646 s (26.13.1, be9a13d r2 441 s) vs 274-318 s (26.15.0); realm 92-135 s on both.
  - be9a13d's 26.13.1 round 2 ran on a faster machine phase (tests phase 52 s against 61-75 s elsewhere).
- `t855-import.mjs` (fresh process, native import() of 20 Directus dependencies), 3 runs: 26.13.1 2651/1262/1160 ms, 26.14.0 656/495/486 ms, 26.15.0 707/539/509 ms. Candidate Node changes in 26.14.0 (not bisected): "Reapply module: synchronously load most ES modules" (nodejs/node#66786), "module: avoid reparsing package.json in esm format detection" (#66982).
- Nothing for native-dom to change: realm mode evaluates dependencies per realm through Vitest's vm executor; sharing them across realms breaks tests (t829).
