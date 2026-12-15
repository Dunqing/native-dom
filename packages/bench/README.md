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

`src/native-dom.codspeed.bench.ts` holds native-dom-only Vitest benchmarks of DOM hot paths that are stable in CI, from parsing and selectors to `insertAdjacentHTML` and delegated events. Run it locally with `bench:codspeed`. The `codspeed.yml` workflow, switched off for now, builds the native core and runs this suite through `CodSpeedHQ/action`.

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
