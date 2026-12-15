# Contributing

How to build, test, benchmark and release native-dom. Coding agents also read [`AGENTS.md`](AGENTS.md), which adds the gate to run before pushing and the pitfalls of builds and bindings. Report security issues privately as [`SECURITY.md`](SECURITY.md) describes, not in a public issue.

## Layout of the repository

| Path                          | What it is                                                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/native-core`        | Rust crate and N-API binding: node store, parser, serializer, selectors, Stylo, Taffy layout. Published with 8 platform packages.            |
| `packages/runtime`            | The DOM in TypeScript: `Window`, the DOM classes, events, forms, editing, `./register`.                                                      |
| `packages/vitest`             | Vitest environment, `nativeDom()` plugin, reset setup file, browser mode.                                                                    |
| `packages/vitest-environment` | `vitest-environment-native-dom`, the alias Vitest loads for `environment: "native-dom"`.                                                     |
| `packages/jest-environment`   | Jest environment.                                                                                                                            |
| `packages/bench`              | Private: microbenchmarks, the real-world suite harness, the WPT runner, the consumer smoke test. See [its README](packages/bench/README.md). |
| `packages/oxlint-plugin`      | Private, unpublished: Oxlint rules for test suites. See [its README](packages/oxlint-plugin/README.md).                                      |
| `tests/compat`                | happy-dom upstream and WPT classifications and reports.                                                                                      |
| `benchmarks`                  | Real-world budgets, known failures, suite configs and setup scripts, the setup-budget baseline, microbenchmark history.                      |
| `docs`                        | User docs and the [design docs](docs/design/README.md).                                                                                      |

## Setup

The workspace uses pnpm and [Vite+](https://github.com/voidzero-dev/vite-plus) (`vp`), with Rust stable for the binding. A fresh checkout needs a build before the tests:

```sh
vp install
pnpm -w build
```

External dependency versions are pnpm catalog entries in `pnpm-workspace.yaml`, and manifests reference them with `catalog:`.

Only the latest Vitest major is supported, currently Vitest 5. Don't add compatibility code for older majors: the code for Vitest 3 and 4 is gone and the peer range is `>=5.0.0 <6` (e0344a6). Node 22, 24 and 26 are supported, and the published packages declare `^22.12.0 || ^24.0.0 || >=26.0.0`. Where browsers, happy-dom and jsdom disagree, follow Chromium, and keep Chromium-specific behavior labeled ([browser profiles](docs/design/browser-profiles.md)).

## The gate

Run before every change lands:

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

These are not part of the gate. Run one when a change can affect it, before the change lands.

- Web platform tests, for changes meant to change spec-defined DOM or CSS behavior. Build first (`pnpm -w build`), rebuild the release binding, then:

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

- Real-world suites, for behavior that real test suites can observe: `pnpm --filter @native-dom/bench bench:real` after a one-time `bench:real:setup` (see [Benchmarks](#benchmarks)).

## Benchmarks

The bench package's [README](packages/bench/README.md) documents every command and option. The ones used most:

```sh
pnpm --filter @native-dom/bench bench                     # microbenchmarks vs happy-dom and jsdom
pnpm --filter @native-dom/bench bench:history             # append a run to benchmarks/history/microbench.jsonl
pnpm --filter @native-dom/bench bench:codspeed:release    # the CodSpeed suite
pnpm --filter @native-dom/bench bench:real:setup          # clone and set up the real-world suites
pnpm --filter @native-dom/bench bench:real:list           # list them
pnpm --filter @native-dom/bench bench:browser -- --project=preact --mode=native-dom,chromium
```

Microbenchmarks are directional, and the real-world harness decides. To time a change, rebuild the release binding, run `bench:real:install`, then time it warmed and check the report against the budgets in [`benchmarks/realworld-baselines.json`](benchmarks/realworld-baselines.json):

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=nuxt-ui,tanstack-react-query --compare --runs=3 --warmup=1 --json=/tmp/realworld.json
pnpm bench:real:guard -- --report /tmp/realworld.json
```

Report pass counts and timings with the commit they were measured on. Runtime hot-path code follows [`docs/design/performance.md`](docs/design/performance.md), and the published numbers are in [`docs/benchmarks.md`](docs/benchmarks.md). How to find what moved a suite's time or memory is in [`docs/diagnostics.md`](docs/diagnostics.md).

## Regression checks

Regressions are caught in three tiers, split by what each signal needs: exact counters on every push, pass counts and memory every night, and timing only where a paired measurement can resolve it.

