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

The native-core GitHub Actions workflow builds and smokes macOS, Windows, Linux glibc, and Linux musl targets. Publishing is tag-driven with tags named `native-core-v<version>`.

## License

MIT.
