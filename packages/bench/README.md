# @native-dom/bench

Microbenchmarks, compatibility checks and measurement tools for `native-dom`, private to the workspace. It compares `native-dom` with `happy-dom` and `jsdom` in microbenchmarks, runs the WPT selection and selected happy-dom compatibility checks, and holds the measurement screen, the setup budget and the consumer smoke test. Its Vitest suite covers happy-dom compatibility checks split by area, React Testing Library and Testing Library DOM smoke tests, and compatibility manifest checks.

Published results are in [`docs/benchmarks.md`](../../docs/benchmarks.md), and how to find what moved a suite's time or memory is in [`docs/diagnostics.md`](../../docs/diagnostics.md).

## Commands

```sh
pnpm --filter @native-dom/bench test
pnpm --filter @native-dom/bench typecheck
pnpm --filter @native-dom/bench bench
pnpm --filter @native-dom/bench bench:json
pnpm --filter @native-dom/bench bench:history
pnpm --filter @native-dom/bench bench:codspeed
pnpm --filter @native-dom/bench bench:codspeed:release
```

`bench`, `bench:json`, `bench:history` and `bench:codspeed:release` rebuild the native core in release mode first.

## Web Platform Tests

`pnpm --filter @native-dom/bench wpt` runs the WPT selection in `tests/compat/wpt/manifest.json` (see [its README](../../tests/compat/wpt/README.md)). Run `pnpm -w build` and rebuild the release binding first. The manifest classifies failures, and each file's subtests are checked by name against `tests/compat/wpt/pass-counts.json`. A recorded passing subtest that fails, a recorded subtest that no longer runs, and a file with no record are unexpected even when the failure is classified, and any unexpected failure makes the run exit non-zero. Add `--update-pass-counts` to a run, or to `--reclassify=<raw report>`, to record more passing subtests. A record that loses a subtest also needs `--allow-pass-drops`. A file gets at most `--timeout` (10 s by default), or `--long-timeout` (60 s, testharness.js's own long timeout) with a long `timeout` meta.

## Microbenchmarks

`src/microbench.ts` measures parse, serialize, selector, append, `innerHTML`, `textContent`, delegated events and React table render scenarios against `happy-dom` and `jsdom` where applicable. `bench:json` prints JSON for automation, and `bench:history` appends a record under `benchmarks/history`.

## CodSpeed

`src/native-dom.codspeed.bench.ts` is the CodSpeed suite: native-dom-only benchmarks of the runtime's hot paths, grouped by area in `src/codspeed/`. They cover window creation, HTML and XML parsing, serialization and tree building, selectors, attributes, inline and computed style (including first styles under CSS-in-JS rules with custom properties), layout geometry, the CSSOM, event dispatch, listeners, typing into an input, custom elements, a form flow with validation and `FormData`, a React mount and update, and a Testing Library role query. Run the suite locally with `bench:codspeed`. The `codspeed.yml` workflow builds the native core and runs it through `CodSpeedHQ/action` in simulation mode, which counts instructions under valgrind.

In simulation, `@codspeed/vitest-plugin` calls a benchmark's function 7 times to warm it up, then counts the instructions of one more call. The `beforeEach`, `afterEach`, `beforeAll` and `afterAll` options of `bench()` run outside the count. So a benchmark builds its window and fixture there and measures only the path it names. `benchEach` rebuilds the state before every call, for benchmarks that change the document. `benchShared` builds it once, for benchmarks that leave the document as they found it. The runtime caches some results until the document changes: a live collection's elements, the results of `querySelector()`, `matches()`, `closest()` and `contains()`, and event paths. A shared benchmark of that work changes the document between reads, or every call after the first warm-up reads the cache. A window's `DOMParser` also keeps a copy of XML markup it parsed more than once, so the one-off XML benchmark parses each string once in a fresh window per call. When the suite counted its setup, a Window took 60-67% of the instructions of the selector benchmarks, and a slowdown in `querySelectorAll` showed as +2.3% instead of +9.4% (t864).

The suite is one file. Vitest runs bench files one at a time, and each file is a worker that imports the runtime again, about 30 s under valgrind. A new benchmark starts a new CodSpeed baseline, and so does a renamed one, whether the file, a `describe` or the name changed. A benchmark's count also depends on what ran before it in the worker (the JIT's state and the heap), so add new benchmarks after the existing ones: four new areas added in the middle of the file moved the counts of benchmarks after them by up to 18%.

To count instructions locally, run the suite under callgrind with the CodSpeed environment set:

```sh
cd packages/bench
CODSPEED_ENV=1 CODSPEED_RUNNER_MODE=simulation valgrind --tool=callgrind --trace-children=yes \
  --dump-before=instrument_hooks_start_benchmark --dump-before=instrument_hooks_stop_benchmark \
  node node_modules/vitest/vitest.mjs bench --run --config vitest.codspeed.config.ts
```

Each dump taken before `instrument_hooks_stop_benchmark` holds one benchmark's count, and the next dump names it. Give valgrind the `node` binary itself: it doesn't follow a shell shim.

## Real-world suites and browser-mode projects

The real-world suites, the browser-mode projects and their harness live in [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom), which runs them in GitHub Actions against a native-dom ref and compares native-dom with happy-dom, jsdom and Chromium. Its [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) covers setting the suites up, installing a native-dom checkout, known failures, own cost, paired timing, peak memory and the regression guard, and the harness's pitfalls.

## Pitfalls

WPT and happy-dom upstream:

- The WPT runner needs `pnpm -w build` first. Without `dist`, every worker crashes, yet the run exits 0 and reports "0/N pass, 0 unexpected".
- Rebuild the release binding before WPT: the debug binding `pnpm -w test` leaves behind aborts on duplicate adopted sheets.
- The WPT runner takes options only as `--opt=value`; pass folders as `--folders=a,b`, using the manifest's folder names. Its `--report` is joined to `packages/bench`, even when absolute.
- Shards must run the same `--folders` and `--timings` as each other, or `--merge` finds files missing or run twice. `--merge` refuses a set of shards that doesn't cover the selection exactly.
- Edit `tests/compat/wpt/pass-counts.json` with Node, not Python: it holds lone surrogates, which Python's `json` breaks.
- A killed or traced WPT run can leave a stopped `git sparse-checkout` holding `.cache/wpt/.git/index.lock`: kill the orphaned git process before removing the lock.
- The happy-dom upstream comparison needs a real copy of its `.cache` in each worktree; a symlinked `.cache` breaks it.

CodSpeed:

- Outside CodSpeed, `bench:codspeed` runs the suite through Vitest's own benchmark provider, which keeps every sample for at least `time` (100 ms). A function that takes nanoseconds keeps millions of samples and runs out of memory.
- Under a plain valgrind, the CodSpeed hooks don't switch counting on: with `--instr-atstart=no` or `--collect-atstart=no`, the dumps they write read 0. Use the `--dump-before` options above.
