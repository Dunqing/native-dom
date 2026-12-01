# native-dom

A DOM runtime for frontend tests, with the hot DOM paths backed by Rust.

`native-dom` is an experiment in keeping the JavaScript-facing API familiar while moving the expensive parts of a test DOM into a native core: node storage, HTML parsing, serialization, selector queries, indexed lookup, and a few high-volume mutation paths.

The target is not "a browser in Node". The target is narrower and more practical: Vitest, Jest, Testing Library, and framework component tests that currently use `happy-dom`, `jsdom`, or Vitest browser mode and spend noticeable time building, querying, or rewriting DOM fixtures. Where those disagree, native-dom does what Chromium does.

Moving a suite over? Start with the [migration guide](docs/migration.md): what changes coming from jsdom, happy-dom, or browser mode, which tests should stay on a real browser, and notes per library.

This repo is still pre-release. The runtime, test-runner adapters, and native core are published for testing; the benchmark harness remains workspace-private.

## Why This Exists

Pure JavaScript DOM implementations are easy to install and easy to debug, but large test suites often hit the same expensive loops over and over:

- parse a fixture or component output
- query by id, class, tag, role, or selector
- append or replace a lot of nodes
- read `textContent`, `innerHTML`, or `outerHTML`
- run framework lifecycle code around the same DOM tree

`native-dom` tries to make those paths cheap without pushing browser object semantics into Rust. Rust owns the compact tree and fast data structures. TypeScript still owns the surface area where JavaScript semantics matter: prototypes, wrapper identity, events, observers, custom elements, forms, timers, and test-runner integration.

## Package Map

| Package                         | What it does                                                                                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@native-dom/vitest`            | The Vitest package: the environment, the `nativeDom()` config plugin (`./config`), and browser mode in Node without a browser (`./browser`).                                 |
| `vitest-environment-native-dom` | Vitest package-name alias of `@native-dom/vitest`'s environment. Install it to configure `environment: "native-dom"`.                                                        |
| `@native-dom/jest-environment`  | Jest environment.                                                                                                                                                            |
| `@native-dom/runtime`           | DOM-facing `Window`, `Document`, `Node`, `Element`, events, observers, forms, storage, and wrapper cache; `./register` installs a window's globals on `globalThis` and back. |
| `@native-dom/native-core`       | Internal: Rust `DocumentStore` and N-API bindings for parse, query, serialize, traversal, and native mutation helpers, loaded by the runtime.                                |
| `@native-dom/cli`               | Private, not published: `native-dom compare`, run from a checkout.                                                                                                           |
| `@native-dom/bench`             | Private workspace package for microbenchmarks, selected happy-dom compatibility checks, Testing Library smoke tests, and real-world repo harnesses.                          |

The public API and what each entry point exports are recorded in [`docs/design/public-api.md`](docs/design/public-api.md).

## Getting Started

For repo development:

```sh
vp install
pnpm -w check
pnpm -w typecheck
pnpm -w test
pnpm -w build
pnpm -w test:consumer
```

The workspace uses [Vite+](https://github.com/voidzero-dev/vite-plus) as the JavaScript toolchain entry point:

- `vp check` runs Oxfmt, Oxlint, and type checking from the shared `vite.config.ts`.
- `vp run -r <script>` runs package scripts through Vite Task.
- `vp test` runs the Vite+ bundled Vitest command.
- `vp pack` builds the JS packages, generates declaration files, and runs a no-write packaging check before npm pack dry runs.
- `pnpm -w staged` runs the configured Vite+ staged fixer for files already staged in git.
- `pnpm -w test:consumer` packs the local Vitest environment packages, installs them into a temporary project, and verifies `environment: "native-dom"` without a bridge file.
- `pnpm -w test:published -- --version <version> --native-core-version <version>` installs the published npm packages into an isolated temp project and checks the runtime, register, Vitest, and Jest entrypoints.

External dependency versions are centralized with pnpm catalogs in `pnpm-workspace.yaml`; package manifests should reference shared versions with `catalog:` instead of hard-coding duplicate ranges.

Useful native-core commands:

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native
pnpm --filter @native-dom/native-core test
pnpm --filter @native-dom/native-core test:binding
```

CI runs on Node 22, 24 and 26 with Rust stable. The published packages support Vitest 5's Node range, `^22.12.0 || ^24.0.0 || >=26.0.0`.

## Using the Runtime

Use the runtime directly when you want an isolated DOM:

```ts
import { Window } from "@native-dom/runtime";

const window = new Window("<main id='app'>Hello</main>", "http://localhost:3000");
const app = window.document.getElementById("app");

console.log(app?.textContent);
```

