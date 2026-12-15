# V8 hazards in the bundled runtime: raw data (t678)

Research for the board task t678, not for `main`. The report is `results/t678-audit.md` on the board branch `coord/perf-2`.

Measured on native-dom 19d4b60 (`main`), release binding from `pnpm -w build`, 4-core Linux x64 container. Node 22.23.5 (V8 12.4.254.21), 24.22.3 (V8 13.6.233.17), 26.15.0 (V8 14.6.202.34). V8 sources: shallow clones of v8/v8 at those tags.

## Scripts

- `poly2.mjs <K> [ops]`: runtime getters and methods called through captured functions (a monomorphic call site in the benchmark), over elements of K element classes, so only the runtime's own load sites see K maps. `RT=<name>` runs a measurement copy made by `mkvariant.sh`. At K=32 the tag list includes `iframe`, `video` and `audio`, whose insertion steps dominate `appendChild(move)`; ignore that cell.
- `mix.mjs <rt|main> <one:16|many:4|many:16> [rounds]`: a React-commit-like op mix (create, set attributes, text, listeners, append, traversal, remove/insert). `one:16` uses 16 tags that are all `HTMLElement`, `many:16` 16 tags of 16 classes without insertion or attribute steps. The difference is receiver polymorphism alone.
- `icmega.py <log>`: lists runtime IC sites that went megamorphic in a `--log-ic` log (`ic16.log.gz`, `ic16-mega.txt`: `poly2.mjs 16`).
- `maps.mjs`: checks that elements of one class share a hidden class whichever way they are made (createElement, parser, clone, createElementNS, after attributes, listeners, collections).
- `brands.mjs`: `%DebugPrint` of a div: 17 in-object fields, 3 of them private-method brands.
- `switchbench.mjs`, `mapbench.mjs`, `ladder.js`: the bundle's `createBuiltinHTMLElementWrapper` case ladder (extracted, returns a case index) against a `Map` lookup.
- `switchscan.mjs`, `fnscan.mjs`: AST scans of the bundle for long string switches and for `arguments`, rest/spread, `delete`, `try`, closures in loops and the like, joined with the t664 profile weights (`fnscan.txt`).
- `argbench.mjs`, `patch-noargs.py`: `getAttribute`/`setAttribute` with and without `arguments`, per tier (`--max-opt=1|2`, default).
- `patch-listeners.py`: measurement-only prototype: `EventTarget`'s `#listeners` as a symbol-keyed field, so `#listeners in t` plus `t.#listeners` is one load.
- `mkvariant.sh <name> <patch.py>`: copies the built runtime package with a patched bundle and a new build hash (so the code cache can't serve the original).
- `workload.mjs`: a small DOM workload for `--trace-deopt --trace-opt` (`trace22.txt`, `trace-mix16-*.txt`).

## Data

`*.jsonl` are one JSON line per process. `poly2-all.jsonl` (Node 22/24/26, 3 rounds), `mix3.jsonl` (10 interleaved rounds per Node version), `listeners-*.jsonl` (5 rounds), `argbench-node22.jsonl` (3 rounds).
