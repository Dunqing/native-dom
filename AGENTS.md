# Agent notes

How to change this repository. [`CONTRIBUTING.md`](CONTRIBUTING.md) describes the layout, scripts, compatibility suites, benchmarks, regression checks, releases and CI.

## Changes

The repository doesn't use pull requests yet. Once a change passes the gate below, push it directly to `main`.

## Gate

Run before every push. It mirrors the `workspace` job in `.github/workflows/ci.yml`, and since CI is switched off for now, nothing else runs it:

```sh
cargo fmt --all -- --check   # pnpm -w check doesn't cover Rust formatting
pnpm -w check
pnpm -w docs:links
pnpm -w typecheck
pnpm -w test
pnpm -w build
pnpm -w pack:js:check
pnpm -w test:consumer
```

Install the dependencies first (`vp install`, see [Setup](CONTRIBUTING.md#setup)). Without them every `pnpm -w` script fails. For a docs-only change, the gate is `pnpm -w fmt` and `pnpm -w docs:links`. They check Markdown formatting and the docs' relative links and heading anchors without rebuilding the native binding. `pnpm -w fmt` only checks, Markdown and TypeScript alike. Fix with `pnpm -w fmt:fix`.

The workspace configuration files are `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json` and `vite.config.ts`. When a change touches `packages/native-core/**`, `Cargo.toml`, `Cargo.lock` or those files, also run what the `native-core-release` and `native-core-package` jobs in `ci.yml` run:

```sh
cargo clippy -p native_dom_native_core -- -D warnings
(cd packages/native-core && pnpm exec napi build --platform --release)
pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test
pnpm --filter @native-dom/native-core test    # cargo test
pnpm --filter @native-dom/native-core build   # the default build, as native-core-package uses
pnpm --filter @native-dom/native-core typecheck:dts
pnpm --filter @native-dom/native-core pack --dry-run
```

When a change touches a published package (`packages/runtime`, `vitest`, `vitest-environment` or `jest-environment`), `packages/native-core` or those configuration files, the `workspace` job also runs `pnpm -w release:packages:pack`.

## Expensive suites

Not part of the gate. Run one only when the change can affect it, once per batch of related fixes, and before the change lands. WPT and the real-world suites run in GitHub Actions by default: push the branch, dispatch the workflow, and report the run's link with the commit it measured. Each run spreads the work over parallel jobs and leaves a result others can open.

- WPT, for changes meant to change spec-defined DOM or CSS behavior: `gh workflow run wpt.yml -R Dunqing/native-dom --ref <branch> [-f folders=dom/nodes,dom/events]`. It runs the selection as parallel shards and fails when the merged run has an unexpected failure; the run's summary lists the files (see [`tests/compat/wpt/README.md`](tests/compat/wpt/README.md#in-github-actions)). A change that keeps behavior (an optimization, a refactor, a different internal storage) doesn't need it: the gate's tests cover it. Run every folder the change can reach, and the full manifest only when a behavior change reaches most folders, as a runtime change to elements, events or custom elements does. `report.json` mixes folders from different runs, so a file can stay green in it long after it broke. Run `pnpm --filter @native-dom/bench wpt -- --folders=<folder>` locally to iterate on one folder or to update `pass-counts.json`, which a workflow run doesn't write.
- happy-dom upstream compatibility: `pnpm -w compat:happy-dom:upstream`, for changes to runtime DOM APIs. Local only.
- Compatibility isn't run on pushes to `main`; pull requests run it in CI automatically ([Compatibility on pull requests](CONTRIBUTING.md#compatibility-on-pull-requests)). Without a PR, decide whether the change can affect behavior real suites observe, pick the suites and browser projects it can reach, dispatch Compatibility on your branch before landing, wait for it and read the summary's pass counts. Record each new failure as a Chromium match or fix it.
- Cloud sessions can't use `gh run` or `gh workflow`, only `gh api`. Attach `Dunqing/monitor-native-dom` with `add_repo` (read is enough to read runs, push to dispatch). Dispatch: `gh api -X POST repos/Dunqing/monitor-native-dom/actions/workflows/compatibility.yml/dispatches -f ref=main -f 'inputs[ref]=<branch>' -f 'inputs[suites]=<suite:name,browser:name>'`. List per-push runs: `gh api 'repos/Dunqing/monitor-native-dom/actions/runs?event=repository_dispatch&per_page=10'`. Read the result: `gh api 'repos/Dunqing/monitor-native-dom/actions/workflows/compatibility.yml/runs?event=workflow_dispatch&per_page=1' --jq '.workflow_runs[0] | {id, status, conclusion, html_url}'` about once a minute until it completes, then `gh api repos/Dunqing/monitor-native-dom/actions/runs/<id>/jobs` for the job ids and `gh api repos/Dunqing/monitor-native-dom/actions/jobs/<job_id>/logs` for the Summary job's pass-count table (a run's `head_sha` is monitor-native-dom's commit, not yours). PR-triggered runs are `event=repository_dispatch`.
- Real-world suites and browser-mode projects, for behavior that real test suites can observe: monitor-native-dom's Compatibility workflow, `gh workflow run compatibility.yml -R Dunqing/monitor-native-dom --ref main -f ref=<branch> -f suites=<suite:name,browser:name>`. For performance, its Benchmark workflow with `-f baseline=main` times the branch against main on one runner (an experiment). Changes to `requestAnimationFrame`, microtask checkpoints, timers, or observer and scroll steps also run `suite:element-plus`, an extended suite that a default run skips. Record each new failure as a Chromium match or fix it. Its [README](https://github.com/Dunqing/monitor-native-dom#checking-a-native-dom-change) has the commands, how to watch a run and read its result, and when a local run through its [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) is still the right call.

Report pass counts and timings with the commit they were measured on.

## Supported versions

Only the latest Vitest major is supported, currently Vitest 5. Don't add compatibility code for older majors.

## Browser behavior

Where browsers, happy-dom and jsdom disagree, follow Chromium. Keep Chromium-specific behavior labeled (Chromium sections of `stylo/ua.css`, `patch_chromium`, comments naming Chromium in the runtime) so a Firefox profile can be added later. See `docs/design/browser-profiles.md`.

## Performance measurements

Runtime hot-path code follows the rules in `docs/design/performance.md`.

When changing runtime initialization or Vitest globals, review [per-file setup allocations](docs/design/performance.md#per-file-setup-allocations). Managed workers repeat this work in every realm. Check for unnecessary descriptor lookups, temporary tables and iterator results in large loops. Compare the `import-runtime` and `env-setup` counters before changing a loop for performance.

`pnpm -w check`, `pnpm -w test` and `pnpm -w build` replace the binding in `packages/native-core` (the first two with a debug build, the last with a release build). Before timing anything, rebuild the release binding with `pnpm --filter @native-dom/native-core build:native` and confirm it. Size is a weak check (about 19 MB release, 25 MB debug). monitor-native-dom's harness refuses a debug build.

Screen a change before timing it: `pnpm --filter @native-dom/bench screen` compares allocation and retention counters across two checkouts in under a minute (see "Measurement screen" in `docs/design/performance.md`). Time a change only when the screen can't see it, which means changes under about 20% with no allocation change. Once CI is switched on again, the screen runs on every push to `main` and fails on a counter CHANGED by more than 2%. A change that moves one on purpose says so in its commit message. For per-file environment cost (a worker's import and `setup()`), `pnpm --filter @native-dom/bench bench:load` times sides with the code cache warm. The nightly setup budget runs it against the baseline in `benchmarks/setup-budget.json` (see [Regression checks](CONTRIBUTING.md#regression-checks)).

Reuse one Cargo target dir within a container. A release rebuild after a one-commit native change takes about 29 s, against about 140 s cold (`c22bae0`). sccache isn't worth it here: about 10% faster, with the cache local to the container.

## Decisions

How each part works and why is in `docs/design/`. Record a new decision, with its reason, in the doc that covers that part, in the commit that makes it, and point to it instead of restating it.

## Gotchas

Builds and bindings:

- `pnpm -w test` builds the runtime and Vitest package before running the workspace tests. The Jest tests import the built runtime and the WPT worker imports the built Vitest internal entry point.
- `pnpm -w release:packages:pack` leaves a debug `.node` in `packages/native-core`. Rebuild with `build:native` before WPT or timing.
- A napi build in progress leaves `.napi-rs-*` temporary files that break `git add -A`, so stage paths explicitly.
- Two worktrees sharing one `CARGO_TARGET_DIR` can get a stale binding. When a worktree's files are older than the last build, cargo treats the crate as fresh ("Finished in 0.10s") and copies the other side's binary. Use a target dir per side, or touch the sources, and check each side's binding by md5 and a symbol the change adds. Release builds of one commit aren't byte-identical across target dirs, so compare two commits by commit and profile, not by md5.
- Rebasing a worktree while a run uses it kills the run (`uv_cwd` ENOENT).

Pitfalls of the WPT runner are in [`packages/bench/README.md`](packages/bench/README.md#pitfalls), and those of running Vitest and Jest in this repository in [CONTRIBUTING.md](CONTRIBUTING.md#vitest-and-jest-pitfalls).
