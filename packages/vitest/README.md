# @native-dom/vitest

Vitest environment for `native-dom`.

It supports Vitest 5, the latest major.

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

## Layout

Native layout is off by default. Without it, geometry behaves as in jsdom: boxes are
zero-sized, `elementFromPoint` finds nothing and scroll offsets are plain stored numbers.
This keeps tests written against jsdom's geometry passing. To turn it on:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } }
  }
});
```

Geometry then follows Chromium: box sizes and client rects, hit testing, and scrolling with
scroll events, smooth scrolling and scroll snapping. This needs a binding built with the
`layout` feature. `NATIVE_DOM_LAYOUT=1` or `0` turns layout on or off for every window,
overriding the option.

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

## Development

```sh
pnpm --filter @native-dom/vitest build
pnpm --filter @native-dom/vitest typecheck
pnpm --filter @native-dom/vitest test
```