No change lands with a performance regression. A slowdown or memory increase outside the A/A spread on the suites a change reaches blocks it until it is fixed. New features put memory first. They create their state lazily, only when a test uses it, and peak memory on the suites they reach stays within the A/A spread.

The CI workflows (`ci.yml` and `codspeed.yml`) are switched off for now, so tier 1 doesn't run. The setup budget's scheduled runs skip themselves while `ci.yml` is off, but a manual run still runs. The real-world harness runs no GitHub Actions in this repository while native-dom is private. Its workflow can't check out a private repository without a token, and public runs would publish builds and logs before the release. The real-world suites move to the public monitor-native-dom repository, which runs them on public runners, and its nightly jobs are tier 2. This repository keeps the gate, WPT, the happy-dom comparison, the screen and the microbenchmarks, and keeps its copy of the harness until the cut-over. Until the workflows are on, run the same commands locally.

| Tier | When                       | Where                                   | Blocks                               |
| ---- | -------------------------- | --------------------------------------- | ------------------------------------ |
| 1    | every push to `main`       | `ci.yml` (`screen` job), `codspeed.yml` | a counter CHANGED past the threshold |
| 2    | nightly                    | `setup-budget.yml`, in this repository  | nothing; alerts                      |
| 2    | nightly                    | monitor-native-dom                      | nothing; alerts                      |
| 3    | weekly or before a release | a quiet machine, by hand                | nothing; recalibrates the budgets    |

### Tier 1: the measurement screen

The `screen` job compares the push's base commit with its head. `screen:side` (`packages/bench/src/screen/side.ts`) builds each side the same way: a detached worktree, a release binding with `alloc-counter`, and the runtime, Vitest and Jest packages, cached by commit. The screen then runs its probes on both sides ([measurement screen](docs/diagnostics.md#the-measurement-screen)):

```sh
pnpm --filter @native-dom/bench screen -- --sides=base=/path/to/base,head=$PWD --runs=3 --json=/tmp/screen.json
```

A row is CHANGED when the sides' ranges don't overlap and the change exceeds twice the larger side's spread and 1%. With `--fail-on-changed`, the run fails on a counter row CHANGED by more than `--threshold` percent, 2 by default, at `--runs=3`. Time rows are printed and never block, because they vary 15-130% between processes. A counter that flakes on the runners goes in `--ignore`, rather than a higher threshold for every counter. A change that moves a counter on purpose says so in its commit message.

CodSpeed (`codspeed.yml`) runs the microbenchmarks under simulation and compares instruction counts with the base itself.

### Tier 2: the setup budget

Tier 1 compares each push with its parent, so it can't see creep spread over many commits. The setup budget (`.github/workflows/setup-budget.yml`) compares `main` every night with one baseline commit, named with its date, reason and thresholds in [`benchmarks/setup-budget.json`](benchmarks/setup-budget.json):

```sh
pnpm --filter @native-dom/bench screen:budget
pnpm --filter @native-dom/bench bench:load   # per-file environment load alone
```

`screen:budget` runs the screen's `import-runtime` and `env-setup` probes at `--runs=3`, and the load bench: a fresh worker thread per sample with Vitest's worker `execArgv`, timing the import of `@native-dom/vitest` plus `environment.setup()` in browser mode and in Node mode, and interleaving the baseline, the head and the baseline again as an A/A control. It fails when:

- per-file load, in either mode, is more than **5%** over the baseline's and further over it than the A/A control is, or
- a bytes counter of those probes is more than **10%** over the baseline's.

To move the baseline, change `benchmarks/setup-budget.json` in a commit of its own whose message gives the reason and the load bench numbers of the old and new baselines.

### Tier 2: nightly real-world runs

A scheduled workflow in monitor-native-dom builds and packs native-dom's `main`, then runs the real-world suites and browser-mode projects in about 28 parallel jobs, sharded with `--shard` and merged with `bench:real:merge`. It checks:

- Pass counts: any unexpected failure or crashed shard alerts.
- Peak memory against `maxNativePeakPssMB` in `realworld-baselines.json` (`bench:real:guard --memory-only`), with budgets about 15% over the first week's nightly maximum.
- Paired timing (`bench:real:paired`) of tonight's build against last night's, interleaved with an A/A control, for suites of about 8 s or more. A suite alerts when its median slowdown is over **10%**, further from 1 than every round's A/A, and slower in every round.

The large applications run once, for counts and memory only. The same checks run locally with `bench:real:raw`, `bench:real:paired` and `bench:real:guard` (see the [bench README](packages/bench/README.md)).

