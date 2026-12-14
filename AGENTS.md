# Agent notes

How to change this repository. [`docs/contributing.md`](docs/contributing.md) describes
the layout, scripts, releases and CI; design decisions are in [`docs/design/`](docs/design/).

## Changes

The repository doesn't use pull requests yet. Once a change passes the gate below, push
it directly to `main`.

## Gate

Run before every push. It mirrors the `workspace` job in `.github/workflows/ci.yml`,
which runs on every push to `main`:

```sh
cargo fmt --all -- --check   # pnpm -w check doesn't cover Rust formatting; CI does
pnpm -w check
pnpm -w docs:links
pnpm -w typecheck
pnpm -w test
pnpm -w build
pnpm -w pack:js:check
pnpm -w test:consumer
```

The default build includes layout (the `layout` Cargo feature), so the gate runs the
layout tests. CI also runs the package tests on a binding without layout; for a change to
that path, run them locally the same way:

```sh
(cd packages/native-core && pnpm exec napi build --platform --no-default-features --features stylo)
pnpm exec vp run --filter './packages/*' --filter '!@native-dom/native-core' test
```

That leaves a debug binding without layout in `packages/native-core`; rebuild with
`build:native` before WPT or timing. Quote `'./packages/*'` when running it through
`eval` or a loop, or the shell expands it.

For a docs-only change, `pnpm -w fmt` and `pnpm -w docs:links` (also in the full gate) are the gate: they check
Markdown formatting and the docs' relative links and heading anchors without rebuilding the
native binding.

