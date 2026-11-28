# Agent notes

## Changes

This repository does not use pull requests yet. Once a change passes the gate
below, push it directly to `main` instead of opening a pull request.

## Gate

Run before every push. It mirrors the `workspace` job in
`.github/workflows/ci.yml`:

```sh
cargo fmt --all -- --check   # pnpm -w check doesn't cover Rust formatting; CI does
pnpm -w check
pnpm -w typecheck
pnpm -w test
```

CI also runs `pnpm -w build`, `pnpm -w pack:js:check`, and
`pnpm -w test:consumer`. Run them too when a change touches package entry
points, exports, build configuration, or the Vitest environment.

When a change touches `packages/native-core/**`, the Cargo files, or the
workspace configuration, `.github/workflows/native-core.yml` also runs:

```sh
cargo test -p native_dom_native_core --features layout
cargo clippy -p native_dom_native_core --features layout -- -D warnings
```

## Expensive suites

These are not part of the gate. Run one only when the change can affect it,
once per batch of related fixes, and before pushing, not after:

- WPT: `pnpm --filter @native-dom/bench wpt`, for changes to spec-defined DOM or
  CSS behavior.
- happy-dom upstream compatibility: `pnpm -w compat:happy-dom:upstream`, for
  changes to runtime DOM APIs.
- Real-world harness: `pnpm --filter @native-dom/bench bench:real` (see the
  README), for behavior that real test suites can observe. For performance,
  compare with `bench:real:raw -- --compare` and check the result with
  `pnpm bench:real:guard` against `benchmarks/realworld-baselines.json`.

Report pass counts and timings with the commit they were measured on.

Gotchas:

- The happy-dom upstream comparison needs a real copy of its `.cache` in each
  worktree; a symlinked `.cache` breaks it.
- `bench:real` stops at the first failing suite, so when several suites may
  fail, run them one at a time to see every failure.

## Supported versions

Only the latest Vitest major is supported, currently Vitest 5. Do not add
compatibility code for older majors.

## Browser behavior

Where browsers, happy-dom, and jsdom disagree, follow Chromium. Keep
Chromium-specific behavior labeled (Chromium sections of `stylo/ua.css`,
`patch_chromium`, comments naming Chromium in the runtime), so a Firefox
profile can be added later; see `docs/design/browser-profiles.md`.

## Performance measurements

`pnpm -w check` and `pnpm -w test` rebuild the native binding in debug mode,
which replaces any release build in `packages/native-core`. Before timing
anything, rebuild the release binding with
`pnpm --filter @native-dom/native-core build:native` and confirm it: the
release `.node` file is about 15 MB, the debug one about 25 MB. Size alone is a
weak check now that the two are close; the bench harness checks the build
profile itself (see `packages/bench/README.md`).

## Decisions

Design decisions live in `docs/design/`. Record a new one there in the commit
that makes it, so briefs and handoffs can point to it instead of restating it.