Until the harness moves, run [`scripts/sync-from-native-dom.sh`](https://github.com/Dunqing/monitor-native-dom/blob/main/scripts/sync-from-native-dom.sh) in monitor-native-dom to replay harness commits since `NATIVE_DOM_SYNC`. For a conflict, resolve it, run `git cherry-pick --continue` and rerun the script. Commit the updated `NATIVE_DOM_SYNC` after it finishes. If the harnesses have diverged too far to replay, merge the filtered trees file by file in one `Sync` commit and include the native-dom source SHA in `NATIVE_DOM_SYNC`.

### Tier 3: by hand

Weekly or before a release, on a quiet machine:

1. Rebuild the release binding and install it (`build:native`, `bench:real:install`).
2. Time every suite with `--compare --runs=3 --warmup=1` and run `bench:real:guard`.
3. Recalibrate `benchmarks/realworld-baselines.json` from the medians, in its own commit.
4. Run browser mode against Chromium (`bench:browser --mode=native-dom,chromium`).
5. Run a screen A/A (both sides built from one commit, 5 runs) and the paired A/A on the fast suites, and revisit the thresholds above if their noise moved.

## Vitest and Jest pitfalls

- jest-environment-node's global is a Proxy: define non-configurable members on its target, not on the Proxy.
- When running Vitest or Jest package tests directly, run `pnpm --filter @native-dom/runtime build` after runtime changes. Both use its `dist`.
- Vitest 5's default `fsModuleCache` is `<workspace root>/node_modules/.vitest-cache`, shared by every package of a monorepo, and it mixes install copies across variants. Give each timed variant its own install and `--fsModuleCachePath`. `experimental.*` and `fsModuleCache` are read per project, so set them in inline projects too.
- Vitest's client optimizer caches a `__vite-optional-peer-dep` stub for an optional peer that is missing. Installing the peer later changes nothing until `node_modules/.vite` and the `fsModuleCache` are deleted.
- `NODE_OPTIONS=--cpu-prof` doesn't reach forked workers, so pass it with `--execArgv`. In a config with inline projects (base-ui-solid's browser config), the command line's `--execArgv` reaches no worker either: set `execArgv` in each project.
- To see whether semi-space flags took effect, count scavenges, not new-space size.
- Vitest's error for V8 flags in a threads pool's `execArgv` says "bug in Vitest". The real cause is under "Caused by".
- Jest worker profiles over about 100 MB are lost. Rotate them in process, as the harness's `packages/bench/src/realworld-jest-cpu-prof.cjs` does.
- Heap snapshots over about 512 MB exceed V8's string limit in `JSON.parse`.
- Vitest 5 prints its Duration phases as percentages. For seconds, use `packages/bench/src/realworld-phase-reporter.ts`.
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

The tags start the release workflows:

- `Native Core` (`native-core.yml`, on `native-core-v*`): builds the binding for every target, smoke-tests it on representative platforms and Node versions, and publishes `@native-dom/native-core` and its platform packages.
- `JS Packages` (`packages.yml`, on `packages-v*`): waits until that native-core version is on npm, then publishes the runtime, the Vitest package, the alias and the Jest environment, and runs the published-package smoke test.

Prerelease versions (such as `0.0.12-next.0`) publish on the `next` dist-tag. The release workflows don't run the gate, and `CI` is switched off, so run the full gate on the commit you tag.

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

| Workflow          | Runs on                       | What it does                                                                                                                                                                                       |
| ----------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CI`              | pull requests, `main`, manual | Switched off for now. The gate on Node 22, 24 and 26; native-core clippy and tests, the release binding's package tests and pack checks when their paths change; the measurement screen on pushes. |
| `CodSpeed`        | pull requests, `main`, manual | Switched off for now. The CodSpeed benchmark suite.                                                                                                                                                |
| `Setup budget`    | nightly, manual               | The setup budget. Scheduled runs skip themselves while `CI` is off.                                                                                                                                |
| `Native Core`     | `native-core-v*` tags, manual | Build, smoke test and publish of the bindings.                                                                                                                                                     |
| `JS Packages`     | `packages-v*` tags, manual    | Publish of the JS packages.                                                                                                                                                                        |
| `Published Smoke` | manual                        | Installs the published packages into a clean project and checks the entry points.                                                                                                                  |

## Design decisions

How each part works and why is in [`docs/design/`](docs/design/README.md). Record a new decision, with its reason, in the doc that covers that part, in the commit that makes it.
