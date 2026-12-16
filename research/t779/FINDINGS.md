# t779: Vitest's per-file environment resolve under realmPool()

Measured against native-dom `ac583a7` (release binding, packed installs), Node 22.23.5, Linux x64, 4 CPUs, 3 workers.

## Where the wait is

In Vitest 5.1.0 to 5.1.2, `loadEnvironment` (`init.*.js`) runs in the child for every file in a VM pool:

1. For a name that doesn't start with `.` or `/` (such as `native-dom`), it calls `rpc.resolve("vitest-environment-<name>")`. The main process runs `__vitest__`'s `pluginContainer.resolveId` with no cache.
2. It then calls `loader.import(id)`. Vite's module runner calls `fetchModule` on every import, even for an evaluated module (`{cached: true}`), so this is a second round trip per file.

monitor-native-dom's harness passes the environment as an absolute path (`--environment <install>/@native-dom/vitest/dist/index.js`), so its runs skip step 1. t730's F4 gap (environmentLoad 19.2 ms against setupVM 14.9 ms on Element Plus) came from harness runs, so it isn't the resolve. The `fetchModule` trip (0.3-0.4 ms median) and the time before `setupVM` remain.

## Measurements

Instrumentation: `scripts/vitest-instrumentation.diff` (and `scripts/instr.py` for the suites' copies) times the resolve and the import, plus Vitest's `durations.environment`, per file. Warm files only: each worker's first file is dropped.

| Run | Side | Resolve median / mean | environmentLoad median | Wall |
| --- | --- | --- | --- | --- |
| Fixture, 120 one-test files, 8 rounds, change simulated by passing a path | name / A/A / path | 0.96 / 1.50-1.78 ms; path 0.02 | 16.50, 16.99 / 14.97 ms | 2914, 2972 / 2935 ms median |
| Fixture, real change (`ab.sh`, base/head/base) | base / A/A / head | 0.95 / 1.68-1.71 ms; head 0.02 | 15.72, 16.29 / 14.10 ms | B/A 0.956, A/A 1.006 (paired medians); envSum B/A 0.873, A/A 0.999 |
| Element Plus, `bench:real:paired --pools=realm`, 5 rounds, name form | base / head+A/A | 0.97 / 2.37 ms (p90 5.46); head 0.02 | 17.55 / 15.62 ms | head/base -2.4% [-6.5, +3.7], A/A -0.1% [-4.2, +4.3] |
| Reka UI core, same | base / head+A/A | 1.10 / 2.27 ms (p90 5.65); head 0.02 | 15.76 / 13.36 ms | head/base -0.9% [-2.7, -0.4], A/A +0.6% [-0.5, +2.2] |

The suites ran in the name form through a local harness change, not landed: `vitestCommands` passed `--environment native-dom`, and a shim `node_modules/vitest-environment-native-dom` in each suite re-exported `NATIVE_DOM_REALWORLD_ENVIRONMENT`. Element Plus's paired verdict reads "failed" on every side, base included, because the runner rejects runs with an accepted known failure (the notify offsets test, run in place). Test counts matched on every side: Element Plus 2444 passed, 1 accepted, 166 skipped of 2611; Reka UI 7074 passed, 95 skipped of 7169.

## Result

`environmentLoad` falls by about 1.6-2.4 ms per file (median), and the summed environment time per run by about 13% on the fixture. Wall time stays within run-to-run noise on the fixture and both suites. The change landed (`perf(vitest)`): `realmPool()` resolves the name once per project through the same plugin container and sends the child the absolute id.