The runtime compiles its bundle with a V8 code cache, kept in `node_modules/.cache/native-dom/` (or a private directory under the system temporary directory), so each new test worker skips most of compiling it. Only native-dom's own code is cached; your modules are not. Stack traces name `@native-dom/runtime/dist/index.script.js`; Vitest maps them to the sources. See [Code caching](docs/design/performance.md#code-caching).

Install globals when a test expects `window`, `document`, `HTMLElement`, and friends:

```ts
import { register, unregister } from "@native-dom/runtime/register";

register();

try {
  document.body.innerHTML = "<button>Save</button>";
} finally {
  unregister();
}
```

Vitest:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom"
  }
});
```

Install `vitest-environment-native-dom` for that config. Vitest loads custom environments through `vitest-environment-${name}` package names, so the scoped `@native-dom/vitest` package remains the implementation module rather than the config string.

Vitest starts a fresh worker for each test file, and each starts with a 1 MB young generation, so most of its garbage collection is scavenges of module-loading data that survives anyway. The `nativeDom()` plugin gives the workers a larger young generation from the start (`--min-semi-space-size=32 --max-semi-space-size=64`):

```ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: {
    environment: "native-dom"
  }
});
```

On Nuxt UI's suite this cuts garbage collection by about 32% and wall time by about 3%; on Ariakit's, GC by 13-18% and wall time by up to 5%. Workers use up to about 100 MB more memory at peak. Your own `test.execArgv` values for either flag win, and `nativeDom({ youngGeneration: false })` turns it off. Vitest gives an environment no say over how its workers start, so this takes the plugin; the flags can't go in `NODE_OPTIONS`, which refuses `--min-semi-space-size`. See the [`@native-dom/vitest` README](packages/vitest/README.md#young-generation) for the pools it covers.

Jest:

```js
export default {
  testEnvironment: "@native-dom/jest-environment"
};
```

## Compatibility

Behavior follows Chromium ([`docs/design/defaults.md`](docs/design/defaults.md)): where Chromium, happy-dom, and jsdom disagree, native-dom does what Chromium does, and Chromium-specific choices are labeled so another browser profile can be added later. It is not a full browser: what needs pixels, a network, or navigation is out of scope.

Covered or partially covered today:

- common DOM traversal and mutation APIs
- HTML document and fragment parsing
- `innerHTML`, `outerHTML`, and `textContent`
- selector queries, `matches()`, `closest()`, id/class/tag lookup
- events, delegated event dispatch, and basic observer behavior
- basic forms, style objects, storage, timers, custom elements, and shadow root support
- Testing Library smoke coverage
- opt-in layout (`environmentOptions: { nativeDom: { layout: true } }`; published bindings
  include it): Chromium-like geometry, hit testing and scrolling
- Vitest browser-mode suites through `@native-dom/vitest/browser`, with layout always on

Intentionally out of scope for now:

- paint and rendering
- navigation, iframes, process isolation, and browser security behavior
- loading and executing scripts from parsed markup
- full jsdom compatibility
- happy-dom's `Browser` and page abstractions

The detailed compatibility checklist lives in [`tests/compat/happy-dom/CHECKLIST.md`](tests/compat/happy-dom/CHECKLIST.md). The selected compatibility tests compare native-dom behavior with the installed `happy-dom@20.9.0` package where that is useful.

## How It Compares

| Runtime      | Good fit                                                                    | Tradeoff                                                                  |
| ------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `native-dom` | Test suites where parse, query, serialization, or mutation cost is visible. | Native package complexity, incomplete API surface, still experimental.    |
| `happy-dom`  | Broad browser-like API coverage with a pure JS install story.               | Hot DOM operations can be slower on large fixture-heavy tests.            |
| `jsdom`      | Suites that need mature web-platform semantics and ecosystem familiarity.   | Heavier runtime and usually slower for parse/query/mutation microbenches. |

The practical migration path is not "replace every jsdom use". Start with component tests, Testing Library tests, and suites already using happy-dom.

Coming from jsdom, two style differences show up most, both of which follow Chromium: `getComputedStyle()` of a detached element is empty, and inline styles serialize as Chromium does, so snapshots may need updating. The [migration guide](docs/migration.md) lists these and the other differences real suites hit, with the fix for each.

## Measured Numbers

Measured on this project's harness (4-vCPU Linux container, Node 22, release binding), each at the commit named. They describe these suites on that machine, not every workload.

- WPT: the full manifest (2,631 files) passes 99,309 of 106,580 subtests (93.2%) at `765194e` plus the radio insertion fix, with this classification, without layout. Two generated folders, `dom/ranges` and `selection`, hold 74,632 of those subtests; without them native-dom passes 25,160 of 31,948 (78.7%). 1,168 files pass whole. The run reports 0 unexpected failures, which means every failure is classified, not that there are none: 4,728 are known native-dom gaps and 2,543 are put down to navigation, layout or the harness ([`tests/compat/wpt/README.md`](tests/compat/wpt/README.md)).
- Own cost, which is Vitest's environment setup plus the CPU the DOM library spends itself (`packages/bench/README.md`, "Own cost"), against happy-dom on the same run: Nuxt UI 20.52 s vs 49.66 s (2.42x lower) and TanStack React Query 1.93 s vs 6.37 s (3.29x), Solid Query 0.97 s vs 3.31 s (3.42x), at `1eb1fe0`; VueUse 4.0-4.2x lower at `5c25d1b`. The target is 4x (`docs/design/defaults.md`, "Performance targets").
- Browser mode, through native-dom's browser-mode plugin (now `@native-dom/vitest/browser`) against Playwright's Chromium in the same rounds, at `25fac1a`: native-dom runs Vuetify 0.99-1.10x and bits-ui 1.39-1.40x as fast as Chromium; peak memory (whole process tree PSS) Vuetify 1220-1297 MB vs 2091 MB, bits-ui 1317-1344 MB vs 2142 MB. The target is 1.5x.
- Memory in jsdom-style suites, peak PSS at `b2652fa`: TanStack React Query 713 MB (happy-dom 686, jsdom 798), VueUse 640 MB (happy-dom 647, jsdom 767). Sheets with the same text share one parse since `e5600b8`: 2.4 MB instead of 7.1 MB of Rust memory per extra window loading Vuetify's CSS.

## Benchmarks

Run the local microbenchmarks:

```sh
pnpm --filter @native-dom/bench bench
pnpm --filter @native-dom/bench bench:json
pnpm --filter @native-dom/bench bench:history
```

Run CodSpeed's Vitest benchmark suite:

```sh
pnpm --filter @native-dom/bench bench:codspeed:release
```

Run the real-world harness:

```sh
pnpm --filter @native-dom/bench bench:real:list
pnpm --filter @native-dom/bench bench:real
pnpm --filter @native-dom/bench bench:real:extended
```

The real-world commands rebuild the native debug binding plus the runtime and Vitest environment packages before running. Use `bench:real:raw` only when iterating on the harness itself and you intentionally want to skip rebuilding package artifacts.

Guard real-world performance against the checked-in budgets:

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=nuxt-ui,tanstack-react-query --compare --runs=3 --warmup=1 --json > /tmp/native-dom-realworld.json
pnpm bench:real:guard -- --report /tmp/native-dom-realworld.json
```

