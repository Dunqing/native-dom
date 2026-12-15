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

Not part of the gate. Run one only when the change can affect it, once per batch of related fixes, and before pushing, not after:

- WPT: `pnpm --filter @native-dom/bench wpt`, for changes meant to change spec-defined DOM or CSS behavior. A change that keeps behavior (an optimization, a refactor, a different internal storage) doesn't need it: the gate's tests cover it. Run every folder the change can reach, and the full manifest only when a behavior change reaches most folders, as a runtime change to elements, events or custom elements does. `report.json` mixes folders from different runs, so a file can stay green in it long after it broke.
- happy-dom upstream compatibility: `pnpm -w compat:happy-dom:upstream`, for changes to runtime DOM APIs.
- Frame and event-loop timing: changes to `requestAnimationFrame`, microtask checkpoints, timers, or observer and scroll steps also run `pnpm --filter @native-dom/bench bench:real -- --suite=element-plus` (about a minute a run after a one-time `bench:real:setup`). It is an extended suite, so a default `bench:real` skips it, and the gate runs no real-world suite. Record each new failure as a Chromium match or fix it.
- Real-world harness: `pnpm --filter @native-dom/bench bench:real` (see `packages/bench/README.md`), for behavior that real test suites can observe. For performance, rebuild the release binding and run `bench:real:install`, then check the timings against `benchmarks/realworld-baselines.json`:

  ```sh
  pnpm --filter @native-dom/bench bench:real:raw -- --suite=<suites> --compare --runs=3 --warmup=1 --json=/tmp/realworld.json
  pnpm bench:real:guard -- --report /tmp/realworld.json
  ```

Report pass counts and timings with the commit they were measured on.

## Supported versions

Only the latest Vitest major is supported, currently Vitest 5. Don't add compatibility code for older majors.

## Browser behavior

Where browsers, happy-dom and jsdom disagree, follow Chromium. Keep Chromium-specific behavior labeled (Chromium sections of `stylo/ua.css`, `patch_chromium`, comments naming Chromium in the runtime) so a Firefox profile can be added later. See `docs/design/browser-profiles.md`.

## Performance measurements

Runtime hot-path code follows the rules in `docs/design/performance.md`.

When changing runtime initialization or Vitest globals, review [per-file setup allocations](docs/design/performance.md#per-file-setup-allocations). Managed workers repeat this work in every realm. Check for unnecessary descriptor lookups, temporary tables and iterator results in large loops. Compare the `import-runtime` and `env-setup` counters before changing a loop for performance.

`pnpm -w check`, `pnpm -w test` and `pnpm -w build` replace the binding in `packages/native-core` (the first two with a debug build, the last with a release build). Before timing anything, rebuild the release binding with `pnpm --filter @native-dom/native-core build:native` and confirm it. Size is a weak check (about 19 MB release, 25 MB debug). The bench harness checks the build profile itself (see `packages/bench/README.md`).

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
- A fresh worktree needs `index.js`/`index.d.ts` from a napi build in `packages/native-core` before `bench:real:install`.
- Rebasing a worktree while a run uses it kills the run (`uv_cwd` ENOENT).

Pitfalls of the WPT runner and the real-world harness are in [`packages/bench/README.md`](packages/bench/README.md#pitfalls), and those of running Vitest and Jest in this repository in [CONTRIBUTING.md](CONTRIBUTING.md#vitest-and-jest-pitfalls).
