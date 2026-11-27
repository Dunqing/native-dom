# @native-dom/vitest

Vitest environment for `native-dom`.

It supports Vitest 4 and 5.

This package creates a `Window` from `@native-dom/runtime`, copies compatible host globals such as `fetch`, `Blob`, `URL`, and typed arrays into the window when needed, then uses Vitest's `populateGlobal()` helper to install browser globals for each test environment.

## Usage

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom"
  }
});
```

Install `vitest-environment-native-dom` for the config above. Vitest resolves custom environments by package name, so `environment: "native-dom"` loads `vitest-environment-native-dom`, which re-exports this package.

For CLI experiments you can also point Vitest at the built environment file:

```sh
pnpm exec vitest run --environment ./node_modules/@native-dom/vitest/dist/index.js
```

## Profiling

Set `NATIVE_DOM_VITEST_PROFILE=1` to emit setup and teardown timing records to stderr:

```sh
NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run
```

The benchmark harness parses these records to track environment overhead in real-world suites.

## Compatibility Switches

Set `NATIVE_DOM_VITEST_DISABLE_MATCH_MEDIA=1` when a suite installs its own
`matchMedia` mock only if the API is missing. This keeps those suites on their
existing mock path while still using native-dom for the rest of the environment.

Set `NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER=1` when a suite was written
against jsdom, which has no `ResizeObserver`, and relies on its absence. Browsers
deliver an initial observation for every observed element, so code that measures
on that callback sees native-dom's unlaid-out 0x0 boxes, for example picking a
phone layout. The switch removes `ResizeObserver`, `ResizeObserverEntry`, and
`ResizeObserverSize` from the environment so `"ResizeObserver" in window` is false.

## Legacy Entry

`src/legacy.ts` exports the same environment with `transformMode: "web"` for older Vitest suites that still depend on the legacy environment shape. Vitest 5 prints a deprecation warning for `transformMode`; use the default entry where you can.

## Development

```sh
pnpm --filter @native-dom/vitest build
pnpm --filter @native-dom/vitest typecheck
pnpm --filter @native-dom/vitest test
```