The budgets live in [`benchmarks/realworld-baselines.json`](benchmarks/realworld-baselines.json). The guard accepts the mixed stdout produced by the harness, extracts the final JSON report, and checks native wall-clock medians plus any configured happy-dom ratio budget.

The checked-in benchmark history is in [`benchmarks/history/microbench.jsonl`](benchmarks/history/microbench.jsonl). The current snapshot below is from the Rust-backed event-path and candidate-scan optimization run on Node `v24.15.0`, `darwin/arm64`, 100 iterations, 20 mutation iterations, and 75 React table rows. Times are milliseconds for the whole benchmark case; lower is better.

| Case                                              | native-dom | happy-dom |  jsdom | native vs happy-dom |
| ------------------------------------------------- | ---------: | --------: | -----: | ------------------: |
| Parse + serialize body                            |      68.97 |    394.86 | 567.92 |                5.7x |
| `querySelectorAll(".item")`, warm                 |       1.46 |      4.37 |  12.15 |                3.0x |
| `querySelectorAll(".item")`, after class mutation |       2.92 |     28.46 |  16.41 |                9.7x |
| `getElementsByClassName()` mixed tokens           |       1.75 |      7.01 |  13.50 |                4.0x |
| Append 250 `li` nodes                             |      13.75 |     28.69 |  62.80 |                2.1x |
| `insertAdjacentHTML()` 250 rows                   |      25.65 |     72.56 | 139.95 |                2.8x |
| `innerHTML` set                                   |      58.13 |    386.94 | 353.64 |                6.7x |
| `textContent` read after mutation                 |       1.52 |      8.04 |   8.17 |                5.3x |
| Delegated click dispatch                          |       7.71 |      9.14 |  13.56 |                1.2x |
| React table render                                |      69.59 |     88.26 |  89.31 |                1.3x |

Benchmark notes:

