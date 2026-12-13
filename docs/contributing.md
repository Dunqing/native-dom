# Contributing

How to build, test, benchmark and release native-dom. Agents also read
[`AGENTS.md`](../AGENTS.md), which has the full gate and the known pitfalls.

## Layout of the repository

| Path                          | What it is                                                                                                                                      |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/native-core`        | Rust crate and N-API binding: node store, parser, serializer, selectors, Stylo, optional layout. Published with 8 platform packages.            |
| `packages/runtime`            | The DOM in TypeScript: `Window`, the DOM classes, events, forms, editing, `./register`.                                                         |
| `packages/vitest`             | Vitest environment, `nativeDom()` plugin, reset setup file, browser mode.                                                                       |
| `packages/vitest-environment` | `vitest-environment-native-dom`, the alias Vitest loads for `environment: "native-dom"`.                                                        |
| `packages/jest-environment`   | Jest environment.                                                                                                                               |
| `packages/bench`              | Private: microbenchmarks, the real-world suite harness, the WPT runner, the consumer smoke test. See [its README](../packages/bench/README.md). |
| `packages/oxlint-plugin`      | Private, unpublished: Oxlint rules for test suites. See [its README](../packages/oxlint-plugin/README.md).                                      |
| `tests/compat`                | happy-dom upstream and WPT classifications and reports.                                                                                         |
| `benchmarks`                  | Real-world budgets, known failures per suite, suite configs, microbenchmark history.                                                            |
| `docs/design`                 | Design decisions, each with its reason. Record a new one there in the commit that makes it.                                                     |

## Setup and checks

The workspace uses pnpm and [Vite+](https://github.com/voidzero-dev/vite-plus) (`vp`),
with Rust stable for the binding. A fresh checkout needs a build before the tests:

```sh
vp install
pnpm -w build
pnpm -w check        # Oxfmt, Oxlint and type checks (rebuilds the debug binding)
pnpm -w docs:links
pnpm -w typecheck
pnpm -w test         # rebuilds the debug binding, then every package's tests
pnpm -w test:consumer
cargo fmt --all -- --check
```

`AGENTS.md` lists the whole gate, including the layout binding and the native-core
checks for changes under `packages/native-core`. Other workspace scripts:

- `pnpm -w fmt` checks formatting only, Markdown included; `pnpm -w fmt:fix` fixes it.
- `pnpm -w docs:links` checks the links between the docs (`scripts/check-docs-links.mjs`):
  relative links, links to `main` on GitHub, and their heading anchors. CI runs it.
- `pnpm -w staged` runs the Vite+ staged fixer on files already staged in git.
- `pnpm -w pack:js:check` and `pnpm -w release:packages:pack` check what the JS
  packages would publish.
- `pnpm -w test:consumer` packs the packages, installs them into a temporary project
  and runs a Vitest, a browser-mode and a Jest test there.
- `pnpm -w test:published -- --version <version> --native-core-version <version>`
  installs the packages published on npm into a temporary project and runs Vitest and
  Jest tests there; it only imports `@native-dom/vitest/browser`, without a browser-mode
  test.

External dependency versions are pnpm catalog entries in `pnpm-workspace.yaml`;
manifests reference them with `catalog:`.

### The native binding

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native     # release
cargo test -p native_dom_native_core
pnpm --filter @native-dom/native-core test:binding
```

The default build, like the published bindings, includes layout (the `layout` Cargo
feature). `--no-default-features --features stylo` builds a binding without it.
`pnpm -w check`, `pnpm -w test` and `pnpm -w build` replace whatever binding is in
`packages/native-core`, so rebuild the one you need before timing or running WPT.

## Compatibility suites

- Web platform tests: `pnpm --filter @native-dom/bench wpt`. See
  [`tests/compat/wpt/README.md`](../tests/compat/wpt/README.md).
- happy-dom's own test suite: `pnpm -w compat:happy-dom:upstream`. See
  [`tests/compat/happy-dom/README.md`](../tests/compat/happy-dom/README.md).
- Real-world suites: `pnpm --filter @native-dom/bench bench:real`. See
  [`packages/bench/README.md`](../packages/bench/README.md).

Where browsers, happy-dom and jsdom disagree, follow Chromium, and label
Chromium-specific behavior ([browser profiles](design/browser-profiles.md)).

## Benchmarks

```sh
pnpm --filter @native-dom/bench bench                     # microbenchmarks vs happy-dom and jsdom
pnpm --filter @native-dom/bench bench:history             # append a run to benchmarks/history/microbench.jsonl
pnpm --filter @native-dom/bench bench:codspeed:release    # the CodSpeed suite
pnpm --filter @native-dom/bench bench:real:list           # the real-world suites
```

Microbenchmarks are directional; the real-world harness decides. Its regression guard
checks a JSON report against the budgets in
[`benchmarks/realworld-baselines.json`](../benchmarks/realworld-baselines.json):

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=nuxt-ui,tanstack-react-query --compare --runs=3 --warmup=1 --json=/tmp/realworld.json
pnpm bench:real:guard -- --report /tmp/realworld.json
```

Runtime hot-path code follows [`docs/design/performance.md`](design/performance.md).

## Releases

All published packages share one version: `@native-dom/native-core` (with its platform
packages), `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom`
and `@native-dom/jest-environment`. `@native-dom/bench` and `@native-dom/oxlint-plugin`
are not released.

```sh
pnpm release:unified:check   # the release gate
pnpm release                 # bump, commit "release: native-dom v<version>", tag, push
```

`pnpm release` uses `bumpp` to update the package manifests and
`packages/native-core/Cargo.toml`, syncs the platform package versions
(`napi version --npm-dir npm`), runs the release gate, commits, and pushes two tags on
that commit: `native-core-v<version>` and `packages-v<version>`. `release:native-core`
and `release:packages` exist for recovery only.

The tags start the release workflows:

- `Native Core` (`native-core-v*`): builds the binding, with layout, for every
  target, smoke-tests it on representative platforms and Node versions, and publishes
  `@native-dom/native-core` and its platform packages.
- `JS Packages` (`packages-v*`): waits until that native-core version is on npm, then
  publishes the runtime, the Vitest package, the alias and the Jest environment, and
  runs the published-package smoke test.

Prerelease versions (`0.0.11-next.1`) publish on the `next` dist-tag. The workflows
don't run their own checks: make sure `CI` passed on the tagged commit first.

Publishing uses npm trusted publishing with GitHub Actions OIDC (Node 24, npm
`^11.5.1`, no npm token). Each published package needs a trusted publisher on npm whose
`--repo` matches its `repository.url`:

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

| Workflow          | Runs on                       | What it does                                                                                                                                                       |
| ----------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CI`              | pull requests, `main`, manual | The gate on Node 22, 24 and 26; native-core tests and clippy with and without layout, the release binding's package tests and pack checks when their paths change. |
| `CodSpeed`        | pull requests, `main`, manual | The CodSpeed benchmark suite.                                                                                                                                      |
| `Native Core`     | `native-core-v*` tags, manual | Build, smoke test and publish of the bindings.                                                                                                                     |
| `JS Packages`     | `packages-v*` tags            | Publish of the JS packages.                                                                                                                                        |
| `Published Smoke` | manual                        | Installs the published packages into a clean project and checks the entry points.                                                                                  |
