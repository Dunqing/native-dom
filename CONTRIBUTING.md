# Contributing

How to build, test, benchmark and release native-dom. Coding agents also read [`AGENTS.md`](AGENTS.md), which adds the gate to run before pushing and the pitfalls of builds and bindings. Report security issues privately as [`SECURITY.md`](SECURITY.md) describes, not in a public issue.

## Layout of the repository

| Path                          | What it is                                                                                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/native-core`        | Rust crate and N-API binding: node store, parser, serializer, selectors, Stylo, Taffy layout. Published with 8 platform packages.                                                                                    |
| `packages/runtime`            | The DOM in TypeScript: `Window`, the DOM classes, events, forms, editing, `./register`.                                                                                                                              |
| `packages/vitest`             | Vitest environment, `nativeDom()` plugin, reset setup file, browser mode.                                                                                                                                            |
| `packages/vitest-environment` | `vitest-environment-native-dom`, the alias Vitest loads for `environment: "native-dom"`.                                                                                                                             |
| `packages/jest-environment`   | Jest environment.                                                                                                                                                                                                    |
| `packages/bench`              | Private: microbenchmarks, the WPT and happy-dom compatibility runners, the measurement screen, the consumer smoke test. The real-world harness is in monitor-native-dom. See [its README](packages/bench/README.md). |
| `packages/oxlint-plugin`      | Private, unpublished: Oxlint rules for test suites. See [its README](packages/oxlint-plugin/README.md).                                                                                                              |
| `tests/compat`                | happy-dom upstream and WPT classifications and reports.                                                                                                                                                              |
| `benchmarks`                  | The setup-budget baseline and microbenchmark history.                                                                                                                                                                |
| `docs`                        | User docs and the [design docs](docs/design/README.md).                                                                                                                                                              |

## Setup

The workspace uses pnpm and [Vite+](https://github.com/voidzero-dev/vite-plus) (`vp`), with Rust stable for the binding. A fresh checkout needs a build before the tests:

```sh
vp install
pnpm -w build
```

External dependency versions are pnpm catalog entries in `pnpm-workspace.yaml`, and manifests reference them with `catalog:`.

Only the latest Vitest major is supported, currently Vitest 5. Don't add compatibility code for older majors: the code for Vitest 3 and 4 is gone and the peer range is `>=5.0.0 <6` (e0344a6). Node 22, 24 and 26 are supported, and the published packages declare `^22.12.0 || ^24.0.0 || >=26.0.0`. Where browsers, happy-dom and jsdom disagree, follow Chromium, and keep Chromium-specific behavior labeled ([browser profiles](docs/design/browser-profiles.md)).

## The gate

The full gate, which [`AGENTS.md`](AGENTS.md#gate) matches to the change before a push:

```sh
cargo fmt --all -- --check   # pnpm -w check doesn't cover Rust formatting
pnpm -w check                # Oxfmt, Oxlint and type checks (rebuilds the debug binding)
pnpm -w docs:links
pnpm -w typecheck
pnpm -w test                 # rebuilds the debug binding, then every package's tests
pnpm -w build
pnpm -w pack:js:check
pnpm -w test:consumer
```

The `workspace` job in `.github/workflows/ci.yml` runs the same commands. For a docs-only change, `pnpm -w fmt` and `pnpm -w docs:links` are the gate. They check Markdown formatting and the docs' relative links and heading anchors without rebuilding the native binding.

When a change touches `packages/native-core/**`, `Cargo.toml`, `Cargo.lock` or the workspace configuration (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `vite.config.ts`), also run what the `native-core-release` and `native-core-package` jobs run:

```sh
cargo clippy -p native_dom_native_core -- -D warnings
(cd packages/native-core && pnpm exec napi build --platform --release)
pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test
pnpm --filter @native-dom/native-core test    # cargo test
pnpm --filter @native-dom/native-core build   # the default build
pnpm --filter @native-dom/native-core typecheck:dts
pnpm --filter @native-dom/native-core pack --dry-run
```

When a change touches a published package (`packages/runtime`, `vitest`, `vitest-environment` or `jest-environment`), `packages/native-core` or the workspace configuration, also run `pnpm -w release:packages:pack`.

Other workspace scripts:

- `pnpm -w fmt` checks formatting only, Markdown included. `pnpm -w fmt:fix` fixes it.
- `pnpm -w docs:links` checks the links between the docs (`scripts/check-docs-links.mjs`): relative links, links to `main` on GitHub, and their heading anchors.
- `pnpm -w staged` runs the Vite+ staged fixer on files already staged in git.
- `pnpm -w pack:js:check` and `pnpm -w release:packages:pack` check what the JS packages would publish.
- `pnpm -w test:consumer` packs the packages, installs them into a temporary project and runs a Vitest, a browser-mode and a Jest test there.
- `pnpm -w test:published -- --version <version> --native-core-version <version>` installs the packages published on npm into a temporary project and runs Vitest and Jest tests there. It only imports `@native-dom/vitest/browser` and runs no browser-mode test.

## The native binding

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native     # release
cargo test -p native_dom_native_core
pnpm --filter @native-dom/native-core test:binding
pnpm --filter @native-dom/native-core test:zero-alloc  # allocation check on an alloc-counter build
```

Every build includes Stylo and the Taffy layout engine, and no feature leaves either out. Layout is off at runtime by default, and the `layout` option or `NATIVE_DOM_LAYOUT=1` turns it on ([options](docs/options.md)). The crate has two Cargo features, both for measurement and never part of a published binding:

- `alloc-counter` counts Rust allocator calls, for `test:zero-alloc` and the measurement screen.
- `native-profiler` adds an in-process sampling profiler ([native profiling](docs/diagnostics.md#native-profiling)).

napi-rs is pinned at 3.10.5: versions 3.11 and 3.12.1 made native calls about 4x slower (4428a77; [the napi version](docs/design/memory.md#the-napi-version)). Unsafe Rust is acceptable in native-core where it makes a measured hot path faster.

`pnpm -w check` and `pnpm -w test` leave a debug binding in `packages/native-core`, and `pnpm -w build` a release one. WPT and every timing need the release binding, so rebuild it with `build:native` first.

## Compatibility suites

These are not part of the gate. Run one when a change can affect it, before the change lands. WPT and the real-world suites run in GitHub Actions by default: the work is spread over parallel jobs and the run's link is a result others can open. Push your branch first.

- Web platform tests, for changes meant to change spec-defined DOM or CSS behavior. The WPT workflow builds the branch once and runs the selection as parallel shards, then merges them and checks the whole run. Every push to `main` runs every folder; before landing, dispatch it on your branch:

  ```sh
  gh workflow run wpt.yml -R Dunqing/native-dom --ref <branch>                                 # every folder
  gh workflow run wpt.yml -R Dunqing/native-dom --ref <branch> -f folders=dom/nodes,dom/events # some folders
  ```

  To iterate on a folder, or to update the recorded subtests, run it locally. Build first (`pnpm -w build`), rebuild the release binding, then:

  ```sh
  pnpm --filter @native-dom/bench wpt                                     # every folder
  pnpm --filter @native-dom/bench wpt -- --folders=dom/nodes,dom/events   # some folders
  ```

  A run exits non-zero on any unexpected failure. WPT keeps a per-file record of subtests. A recorded passing subtest that fails or stops running counts as unexpected, so a whole-file classification can't hide a regression. See [`tests/compat/wpt/README.md`](tests/compat/wpt/README.md) for the classification and the recorded subtests.

- happy-dom's own test suite, for changes to runtime DOM APIs. It must report 0 unexpected failures:

  ```sh
  pnpm -w compat:happy-dom:upstream
  pnpm -w compat:happy-dom:upstream -- --areas=nodes,event
  ```

  See [`tests/compat/happy-dom/README.md`](tests/compat/happy-dom/README.md).

- Real-world suites and browser-mode projects, for behavior that real test suites can observe: check them locally with monitor-native-dom's [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md). Sessions don't dispatch monitor-native-dom workflows; monitor runs Compatibility on `main` every 6 hours and on every pull request.

## Benchmarks

The bench package's [README](packages/bench/README.md) documents every command and option. The ones used most:

```sh
pnpm --filter @native-dom/bench bench                     # microbenchmarks vs happy-dom and jsdom
pnpm --filter @native-dom/bench bench:history             # append a run to benchmarks/history/microbench.jsonl
pnpm --filter @native-dom/bench bench:codspeed:release    # the CodSpeed suite
```

Microbenchmarks are directional, and the real-world suites decide. They live in [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom), whose Benchmark workflow builds a native-dom ref and compares it with happy-dom, jsdom and Chromium, with an A/A control. Sessions don't dispatch its workflows; to check whether a branch is faster or slower, time it locally. Its [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) covers running the suites locally against a checkout, for profiling or iterating on one suite.

Report pass counts and timings with the commit they were measured on. Runtime hot-path code follows [`docs/design/performance.md`](docs/design/performance.md), and the published numbers are in [`docs/benchmarks.md`](docs/benchmarks.md). How to find what moved a suite's time or memory is in [`docs/diagnostics.md`](docs/diagnostics.md).

## Regression checks

Regressions are caught in three tiers, split by what each signal needs: exact counters on every push, pass counts and memory every night, and timing only where a paired measurement can resolve it.

No change lands with a performance regression. A slowdown or memory increase outside the A/A spread on the suites a change reaches blocks it until it is fixed. New features put memory first. They create their state lazily, only when a test uses it, and peak memory on the suites they reach stays within the A/A spread.

Tier 1 runs in the CI workflows (`ci.yml` and `codspeed.yml`). When `ci.yml` is switched off (as before a release), the setup budget's scheduled runs skip themselves, but a manual run still runs. The real-world suites and browser-mode projects run in the public monitor-native-dom repository, which checks out this repository and keeps the packed build in its cache, so no build of native-dom is published. Its daily runs are tier 2. This repository keeps the gate, WPT, the happy-dom comparison, the screen and the microbenchmarks. `wpt.yml` runs every folder on each push to `main`, and by hand (`workflow_dispatch`) on any branch.

| Tier | When                       | Where                                   | Blocks                               |
| ---- | -------------------------- | --------------------------------------- | ------------------------------------ |
| 1    | every push to `main`       | `ci.yml` (`screen` job), `codspeed.yml` | a counter CHANGED past the threshold |
| 2    | nightly                    | `setup-budget.yml`, in this repository  | nothing; alerts                      |
| 2    | daily, 20:00 UTC           | monitor-native-dom                      | nothing; alerts                      |
| 2    | every pull request         | monitor-native-dom (Compatibility)      | nothing; alerts                      |
| 3    | weekly or before a release | a quiet machine, by hand                | nothing; recalibrates the budgets    |

### Tier 1: the measurement screen

The `screen` job compares the push's base commit with its head. `screen:side` (`packages/bench/src/screen/side.ts`) builds each side the same way: a detached worktree, a release binding with `alloc-counter`, and the runtime, Vitest and Jest packages, cached by commit. The screen then runs its probes on both sides ([measurement screen](docs/diagnostics.md#the-measurement-screen)):

```sh
pnpm --filter @native-dom/bench screen -- --sides=base=/path/to/base,head=$PWD --runs=3 --json=/tmp/screen.json
```

A row is CHANGED when the sides' ranges don't overlap and the change exceeds twice the larger side's spread and 1%. With `--fail-on-changed`, the run fails on a counter row CHANGED by more than `--threshold` percent, 2 by default, at `--runs=3`. Time rows are printed and never block, because they vary 15-130% between processes. A counter that flakes on the runners goes in `--ignore`, rather than a higher threshold for every counter. A change that moves a counter on purpose says so in its commit message.

CodSpeed (`codspeed.yml`) runs the CodSpeed suite under simulation and compares instruction counts with the base itself. What the suite covers and what it measures are in the bench package's [README](packages/bench/README.md#codspeed).

### Tier 2: the setup budget

Tier 1 compares each push with its parent, so it can't see creep spread over many commits. The setup budget (`.github/workflows/setup-budget.yml`) compares `main` every night with one baseline commit, named with its date, reason and thresholds in [`benchmarks/setup-budget.json`](benchmarks/setup-budget.json):

```sh
pnpm --filter @native-dom/bench screen:budget
pnpm --filter @native-dom/bench bench:load   # per-file environment load alone
```

`screen:budget` runs the screen's `import-runtime` and `env-setup` probes at `--runs=3`, and the load bench: a fresh worker thread per sample with Vitest's worker `execArgv`, timing the import of `@native-dom/vitest` plus `environment.setup()` in browser mode and in Node mode after loading `vitest/worker`, and interleaving the baseline, the head and the baseline again as an A/A control. It fails when:

- per-file load, in either mode, is more than **5%** over the baseline's and further over it than the A/A control is, or
- a bytes counter of those probes is more than **10%** over the baseline's.

The worker loads `vitest/worker` first because a Vitest worker has it loaded, and the heap it adds decides when the worker's first major GC runs. Without it, that GC moved into `setup()` once the runtime grew, and the budget failed with no new setup work (see the comment in `packages/bench/src/screen/load.ts`).

To move the baseline, change `benchmarks/setup-budget.json` in a commit of its own whose message gives the reason and the load bench numbers of the old and new baselines.

### Tier 2: daily real-world runs

The Benchmark workflow in monitor-native-dom runs every day at 20:00 UTC on native-dom's `main`, and by hand on any ref. It builds and packs native-dom, then runs each real-world suite and browser-mode project in a job of its own, with every DOM it supports and a second install of the same build as the A/A control. With `baseline` set, it times two native-dom refs against each other instead. A failing test, a crashed job, or a comparison outside the A/A spread shows in the run's summary and the monitor's dashboard. See its [README](https://github.com/Dunqing/monitor-native-dom#readme).

### Compatibility on pull requests

Each pull request runs `monitor-compatibility.yml`, which sends a `native-dom-push` repository dispatch with the PR head commit to monitor-native-dom. Pushes to `main` don't. There the Compatibility workflow builds that commit and runs every real-world suite and browser-mode project once on native-dom, and its run summary lists pass counts. Nothing is timed or published. Dispatched runs share one concurrency group: while one runs, only the newest waits, so a burst runs the first and the last. Monitor resolves the commit through the commits API of this repository, so the head must be fetchable from it. Pull requests from forks skip the dispatch with a notice, because they can't read the secret. For a change that doesn't go through a pull request, dispatch the workflow yourself on the suites the change can reach (see [`AGENTS.md`](AGENTS.md#expensive-suites)).

The dispatch needs the `MONITOR_DISPATCH_TOKEN` secret: a fine-grained token with Dunqing/monitor-native-dom as its only repository and Contents: Read and write. Without it the workflow warns and skips the dispatch.

### Tier 3: by hand

Weekly or before a release, on a quiet machine:

1. Run monitor-native-dom's Benchmark workflow on the release candidate, with every suite.
2. Recalibrate monitor-native-dom's `benchmarks/realworld-baselines.json` from the medians, in its own commit there.
3. Compare browser mode with Chromium in the same run's summary.
4. Run a screen A/A (both sides built from one commit, 5 runs), and revisit the thresholds above if their noise moved.

## Vitest and Jest pitfalls

- jest-environment-node's global is a Proxy: define non-configurable members on its target, not on the Proxy.
- When running Vitest or Jest package tests directly, run `pnpm --filter @native-dom/runtime build` after runtime changes. Both use its `dist`.
- Vitest 5's default `fsModuleCache` is `<workspace root>/node_modules/.vitest-cache`, shared by every package of a monorepo, and it mixes install copies across variants. Give each timed variant its own install and `--fsModuleCachePath`. `experimental.*` and `fsModuleCache` are read per project, so set them in inline projects too.
- Vitest's client optimizer caches a `__vite-optional-peer-dep` stub for an optional peer that is missing. Installing the peer later changes nothing until `node_modules/.vite` and the `fsModuleCache` are deleted.
- `NODE_OPTIONS=--cpu-prof` doesn't reach forked workers, so pass it with `--execArgv`. In a config with inline projects (base-ui-solid's browser config), the command line's `--execArgv` reaches no worker either: set `execArgv` in each project.
- To see whether semi-space flags took effect, count scavenges, not new-space size.
- Vitest's error for V8 flags in a threads pool's `execArgv` says "bug in Vitest". The real cause is under "Caused by".
- Jest worker profiles over about 100 MB are lost. Rotate them in process, as monitor-native-dom's `src/realworld-jest-cpu-prof.cjs` does.
- Heap snapshots over about 512 MB exceed V8's string limit in `JSON.parse`.
- Vitest 5 prints its Duration phases as percentages. For seconds, use monitor-native-dom's `src/realworld-phase-reporter.ts`.
- `--pool` on the command line overrides the pool that `nativeDom()` and `nativeDomBrowser()` set (`realmPool()` when a project sets none).
- With `extends: true`, Vitest 5 concatenates array options such as `include`, so a plugin can't narrow a project's file list through an extending project.
- A Vite plugin's `config()` doesn't see Vitest's `--root`; read the root in `configResolved`. Test fixtures can't import from `dist/` (gitignored).
- A `test` object captured in a Vite plugin's `config` hook is stale by `configEnvironment`; mutate it in `configResolved`.
- On a fresh module cache Vitest orders files by size, so file order changes between runs: bisect order-dependent failures with a fresh `--fsModuleCachePath` per run.
- Vitest's results cache also reorders files between runs, so pin the order with a custom sequencer. A sequencer set in a project config is ignored, so set it at the root. A two-file reproduction of a cross-file bug needs `--maxWorkers=1`.
- Vitest's JSON reporter alone drops unhandled errors, so add `--reporter=default`.
- A fixture that imports `.css` needs a `declare module "*.css"` file for `pnpm -w check` (TS2882).
- Lists of files to keep isolated under `isolate: false` depend on file order, so confirm one over 6 or more rounds.
- Under `isolate: false` with forks, not every fork writes a CPU profile, so summed profiles are a lower bound. Vitest charges a reused worker's single environment load to every file's Duration.
- vueuse's `useDateFormat` tests fail under any threads pool, because the time zone is process-wide.
- An out-of-tree `@native-dom/vitest` install needs the suite's `vitest` symlinked. Install standalone reproductions with `pnpm --ignore-workspace`, or with npm, `--legacy-peer-deps` and `vite` listed explicitly.
- Under `pnpm exec`, Node's `require` can resolve packages through the global `NODE_PATH`, so a test can pass on a package the project doesn't install.
- `test:consumer` can 404 for minutes on a freshly published transitive dependency. Retry later rather than changing the lockfile.

## Releases

All published packages share one version: `@native-dom/native-core` (with its platform packages), `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom` and `@native-dom/jest-environment`. `@native-dom/bench` and `@native-dom/oxlint-plugin` are not released.

```sh
pnpm release:unified:check   # the release gate
pnpm release                 # bump, commit "release: native-dom v<version>", tag, push
```

The release gate checks that `packages/native-core/THIRD-PARTY-NOTICES.txt`, the licenses of the crates the binding links, matches `Cargo.lock` and `NOTICE`. Regenerate it with `pnpm --filter @native-dom/native-core notices`.

`pnpm release` runs `scripts/release-unified.mjs`. It uses `bumpp` to update the package manifests and `packages/native-core/Cargo.toml`, syncs the platform package versions (`napi version --npm-dir npm`), runs the release gate, commits, and pushes two tags on that commit: `native-core-v<version>` and `packages-v<version>`. `release:native-core` and `release:packages` exist for recovery only.

1. Pushing `native-core-v<version>` starts `Release: native core`. It builds eight bindings. The macOS arm64, Windows x64 and Linux x64 glibc runners each smoke-test their binding on Node 22, 24 and 26 before uploading it. This avoids queuing nine more runners. Both Linux glibc bindings build with napi's cross toolchain (`--use-napi-cross`), whose sysroot has glibc 2.17, so they load on distributions older than the runner. Built natively on `ubuntu-latest`, the 0.0.11 x64 binding needed glibc 2.43. Windows bindings link the C runtime statically apart from the Universal CRT (`.cargo/config.toml`), because Node doesn't ship `VCRUNTIME140.dll`. Before uploading its binding, each build runs `check:compat`, which reads the binding's headers and fails on one that needs glibc newer than 2.17, a newer macOS than its deployment target, or a DLL from the Visual C++ Redistributable, since the runner smoke tests can't see those. Once all eight builds pass, `Release: native core` publishes `@native-dom/native-core` and its platform packages.
2. After publication, `Release: native core` starts `Release: JS packages` on `packages-v<version>` if both tags point to the same commit. Pushing the JS tag alone starts no jobs. `Release: JS packages` builds and packs the runtime, the Vitest package, the alias and the Jest environment. It checks that npm can resolve the native version before publishing, then smoke-tests the published packages.

For a native-only release, a missing JS tag skips the dispatch. If the JS tag arrived late or you used `release:packages` for recovery, check that the tag points to the intended commit and native-core is on npm, then run `gh workflow run packages.yml --ref packages-v<version>`. If only the dispatch failed, rerun the failed job in `Release: native core`.

Prerelease versions (such as `0.0.12-next.0`) publish on the `next` dist-tag. The release workflows don't run the gate, so check that `CI` passed on the commit you tag, or run the full gate on it.

Publishing uses npm trusted publishing with GitHub Actions OIDC (Node 24, npm `^11.5.1`, no npm token). Each published package needs a trusted publisher on npm whose `--repo` matches its `repository.url`:

```sh
npm trust github @native-dom/native-core --repo Dunqing/native-dom --file native-core.yml --yes
# and the same for each platform package:
#   @native-dom/native-core-{darwin-arm64,darwin-x64,linux-arm64-gnu,linux-arm64-musl,
#   linux-x64-gnu,linux-x64-musl,win32-arm64-msvc,win32-x64-msvc}
npm trust github @native-dom/runtime --repo Dunqing/native-dom --file packages.yml --yes
# and the same for @native-dom/vitest, vitest-environment-native-dom, @native-dom/jest-environment
```

Once they work, set each package to require 2FA and disallow tokens.

## CI

| Workflow                | Runs on                       | What it does                                                                                                                                                                 |
| ----------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CI`                    | pull requests, `main`, manual | The gate on Node 22, 24 and 26; native-core clippy and tests, the release binding's package tests and pack checks when their paths change; the measurement screen on pushes. |
| `CodSpeed`              | pull requests, `main`, manual | The CodSpeed benchmark suite.                                                                                                                                                |
| `Setup budget`          | nightly, manual               | The setup budget. Scheduled runs skip themselves while `CI` is off.                                                                                                          |
| `Monitor compatibility` | pull requests, manual         | Asks monitor-native-dom to run its Compatibility workflow on the commit. Skipped while `MONITOR_DISPATCH_TOKEN` is unset.                                                    |
| `WPT`                   | `main`, manual                | The WPT selection as parallel shards, merged and checked against `tests/compat/wpt`'s classifications and recorded subtests. Pushes to `main` run every folder.              |
| `Release: native core`  | `native-core-v*` tags, manual | Build, smoke test and publish of the bindings.                                                                                                                               |
| `Release: JS packages`  | Dispatch on `packages-v*`     | Publishes the JS packages on a `packages-v*` tag.                                                                                                                            |
| `Published Smoke`       | manual                        | Installs the published packages into a clean project and checks the entry points.                                                                                            |

A newer run of `CI`, `CodSpeed`, `WPT` or `Monitor compatibility` on the same branch or pull request cancels the older one (for `WPT`, the same folder selection). A run of `Release: native core` or `Release: JS packages` on a release tag, which publishes, is never cancelled, and `Published Smoke` and `Setup budget` aren't either. A cancelled `Monitor compatibility` run doesn't stop a Compatibility run it already started in monitor-native-dom.

## Design decisions

How each part works and why is in [`docs/design/`](docs/design/README.md). Record a new decision, with its reason, in the doc that covers that part, in the commit that makes it.
