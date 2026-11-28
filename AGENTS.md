# Agent notes

## Changes

This repository does not use pull requests yet. Once a change passes
`pnpm -w check`, `pnpm -w typecheck`, and `pnpm -w test`, push it directly
to `main` instead of opening a pull request. For Rust changes, also run
`cargo fmt --all -- --check`, which `pnpm -w check` does not cover but CI does.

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