- These numbers are directional. They are not a promise about every workload.
- Some warm-read cases benefit from native-dom caches. The post-mutation rows are included to check that cache invalidation is doing real work.
- Real repository results matter more than a microbench table. The real-world harness exists for that reason.

## Architecture

The split is deliberate:

- Rust owns the compact DOM tree: generational node ids, arena storage, parent/child/sibling links, text, comments, fragments, attributes, indexes, parser output, serializer output, and selector matching.
- Rust also owns style: [Stylo](https://github.com/servo/stylo), Servo's style engine, computes `getComputedStyle` and parses and serializes CSSOM declarations and stylesheets, patched to match Chromium. [`docs/design/stylo-servo-gaps.md`](docs/design/stylo-servo-gaps.md) lists what Stylo's Servo build does not support.
- TypeScript owns browser-facing behavior: wrappers, prototypes, `instanceof`, events, observers, custom elements, forms, the CSSOM objects, timers, storage, and test-runner integration.
- Wrapper identity is cached by native node id, so repeated JS lookups return stable objects.
- Reads that depend on native state go through the binding. Common write paths call native helpers when compatibility allows it.

This keeps APIs with lots of callbacks and JavaScript object semantics in TypeScript, where they are easier to make compatible, while using Rust where memory layout and indexed traversal matter.

## Release Model

`@native-dom/native-core` is packaged with `napi-rs`. The root native package loads platform-specific optional packages generated under `packages/native-core/npm/*`.

Published packages use a unified version stream. The normal release command is:

```sh
pnpm release
```

That wrapper uses `bumpp` to update all published package manifests plus `packages/native-core/Cargo.toml`, runs the native version sync, runs the release checks, commits as `release: native-dom v<version>`, and creates two tags on the same commit:

- `native-core-v<version>`
- `packages-v<version>`

The versioned packages are:

- `@native-dom/native-core`
- `@native-dom/runtime`
- `@native-dom/vitest`
- `vitest-environment-native-dom`
- `@native-dom/jest-environment`

It intentionally does not release `@native-dom/bench` or `@native-dom/cli`.

Before cutting a release, run the same local gate used by `bumpp`:

```sh
pnpm release:unified:check
```

That command runs native-core version sync, static checks, typechecks, tests, builds, Vite+ pack checks, the local consumer smoke, npm pack dry runs for every published JS package, and a native-core pack dry run. To cut the next release, run `pnpm release`, choose the next version in the prompt, and let the wrapper push both release tags.

The `Native Core` GitHub Actions workflow has two modes:

- Pull requests and `main`: run a lightweight native check.
- `native-core-v<version>` tags or manual dispatch: build and smoke-test macOS, Windows, Linux glibc, and Linux musl artifacts.

The `JS Packages` workflow checks and packs the JS-facing packages on relevant changes. `packages-v<version>` tags wait for `@native-dom/native-core@<version>` to be visible on npm, then publish the JS packages in dependency order: runtime, register, Vitest environment, then Jest environment.

After publishing, the workflow waits for npm registry propagation and runs the published-package smoke test against the exact tag version. The same check is also available from the `Published Smoke` workflow in GitHub Actions for manual npm-registry validation.

The separate `release:native-core` and `release:packages` scripts remain for recovery work, but normal releases should use `pnpm release` so the published package versions stay aligned. The full native matrix only runs for release validation because Node native binaries are OS, CPU, and libc specific. Publishing uses npm trusted publishing with GitHub OIDC. The npm trusted publisher setup commands for native-core are documented in [`packages/native-core/README.md`](packages/native-core/README.md). JS package trusted publishing is configured against `.github/workflows/packages.yml`.

## CI

| Workflow          | What it checks                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `CI`              | Workspace install, Rust format, TypeScript typecheck, tests, and build.                             |
| `Native Core`     | Native-core check on PRs/main; full platform release matrix on tags/manual runs.                    |
| `CodSpeed`        | Builds native-core/runtime and runs the CodSpeed benchmark suite.                                   |
| `Published Smoke` | Manually installs published npm packages into a clean temp project and verifies public entrypoints. |

Keep `main` green before cutting a release tag.

## Working On The Project

A few rules make changes easier to review:

- Keep compatibility changes covered by runtime or bench tests.
- Update `tests/compat/happy-dom/CHECKLIST.md` when a compatibility gap is closed or deliberately deferred.
- Add Rust tests for native tree, parser, serializer, selector, and mutation behavior.
- Prefer Rust for compact data operations and TypeScript for JS object semantics.
- Treat benchmark wins skeptically until the post-mutation and real-world cases still look good.

## License

MIT.
