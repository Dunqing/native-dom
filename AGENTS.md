# Agent notes

## Changes

This repository does not use pull requests yet. Once a change passes the gate
below, push it directly to `main` instead of opening a pull request.

## Gate

Run before every push. It mirrors the `workspace` job in
`.github/workflows/ci.yml`, which runs on every push to `main`:

```sh
cargo fmt --all -- --check   # pnpm -w check doesn't cover Rust formatting; CI does
pnpm -w check
pnpm -w typecheck
pnpm -w test
pnpm -w build
pnpm -w pack:js:check
pnpm -w test:consumer
# The default binding has no layout, so layout-gated tests skip above
(cd packages/native-core && pnpm exec napi build --platform --features layout)
pnpm exec vp run --filter './packages/*' --filter '!@native-dom/native-core' test
```

The last two lines leave a debug layout binding in `packages/native-core`;
rebuild with `build:native` before WPT or timing.

For a docs-only change, `pnpm -w fmt` is the gate: it checks Markdown formatting
without rebuilding the native binding.

The workspace configuration files are `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `tsconfig.base.json`, and `vite.config.ts`. When a change
touches `packages/native-core/**`, `Cargo.toml`, `Cargo.lock`, or those files,
also run what the `native-core-layout` and `native-core-package` jobs in
`.github/workflows/ci.yml` run:

```sh
cargo test -p native_dom_native_core --features layout
cargo clippy -p native_dom_native_core --features layout -- -D warnings
(cd packages/native-core && pnpm exec napi build --platform --release --features layout)
pnpm --filter @native-dom/runtime build && pnpm --filter @native-dom/runtime test
pnpm --filter @native-dom/native-core build   # the default build, as native-core-package uses
pnpm --filter @native-dom/native-core typecheck:dts
pnpm --filter @native-dom/native-core pack --dry-run
```

When a change touches a published package (`packages/runtime`,
`vitest`, `vitest-environment`, or `jest-environment`), `packages/native-core`, or
those configuration files, the `workspace` job in `.github/workflows/ci.yml` also
runs `pnpm -w release:packages:pack`.

## Expensive suites

These are not part of the gate. Run one only when the change can affect it,
once per batch of related fixes, and before pushing, not after:

- WPT: `pnpm --filter @native-dom/bench wpt`, for changes to spec-defined DOM or
  CSS behavior. Before landing, run the full manifest, or every folder the
  change can reach (a runtime change to elements, events or custom elements
  reaches most of them): a per-folder run misses regressions elsewhere, and
  `report.json` mixes folders from different runs, so a file can stay green in
  it long after it broke.
- happy-dom upstream compatibility: `pnpm -w compat:happy-dom:upstream`, for
  changes to runtime DOM APIs.
- Real-world harness: `pnpm --filter @native-dom/bench bench:real` (see
  `packages/bench/README.md`), for behavior that real test suites can observe.
  For performance, rebuild the release binding and run `bench:real:install`,
  then check the timings against `benchmarks/realworld-baselines.json`:

  ```sh
  pnpm --filter @native-dom/bench bench:real:raw -- --suite=<suites> --compare --runs=3 --warmup=1 --json > /tmp/realworld.json
  pnpm bench:real:guard -- --report /tmp/realworld.json
  ```

Report pass counts and timings with the commit they were measured on.

Gotchas:

- The happy-dom upstream comparison needs a real copy of its `.cache` in each
  worktree; a symlinked `.cache` breaks it.
- The WPT runner needs `pnpm -w build` first. Without `dist`, every worker
  crashes, yet the run exits 0 and reports "0/N pass, 0 unexpected". Pass
  folders as `--folders=a,b`, using the manifest's folder names.
- Rebuild the release binding before WPT: the debug binding `pnpm -w test`
  leaves behind aborts on duplicate adopted sheets.
- WPT's `--report` is joined to `packages/bench`, even when absolute.
- A napi build in progress leaves `.napi-rs-*` temporary files that break
  `git add -A`; stage paths explicitly.
- Don't run a full real-world or browser-mode suite while the gate runs: the
  CPU contention makes timing-sensitive tests flake. Run them one after the
  other.
- When timing a commit from before the Stylo-only switch (411344f), strip the
  `bindingFeatures: ["stylo"]` tag from known failures on that side. Its
  binding has no `stylo` feature, so those entries aren't skipped, the two
  sides run different tests, and the comparison is meaningless.
- A fresh worktree needs `index.js`/`index.d.ts` from a napi build in
  `packages/native-core` before `bench:real:install`.
- `bench:real` stops at the first failing suite, so when several suites may
  fail, run them one at a time to see every failure.
- Vitest 5's default `fsModuleCache` is `<workspace root>/node_modules/.vitest-cache`,
  shared by every package of a monorepo, and it mixes install copies across
  variants: give each timed variant its own install and `--fsModuleCachePath`.
  `experimental.*` and `fsModuleCache` are read per project, so set them in
  inline projects too.
- `NODE_OPTIONS=--cpu-prof` doesn't reach forked workers; pass it with
  `--execArgv`. To see whether semi-space flags took effect, count scavenges,
  not new-space size. Vitest's error for V8 flags in a threads pool's
  `execArgv` says "bug in Vitest"; the real cause is under "Caused by".
- Vitest 5 prints its Duration phases as percentages; for seconds use
  `packages/bench/src/realworld-phase-reporter.ts`.
- `--pool` on the command line overrides `nativeDomBrowser()`'s pool default.
- An out-of-tree `@native-dom/vitest` install needs the suite's `vitest`
  symlinked. Install standalone reproductions with `pnpm --ignore-workspace`, or
  with npm, `--legacy-peer-deps` and `vite` listed explicitly.
- Rebasing a worktree while a run uses it kills the run (`uv_cwd` ENOENT).
- Lists of files to keep isolated under `isolate: false` depend on file order;
  confirm one over 6 or more rounds.
- vueuse's `useDateFormat` tests fail under any threads pool: the time zone is
  process-wide.
- Real-world suites installed with pnpm 11 keep their packages in its global
  virtual store, so editing an installed file in place (a Vitest patch) changes
  it for every install sharing the inode: write a new file and rename it over
  the original.
- Under `isolate: false` with forks, not every fork writes a CPU profile, so
  summed profiles are a lower bound. Vitest charges a reused worker's single
  environment load to every file's Duration.
- `pnpm -w release:packages:pack` leaves a debug `.node` in
  `packages/native-core`; rebuild with `build:native` before WPT or timing.
- `bench:real:install` wipes the per-suite install copies
  (`.native-dom-install/suites/<suite>`), and `bench:real`'s JSON has no pass
  counts.
- The WPT runner and `scripts/happy-dom-upstream-compat.mjs` take options only
  as `--opt=value`.
- A fresh checkout needs `pnpm -w build` before `pnpm -w test`
  (jest-environment can't find `@native-dom/runtime/internal` otherwise), and
  `pnpm -w build` replaces a release layout binding with a non-layout one.
- A fresh container has no real-world suites: clone them as
  `packages/bench/README.md` says and run `bench:real` once (it skips missing
  suites and still exits 0).
- With `extends: true`, Vitest 5 concatenates array options such as `include`,
  so a plugin can't narrow a project's file list through an extending project.
- Under `pnpm exec`, Node's `require` can resolve packages through the global
  `NODE_PATH`, so a test can pass on a package the project doesn't install.
- A Vite plugin's `config()` doesn't see Vitest's `--root`; read the root in
  `configResolved`. Test fixtures can't import from `dist/` (gitignored).
- `test:consumer` can 404 for minutes on a freshly published transitive
  dependency; retry later rather than changing the lockfile.
- jest-environment-node's global is a Proxy: define non-configurable members
  on its target, not on the Proxy.

## Supported versions

Only the latest Vitest major is supported, currently Vitest 5. Do not add
compatibility code for older majors.

## Browser behavior

Where browsers, happy-dom, and jsdom disagree, follow Chromium. Keep
Chromium-specific behavior labeled (Chromium sections of `stylo/ua.css`,
`patch_chromium`, comments naming Chromium in the runtime), so a Firefox
profile can be added later; see `docs/design/browser-profiles.md`.

## Performance measurements

Runtime hot-path code follows the rules in `docs/design/performance.md`.

`pnpm -w check` and `pnpm -w test` rebuild the native binding in debug mode,
which replaces any release build in `packages/native-core`. Before timing
anything, rebuild the release binding with
`pnpm --filter @native-dom/native-core build:native` and confirm it: the
release `.node` file is about 15 MB, the debug one about 25 MB. Size alone is a
weak check now that the two are close; the bench harness checks the build
profile itself (see `packages/bench/README.md`).

Reuse one Cargo target dir within a container: a release rebuild after a
one-commit native change takes about 29 s, against about 140 s cold (measured on
c22bae0). sccache isn't worth it here: about 10% faster, and its cache stays
local to the container.

## Decisions

Design decisions live in `docs/design/`. Record a new one there in the commit
that makes it, so briefs and handoffs can point to it instead of restating it.