The workspace configuration files are `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `tsconfig.base.json` and `vite.config.ts`. When a change touches
`packages/native-core/**`, `Cargo.toml`, `Cargo.lock` or those files, also run what the
`native-core-release` and `native-core-package` jobs in `ci.yml` run:

```sh
cargo test -p native_dom_native_core --no-default-features --features stylo
cargo clippy -p native_dom_native_core -- -D warnings
cargo clippy -p native_dom_native_core --no-default-features --features stylo -- -D warnings
(cd packages/native-core && pnpm exec napi build --platform --release)
pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test
pnpm --filter @native-dom/native-core test    # cargo test with the default features
pnpm --filter @native-dom/native-core build   # the default build, as native-core-package uses
pnpm --filter @native-dom/native-core typecheck:dts
pnpm --filter @native-dom/native-core pack --dry-run
```

When a change touches a published package (`packages/runtime`, `vitest`,
`vitest-environment` or `jest-environment`), `packages/native-core` or those
configuration files, the `workspace` job also runs `pnpm -w release:packages:pack`.

## Expensive suites

Not part of the gate. Run one only when the change can affect it, once per batch of
related fixes, and before pushing, not after:

- WPT: `pnpm --filter @native-dom/bench wpt`, for changes meant to change spec-defined DOM
  or CSS behavior. A change that keeps behavior (an optimization, a refactor, a different
  internal storage) doesn't need it: the gate's tests cover it. Choose the folders by what
  the change touches: the full manifest only when a behavior change reaches most folders (a
  runtime change to elements, events or custom elements does), otherwise every folder it
  can reach. `report.json` mixes folders from different runs, so a file can stay green in
  it long after it broke.
- happy-dom upstream compatibility: `pnpm -w compat:happy-dom:upstream`, for changes to
  runtime DOM APIs.
- Frame and event-loop timing: changes to `requestAnimationFrame`, microtask
  checkpoints, timers, or observer and scroll steps also run
  `pnpm --filter @native-dom/bench bench:real -- --suite=element-plus` (about a minute a
  run after a one-time `bench:real:setup`). It is an extended suite, so a default
  `bench:real` skips it, and the gate runs no real-world suite. Record each new failure
  as a Chromium match or fix it.
- Real-world harness: `pnpm --filter @native-dom/bench bench:real` (see
  `packages/bench/README.md`), for behavior that real test suites can observe. For
  performance, rebuild the release binding and run `bench:real:install`, then check the
  timings against `benchmarks/realworld-baselines.json`:

  ```sh
  pnpm --filter @native-dom/bench bench:real:raw -- --suite=<suites> --compare --runs=3 --warmup=1 --json=/tmp/realworld.json
  pnpm bench:real:guard -- --report /tmp/realworld.json
  ```

Report pass counts and timings with the commit they were measured on.

## Supported versions

Only the latest Vitest major is supported, currently Vitest 5. Don't add compatibility
code for older majors.

## Browser behavior

Where browsers, happy-dom and jsdom disagree, follow Chromium. Keep Chromium-specific
behavior labeled (Chromium sections of `stylo/ua.css`, `patch_chromium`, comments naming
Chromium in the runtime), so a Firefox profile can be added later; see
`docs/design/browser-profiles.md`.

## Performance measurements

Runtime hot-path code follows the rules in `docs/design/performance.md`.

When changing runtime initialization or Vitest globals, review
[per-file setup allocations](docs/design/performance.md#per-file-setup-allocations).
Managed workers repeat this work in every realm. Check for unnecessary descriptor
lookups, temporary tables and iterator results in large loops. Compare the
`import-runtime` and `env-setup` counters before changing a loop for performance.

`pnpm -w check`, `pnpm -w test` and `pnpm -w build` replace the binding in
`packages/native-core` (the first two with a debug build, the last with a release build).
Before timing anything, rebuild the release binding with
`pnpm --filter @native-dom/native-core build:native` and confirm it: size is a weak check (about 19 MB release,
25 MB debug), and the bench harness checks the build profile itself (see
`packages/bench/README.md`).

Screen a change before timing it: `pnpm --filter @native-dom/bench screen` compares
allocation and retention counters across two checkouts in under a minute (see "Measurement
screen" in `docs/design/performance.md`). Time a change only when the screen can't see it:
time changes under about 20% with no allocation change.
The screen also runs in CI on every push to `main` and fails on a counter CHANGED by more
than 2%; a change that moves one on purpose says so in its commit message. For per-file
environment cost (a worker's import and `setup()`), `pnpm --filter @native-dom/bench
bench:load` times sides with the code cache warm; the nightly setup budget runs it against
the baseline in `benchmarks/setup-budget.json` (see `docs/design/regression-ci.md`).

Reuse one Cargo target dir within a container: a release rebuild after a one-commit
native change takes about 29 s, against about 140 s cold (measured on `c22bae0`). sccache isn't worth it here
(about 10% faster, cache local to the container).

## Decisions

Design decisions live in `docs/design/`. Record a new one there in the commit that makes
it, so briefs and handoffs can point to it instead of restating it.

## Gotchas

Cloud sessions (dated facts, 2026-12-03):

- Git there is configured as `Claude <noreply@anthropic.com>`. Commit with Dunqing as
  author and committer (`GIT_AUTHOR_*` and `GIT_COMMITTER_*`), research and board branch
  commits included, and check `%an`/`%cn` before pushing.
- Background commands stop after 30 minutes unless given a longer timeout, and at 2 hours
  at most. Write measurement scripts that skip finished runs, and detach chains longer
  than 2 hours (`setsid nohup`).
- codeload.github.com tarballs return 403 through the proxy, so lockfiles that pull git
  tarballs (n8n, Element Web) can't install as is: clone the repository at the lockfile's
  pin and point the harness copy at it with a `file:` spec.
- Set up the browser-mode projects with `bench:real:setup` and run them with
  `bench:browser` (see `packages/bench/README.md`), not the research branch's
  `setup-bm.sh` copies.
- `pnpm -w fmt` only checks, Markdown and TypeScript alike; fix with `pnpm -w fmt:fix`.

Builds and bindings:

- `pnpm -w test` builds the runtime and Vitest package before running the workspace tests.
  The Jest tests import the built runtime and the WPT worker imports the built Vitest
  internal entry point.
- A binding built with `--no-default-features` has no layout, so `runtime-layout.test.ts`
  then skips its tests silently.
- `pnpm -w release:packages:pack` leaves a debug `.node` in `packages/native-core`;
  rebuild with `build:native` before WPT or timing.
- A napi build in progress leaves `.napi-rs-*` temporary files that break `git add -A`;
  stage paths explicitly.
- Two worktrees sharing one `CARGO_TARGET_DIR` can get a stale binding: when a worktree's
  files are older than the last build, cargo treats the crate as fresh ("Finished in
  0.10s") and copies the other side's binary. Use a target dir per side, or touch the
  sources, and check each side's binding (md5 and a symbol the change adds). Release
  builds of one commit aren't byte-identical across target dirs, so compare two commits
  by commit and profile, not by md5.
- A fresh worktree needs `index.js`/`index.d.ts` from a napi build in
  `packages/native-core` before `bench:real:install`.
- Rebasing a worktree while a run uses it kills the run (`uv_cwd` ENOENT).

WPT and happy-dom upstream:

- The WPT runner needs `pnpm -w build` first. Without `dist`, every worker crashes, yet
  the run exits 0 and reports "0/N pass, 0 unexpected".
- Rebuild the release binding before WPT: the debug binding `pnpm -w test` leaves behind
  aborts on duplicate adopted sheets.
- The WPT runner takes options only as `--opt=value`; pass folders as `--folders=a,b`,
  using the manifest's folder names. Its `--report` is joined to `packages/bench`, even
  when absolute.
- Edit `tests/compat/wpt/pass-counts.json` with Node, not Python: it holds lone
  surrogates, which Python's `json` breaks.
- A killed or traced WPT run can leave a stopped `git sparse-checkout` holding
  `.cache/wpt/.git/index.lock`: kill the orphaned git process before removing the lock.
- The happy-dom upstream comparison needs a real copy of its `.cache` in each worktree; a
  symlinked `.cache` breaks it.

Real-world harness and timing:

- Don't run a full real-world or browser-mode suite while the gate runs: the CPU
  contention makes timing-sensitive tests flake. Run them one after the other.
- A fresh container has no real-world suites: set them up with `bench:real:setup` and run
  `bench:real` once. It skips a missing suite ("skip <suite>: missing") and still exits 0,
  so check the log.
- A single-DOM `bench:real` run stops at the first failing suite, so when several may
  fail, run them one at a time. A run with more than one DOM (`--compare`, `--dom=a,b`)
  keeps going past a failing DOM, marks it `failing`, and still exits 1; with
  `--own-cost` it still profiles a DOM that failed only on tests, not one that crashed
  or timed out.
- `bench:real:install` wipes the per-suite install copies
  (`.native-dom-install/suites/<suite>`), so an ad-hoc Vitest run against one needs a
  harness run of that suite first.
- A pnpm Jest suite needs its Jest packages hoisted (`publicHoistPattern` `*jest*` in its
  setup), or the harness can't find `jest-environment-node` or the `@jest/*` peers.
- vite-plus bundles its own Vitest (5.0.5 in TipTap's pin): a setup that runs such a
  project on plain Vitest adds that version at the root so `pnpm exec vitest` finds it.
- `bench:real` refuses an install that differs from the checkout it was installed from,
  so the parent side of an A/B needs its own git worktree (built packages, copied
  binding). Install it with `bench:real:install -- --native-dom=<worktree>`, or pack it
  once with `--pack=<dir>` and install with `--tarballs=<dir>`.
- Each side of an A/B runs its own commit's harness, and since `ac2e89b` a run without
  happy-dom also runs the tests only happy-dom's known failures skip. Compare the test
  counts (the "N known failures" line) before bisecting the runtime.
- Two installs of one build can differ by tens of MB of peak PSS (38 MB on VueUse): add a
  second A/A install before calling a memory gap of that size real. Runs of one install
  vary too: Vuetify browser mode by about 350 MB, Bootstrap by about 90 MB, Directus by
  about 500 MB. The first run in a fresh real-world root is about 30% higher; discard it.
- When timing a commit from before the Stylo-only switch (`411344f`), strip the
  `bindingFeatures: ["stylo"]` tag from known failures on that side. Its binding has no
  `stylo` feature, so those entries aren't skipped and the two sides run different tests.
- monitor-native-dom's sync script replays native-dom's harness commits, and can't once
  monitor has commits of its own that diverge: merge the filtered trees file by file
  instead, as one "Sync" commit, and update `NATIVE_DOM_SYNC`.
- Real-world suites installed with pnpm 11 keep their packages in its global virtual
  store, so editing an installed file in place (a Vitest patch) changes it for every
  install sharing the inode: write a new file and rename it over the original.

Vitest and Jest:

- jest-environment-node's global is a Proxy: define non-configurable members on its
  target, not on the Proxy.
- When running Vitest or Jest package tests directly, run
  `pnpm --filter @native-dom/runtime build` after runtime changes. Both use its `dist`.
- Vitest 5's default `fsModuleCache` is `<workspace root>/node_modules/.vitest-cache`,
  shared by every package of a monorepo, and it mixes install copies across variants: give
  each timed variant its own install and `--fsModuleCachePath`. `experimental.*` and
  `fsModuleCache` are read per project, so set them in inline projects too.
- Vitest's client optimizer caches a `__vite-optional-peer-dep` stub for an optional peer
  that is missing; installing the peer later changes nothing until `node_modules/.vite`
  and the `fsModuleCache` are deleted.
- `NODE_OPTIONS=--cpu-prof` doesn't reach forked workers; pass it with `--execArgv`. In a
  config with inline projects (base-ui-solid's browser config), the command line's
  `--execArgv` reaches no worker either: set `execArgv` in each project. To
  see whether semi-space flags took effect, count scavenges, not new-space size. Vitest's
  error for V8 flags in a threads pool's `execArgv` says "bug in Vitest"; the real cause
  is under "Caused by". Jest worker profiles over about 100 MB are lost: rotate them in
  process (`research/realworld/data/2026-12-03-t240/scripts/inproc-prof.cjs` on the
  research branch). Heap snapshots over about 512 MB exceed V8's string limit in
  `JSON.parse`.
- Vitest 5 prints its Duration phases as percentages; for seconds use
  `packages/bench/src/realworld-phase-reporter.ts`.
- `--pool` on the command line overrides `nativeDomBrowser()`'s pool default.
- With `extends: true`, Vitest 5 concatenates array options such as `include`, so a
  plugin can't narrow a project's file list through an extending project.
- A Vite plugin's `config()` doesn't see Vitest's `--root`; read the root in
  `configResolved`. Test fixtures can't import from `dist/` (gitignored).
- A `test` object captured in a Vite plugin's `config` hook is stale by
  `configEnvironment`; mutate it in `configResolved`.
- On a fresh module cache Vitest orders files by size, so file order changes between
  runs: bisect order-dependent failures with a fresh `--fsModuleCachePath` per run.
- Vitest's results cache also reorders files between runs; pin the order with a
  sequencer (`ND_ORDER` in `research/vitest/scripts/v21` on the research branch).
  A sequencer set in a project config is ignored: set it at the root. A two-file
  reproduction of a cross-file bug needs `--maxWorkers=1`.
- Vitest's JSON reporter alone drops unhandled errors; add `--reporter=default`.
- A fixture that imports `.css` needs a `declare module "*.css"` file for `pnpm -w check`
  (TS2882).
- Lists of files to keep isolated under `isolate: false` depend on file order; confirm one
  over 6 or more rounds.
- Under `isolate: false` with forks, not every fork writes a CPU profile, so summed
  profiles are a lower bound. Vitest charges a reused worker's single environment load to
  every file's Duration.
- vueuse's `useDateFormat` tests fail under any threads pool: the time zone is
  process-wide.
- An out-of-tree `@native-dom/vitest` install needs the suite's `vitest` symlinked.
  Install standalone reproductions with `pnpm --ignore-workspace`, or with npm,
  `--legacy-peer-deps` and `vite` listed explicitly.
- Under `pnpm exec`, Node's `require` can resolve packages through the global
  `NODE_PATH`, so a test can pass on a package the project doesn't install.
- `test:consumer` can 404 for minutes on a freshly published transitive dependency; retry
  later rather than changing the lockfile.
