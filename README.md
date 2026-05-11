# native-dom

`native-dom` is an experimental DOM runtime for frontend tests. It keeps the browser-facing API in TypeScript while moving DOM storage, HTML parsing, serialization, selectors, and several mutation paths into a Rust N-API core.

The goal is practical compatibility with `happy-dom`-style test environments for Vitest, Jest, Testing Library, and framework component tests. It is not a full browser engine.

## Packages

| Package | Purpose |
| --- | --- |
| `@native-dom/native-core` | Rust `DocumentStore` plus N-API bindings for parse/query/serialize/mutation operations. |
| `@native-dom/runtime` | TypeScript DOM facade: `Window`, `Document`, nodes, elements, events, observers, forms, style, storage, and wrappers. |
| `@native-dom/register` | Installs a `native-dom` window and DOM constructors onto `globalThis`, then restores them with `unregister()`. |
| `@native-dom/vitest` | Vitest custom environment backed by `@native-dom/runtime`. |
| `@native-dom/jest-environment` | Jest environment adapter built on `@native-dom/register`. |
| `@native-dom/bench` | Microbenchmarks, real-world repo harnesses, and selected happy-dom compatibility checks. |

## Comparison

`native-dom` sits between happy-dom and jsdom in scope. It targets fast, practical DOM behavior for Node-based frontend tests, with a happy-dom-compatible API surface where that compatibility helps real test suites.

| Runtime | Best Fit | Strengths | Tradeoffs |
| --- | --- | --- | --- |
| `native-dom` | Frontend unit/component tests that need fast parse/query/mutation paths. | Rust-backed storage, parsing, serialization, selectors, indexed lookup, native mutation helpers, stable JS wrapper identity, Vitest/Jest adapters. | Experimental, incomplete browser API coverage, no layout engine, and some APIs are compatibility stubs. |
| `happy-dom` | Broad browser-like test API coverage with a pure JS implementation. | Mature API breadth, simple install story, no native build. | Hot DOM operations can spend more time in JS object graphs for large fixture-heavy tests. |
| `jsdom` | Tests that need deeper web-platform semantics and ecosystem familiarity. | Mature project, broad compatibility, widely used by Jest users. | Heavier runtime and usually slower for parse/query/mutation microbenchmarks. |

The intended migration target is not every jsdom or happy-dom suite. The first-class path is: component tests, Testing Library tests, framework render smoke tests, and repositories where DOM parse/query/mutation cost is visible in test runtime.

## Benchmarks

Benchmarks live in `@native-dom/bench` and compare native-dom against `happy-dom@20.9.0` and `jsdom@29.1.1`.

```sh
pnpm --filter @native-dom/bench bench
pnpm --filter @native-dom/bench bench:json
pnpm --filter @native-dom/bench bench:history
pnpm --filter @native-dom/bench bench:codspeed
```

`bench` and `bench:json` rebuild the native core in release mode before running. `bench:history` appends a machine-local JSONL row to `benchmarks/history/microbench.jsonl`.
`bench:codspeed` runs the Vitest/CodSpeed benchmark suite for native DOM hot paths. Use `bench:codspeed:release` when you want to rebuild the native core in release mode first.

Latest checked-in microbench history row: `fast-attribute-wrapper-paths`, commit `538eb55`, Node `v25.8.1`, `darwin/arm64`, 100 iterations, 20 mutation iterations, 75 React table rows. Times are milliseconds for the whole benchmark case; lower is better.

| Case | native-dom | happy-dom | jsdom | native vs happy-dom |
| --- | ---: | ---: | ---: | ---: |
| Parse + serialize body | 70.70 | 397.30 | 701.87 | 5.6x |
| `querySelectorAll(".item")`, warm | 0.93 | 9.29 | 12.12 | 10.0x |
| `querySelectorAll(".item")`, after class mutation | 2.49 | 27.82 | 16.34 | 11.2x |
| `querySelector("button")` first match | 1.11 | 4.18 | 34.33 | 3.8x |
| `getElementsByClassName()` mixed tokens | 1.22 | 4.65 | 13.02 | 3.8x |
| `matches()` / `closest()` / relation helpers | 4.43 | 7.40 | 51.18 | 1.7x |
| Append 250 `li` nodes | 5.73 | 31.94 | 60.14 | 5.6x |
| Append fragment with 250 `li` nodes | 5.96 | 38.43 | 67.63 | 6.4x |
| `insertAdjacentHTML()` 250 rows | 16.40 | 72.68 | 147.49 | 4.4x |
| `outerHTML` replace 100 times | 19.47 | 46.28 | 104.94 | 2.4x |
| `innerHTML` set | 48.00 | 335.20 | 340.22 | 7.0x |
| `textContent` read, warm | 0.91 | 65.36 | 74.97 | 71.6x |
| `textContent` read after mutation | 1.11 | 6.17 | 7.95 | 5.6x |
| Delegated click dispatch | 3.35 | 7.40 | 15.26 | 2.2x |
| React table render | 58.18 | 81.77 | 86.19 | 1.4x |

