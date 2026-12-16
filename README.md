# native-dom

native-dom is a DOM for Vitest and Jest. A Rust binding holds the tree, matches selectors, computes styles and lays out boxes. It replaces jsdom or happy-dom, with [some differences to check when you switch](docs/migration.md), and runs [Vitest browser-mode tests](#vitest-browser-mode) in Node without launching a browser.

Requires Vitest 5 or Jest 30 and Node `^22.12.0 || ^24.0.0 || >=26.0.0`. Prebuilt bindings cover macOS, Windows and Linux (glibc and musl) on x64 and arm64.

[Why native-dom](docs/why-native-dom.md) · [Compare Vitest setups](docs/why-native-dom.md#how-the-vitest-setups-compare) · [Quick start](#quick-start) · [Results](#results) · [Limitations](#what-isnt-supported) · [Documentation](#documentation)

## Results

- **Faster test runs.** On 12 real-world suites each, happy-dom took a median 1.25× as long as native-dom and jsdom 1.59× as long, with the same worker settings (daily run on 2026-12-15, native-dom `a3a93b0`, Node 26). <!-- refresh: benchmarks.md, monitor run 49435621420 -->
- **Less time in the DOM.** Environment setup plus DOM work cost 1.67-5.34× as much in happy-dom and 1.99-12.17× in jsdom (full run at `eba6ce61c`). Setting up a test file takes about 75 ms, against about 316 ms for happy-dom and 898 ms for jsdom (`38230ac`). <!-- refresh: benchmarks.md, monitor run 49318076056 -->
- **Less memory on a large suite.** Supabase Studio's 3,107 tests took 399 s and peaked at 1,456 MB, against 651 s and 2,033 MB on jsdom (`0f0b83f`).
- **Browser-mode tests in Node.** On four projects' browser tests, `realmPool()` finished sooner than Chromium on all four. It used less memory than Chromium on two and more on the other two. Isolated threads used less memory than Chromium on all four but were slower on three. See the [table](docs/benchmarks.md#browser-mode-vs-chromium). <!-- refresh: benchmarks.md, monitor runs 49318076056 and 49333323119 -->
- **Closer to Chromium.** native-dom passes 87.7% of 126,684 web-platform subtests, and every failure is classified (`2ea2d75`). In the last comparison of the three DOMs it passed 88.3%, against 79.9% for jsdom and 11.0% for happy-dom. [Stylo](docs/compatibility.md#css) computes styles, so `getComputedStyle()` returns `84px` for `calc(100px - 1rem)`. <!-- refresh: compatibility.md, WPT on main -->
- **Layout when you ask for it.** Set [`layout: true`](docs/getting-started.md#layout) for box sizes, hit testing and scrolling. Vitest and Jest fake timers drive CSS transitions and animations.

happy-dom finished Ariakit, Lexical and Svelte sooner or in about the same time. Worker reuse with `realmPool()` cut wall time in all 10 Vitest suites with valid runs on both pools and raised peak memory in 9. The [benchmark dashboard](https://monitor-native-dom.void.app/) shows every daily run of [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom) against happy-dom, jsdom and Chromium. <!-- refresh: benchmarks.md, monitor run 49435621420 -->

## Install

```sh
pnpm add -D @native-dom/vitest vitest-environment-native-dom  # Vitest
pnpm add -D @native-dom/jest-environment                     # Jest
pnpm add -D @native-dom/vitest @vitest/browser-playwright    # Vitest browser mode
```

## Quick start

### Vitest

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom"
  }
});
```

With a linear 200 ms fade, the opacity should be `0.5` after 100 ms. The two style reads establish the initial value and start the transition.

```ts
// fade.test.ts
import { expect, test, vi } from "vitest";

test("a notice fades out over 200 ms", () => {
  vi.useFakeTimers();
  try {
    document.body.innerHTML =
      '<div style="opacity: 1; transition: opacity 200ms linear">Saved</div>';
    const notice = document.querySelector("div")!;
    const style = getComputedStyle(notice);
    expect(style.opacity).toBe("1");

    notice.style.opacity = "0";
    expect(style.opacity).toBe("1");
    vi.advanceTimersByTime(100);
    expect(style.opacity).toBe("0.5");
  } finally {
    vi.useRealTimers();
  }
});
```

```sh
pnpm exec vitest run
```

Vitest keeps its default pool unless you add the [`nativeDom()` plugin](packages/vitest/README.md) or set `test.pool`.

### Jest

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment"
};
```

Jest's global is the window, as with `jest-environment-jsdom`, so `jest.useFakeTimers()` and `jest.spyOn(window, …)` reach the DOM globals.

### Vitest browser mode

Add `nativeDomBrowser()` to your browser project. The existing `browser` config, `page`, `userEvent`, locators and `expect.element` still work.

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    browser: { enabled: true, provider: playwright(), instances: [{ browser: "chromium" }] }
  }
});
```

The plugin runs tests in Node with layout on. You can skip `playwright install`. [Keep screenshot tests on Chromium](docs/migration.md#tests-that-stay-on-a-real-browser) in the same config.

### Layout and realm mode

In plain Vitest and Jest tests, boxes have zero dimensions by default, as in jsdom. Set [`layout: true`](docs/getting-started.md#layout) for geometry, hit testing and scrolling.

Both Vitest plugins default to [`realmPool()`](docs/getting-started.md#realm-mode). Each DOM test file gets a fresh JavaScript context, but files in one worker share process state. Set `pool: "forks"` for Vitest's usual isolation.

## What isn't supported

native-dom doesn't paint pages, play media or navigate to another document. Changing the URL leaves the current document in place. See [Errors for unsupported APIs](docs/migration.md#errors-for-unsupported-apis).

External scripts never load. The plain environments leave scripts inert by default. In [Vitest browser mode](packages/vitest/README.md#browser-mode), connecting an inline classic script created with `document.createElement("script")` runs it with the Node worker's privileges. **Only insert trusted code.**

See [Compatibility](docs/compatibility.md) for differences from Chromium 158, web-platform-test results and [CSS support](docs/compatibility.md#css).

## How it works

The [TypeScript runtime](packages/runtime/README.md) exposes the DOM and handles events, forms, editing and timers. The [Rust binding](packages/native-core/README.md) stores the tree, parses HTML, matches selectors, computes styles with Stylo and lays out boxes with Taffy. See [Architecture](docs/design/architecture.md).

## Documentation

- [Getting started](docs/getting-started.md) · [Options and environment variables](docs/options.md) · [Migration guide](docs/migration.md)
- [Vitest](packages/vitest/README.md) · [Vitest environment alias](packages/vitest-environment/README.md) · [Jest](packages/jest-environment/README.md) · [Standalone runtime](packages/runtime/README.md)
- [Compatibility](docs/compatibility.md) · [Benchmarks](docs/benchmarks.md) · [Benchmark dashboard](https://monitor-native-dom.void.app/) · [Performance tuning](docs/diagnostics.md#performance-tuning) · [Diagnosing performance and memory regressions](docs/diagnostics.md)
- [Design](docs/design/README.md) · [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md)
- [Setup and migration for coding agents](docs/agents.md) · [llms.txt](llms.txt)

## License

MIT. The native-core binding links MPL-2.0 crates (Stylo and others): see [`NOTICE`](NOTICE) and [`THIRD-PARTY-NOTICES.txt`](packages/native-core/THIRD-PARTY-NOTICES.txt).
