# Scripts

Measurements ran on the lab machine described in `../data/environment.json` (Apple
M4 Max, 12 P + 4 E cores, 64 GiB, macOS 27.0 build 26A428, Node 26.15.0, V8
14.6.202.34-node.58) against monitor-native-dom at `a4e7833` and native-dom at
`54d80d6f3` (release binding with stylo + layout). Suites are monitor-native-dom's
real-world checkouts (Preact, Directus, Element Web, n8n) and browser-mode projects
(Preact, Vuetify).

Tools and wrappers:

- `rwobs.c`: tree sampler. Every 20 ms it records each process in the tree
  (`ms,pid,parent,name,footprint,rss,threads,running,user,sys,P-core user/sys,
  runnable,instructions,cycles,P-core instructions/cycles,max footprint,energy`)
  from macOS `proc_pid_rusage` (`rusage_info_v6`). Compile with
  `clang -O2 -o rwobs rwobs.c`. Usage: `rwobs <out.csv> -- <command...>`.
- `measure.mjs`: preload for monitor-native-dom's harness (`node --import tsx
  --import measure.mjs ...`). Intercepts only `ND_COMPARE_POOL=realm` runs:
  forwards to the suite's own `vitest.mjs`, optionally adds `--maxWorkers`, adds the
  benchmark and `files-reporter.mjs` reporters, and wraps the run in `rwobs` and
  `/usr/bin/time -l`. `RW_OUT` is the output prefix, `RW_MAX` a worker count,
  `RW_MODE` is `time`, `probe` or `prof`, `RW_EXTRA` adds Vitest flags.
- `one.sh`: runs one suite through monitor-native-dom's `src/realworld.ts` or
  `src/browser-mode.ts` with `RW_INSTALL` selecting the installed native-dom root
  (`NATIVE_DOM_REALWORLD_INSTALL`). `case.sh` adds the AC-power check, records
  foreign load (`foreign.sh`), the competing-load window and `idle.sh`, and skips
  finished cases. `drive.py` runs a list of `suite:label:workers:mode:install` cases
  in order.
- `probe.cjs`: `NODE_OPTIONS=--require` preload for workers. Writes one JSONL per
  PID under `$RW_OUT.probe/` with `worker-start`, `file-start`, `file-end` and `exit`
  records: `process.cpuUsage()`, `process.memoryUsage()`, `v8.getHeapStatistics()`,
  `v8.getHeapSpaceStatistics()`, `v8.getHeapCodeStatistics()` and a GC
  `PerformanceObserver` (count and total pause per GC kind). `RW_SNAPSHOT_AT=N`
  writes a heap snapshot and `vmmap` summary at the first fork's Nth file end;
  `RW_SNAPSHOT_START=1` writes them when the first fork starts its first file.
- `files-reporter.mjs`: Vitest reporter that appends one JSONL row per finished file
  to `$RW_OUT.files.jsonl` (wall phases: environment, prepare, setup, collect,
  transform).
- `samples.py <prefix>`: summarizes `rwobs` samples (per-process CPU, P-core share,
  instructions, cycles, runnable time, energy, peaks of tree footprint/RSS/threads).
  `table.py <dir>` joins `.time`, `.json`, `.samples`, `.foreign`, `.waited` and
  `.rc` into one CSV. `probe-summary.py <prefix.probe> [--per-fork]` aggregates the
  probe records.
- `prof.py <prefix>` and `prof3.py <prefix>`: aggregate V8 `--cpu-prof` profiles.
  Profiles come from `RW_MODE=prof`, which adds `--cpu-prof --cpu-prof-interval=500`
  and monitor-native-dom's `realworld-cpu-prof-exit.cjs` (turns Vitest's SIGTERM into
  `process.exit(0)` so workers flush profiles). `prof.py` attributes self time by
  function and caller chain; `prof3.py` classifies samples into phases by stack
  anchors (GC, idle, program, native load, realm setup, module compile, evaluate,
  test run, module resolve/fetch, VM executor, other).
- `snapcat.py <snapshot>` and `dom.mjs <snapshot>`: heap snapshot self-size
  categories and Lengauer-Tarjan dominators (retained sizes).

The lab ran with `NODE_OPTIONS` unset except in probe and prof modes. Element Web
runs at 15 workers hung at exit in prof mode; worker profiles were complete and the
main process was not profiled. Competing load from another session's benchmarks was
present during many runs; `foreign.sh` and the `*.foreign` files record it, and
rounds were interleaved so arms saw similar load. Instruction counts and footprint
are load-independent; wall time and CPU seconds are not.

Section 5 (module text shared across realms):

- `readprobe.cjs`: preload for forks, selected with mode `reads`. Counts the
  text read with `fs.readFileSync` per test file, split into Vitest's fs module
  cache and other files, and how much the fork had read before.
  `reads-summary.py <prefix>.reads` prints the totals.
- `strdup.mjs <snapshot>` and `fetchres.mjs <snapshot>`: string copies, holders
  of the large strings and module text held by fetch results in a heap snapshot.
- `patch-vitest.py <suite>...`: applies the lab prototype to the suite's
  installed Vitest 5.1.2 (`prototypes/vitest-shared-module-text.patch` is the
  same change as a diff without context lines). It only
  takes effect with `RW_TEXT_CACHE=1`, which `drive.py` sets from a seventh
  `KEY=VALUE` field of a case.
- `RW_DOM=happy-dom` (or `jsdom`) in that field runs the suite in that
  environment without `realmPool()`, and `RW_EXTRA=--pool=vmForks` picks the
  pool, for example
  `element-web:label:default:time:control-main::RW_DOM=happy-dom,RW_EXTRA=--pool=vmForks,RW_TEXT_CACHE=1`.
- `watch-check.py <label> [--config=...] [--env=K=V]`: starts `vitest watch` in
  `watch/fixture` (configs copied in `scripts/watch-fixture/`; its `node_modules`
  links the Element Web install), edits `src/dep.ts` from 1 to 2 to 3 and
  records the value and worker pid/threadId each rerun saw.