Interpret these as directional, not universal. Some cases benefit from native-dom caches while happy-dom and jsdom recompute more eagerly; the post-mutation cases are included to keep those wins honest. Real repository results matter more than a single microbench table, so the bench package also includes a real-world Vitest harness:

```sh
pnpm --filter @native-dom/bench bench:real:list
pnpm --filter @native-dom/bench bench:real
pnpm --filter @native-dom/bench bench:real:extended
```

## Quick Start

```sh
pnpm install
pnpm -w typecheck
pnpm -w test
```

Use the runtime directly:

```ts
import { Window } from "@native-dom/runtime";

const window = new Window("<main id='app'>Hello</main>", "http://localhost:3000");

console.log(window.document.getElementById("app")?.textContent);
```

Install DOM globals manually:

```ts
import { register, unregister } from "@native-dom/register";

const window = register();

try {
  document.body.innerHTML = "<button>Save</button>";
} finally {
  unregister();
}
```

Use the Vitest environment:

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "@native-dom/vitest"
  }
});
```

Use the Jest environment:

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment"
};
```

## Development

Common workspace commands:

```sh
pnpm -w build
pnpm -w typecheck
pnpm -w test
```

Native core commands:

```sh
pnpm --filter @native-dom/native-core build:native:debug
pnpm --filter @native-dom/native-core build:native
pnpm --filter @native-dom/native-core test
```

Benchmark commands:

```sh
pnpm --filter @native-dom/bench bench
pnpm --filter @native-dom/bench bench:json
pnpm --filter @native-dom/bench bench:real:list
pnpm --filter @native-dom/bench bench:real
pnpm --filter @native-dom/bench bench:codspeed
```

## Architecture

- Rust owns node storage, generational node ids, parent/child/sibling links, indexed lookup, HTML parsing through `html5ever`, serialization, selector parsing/matching, and native mutation helpers.
- TypeScript owns the browser object surface: wrappers, prototypes, `instanceof`, events, observers, custom elements, form behavior, style objects, timers, storage, and test-runner integration.
- Wrapper identity is cached by native node id so repeated JS lookups return stable objects.
- Reads that depend on native state go through the native binding; common write paths use direct native operations where compatibility allows.

## Compatibility Scope

The target is frontend test behavior, not full browser behavior. Current scope includes common DOM traversal and mutation APIs, HTML parsing and serialization, selector paths used by frameworks, basic forms, events, MutationObserver, custom elements basics, shadow root basics, storage, timers, and Testing Library smoke coverage.

Known non-goals:

- Layout, paint, or a rendering engine.
- Navigation, iframes, browser process isolation, or a browser security model.
- Resource loading and script execution from parsed markup.
- Full `jsdom` compatibility.
- Full happy-dom `Browser` and page abstractions.

The compatibility checklist lives in `tests/compat/happy-dom/CHECKLIST.md`.

## Native Releases

`@native-dom/native-core` is packaged with `napi-rs`. The root native-core package loads platform-specific optional packages generated under `packages/native-core/npm/*`.

Use `bumpp` to control native-core releases:

```sh
pnpm release:native-core
```

The native-core GitHub Actions workflow runs a lightweight native check on pull requests and `main`. The full macOS, Windows, Linux glibc, and Linux musl matrix runs only for `native-core-v<version>` tags or manual release validation, because those binaries are platform-specific npm optional packages. Publishing is tag-driven with tags named `native-core-v<version>`. The publish job validates that the tag version matches `packages/native-core/package.json`, publishes through npm trusted publishing with GitHub OIDC, and creates or updates the matching GitHub release.

Trusted publishing must be configured on npm for `@native-dom/native-core` and each generated platform package before the first release. See `packages/native-core/README.md` for the exact package list and `npm trust github` commands.

## CI and Performance Monitoring

GitHub Actions workflows:

| Workflow | Purpose |
| --- | --- |
| `CI` | Runs workspace install, Rust format, TypeScript typechecks, tests, and builds on pull requests and `main`. |
| `Native Core` | Runs native-core checks on pull requests and `main`; builds, smoke-tests, packages, and publishes multi-platform `@native-dom/native-core` releases on tags/manual runs. |
| `CodSpeed` | Builds native-core/runtime and runs `@native-dom/bench` CodSpeed benchmarks on pull requests and `main`. |

The CodSpeed suite lives in `packages/bench/src/native-dom.codspeed.bench.ts`. It tracks native-dom-only parse, query, mutation, serialization, text, and event hot paths. Cross-runtime comparison benchmarks, including React table render, remain in `packages/bench/src/microbench.ts`.

## License

MIT.
