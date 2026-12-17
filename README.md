# native-dom

native-dom is a DOM for Vitest and Jest.

jsdom and happy-dom approximate a browser. They resolve only part of CSS, give every element a 0×0 box, and differ from Chromium in events, focus and selection. Tests can pass there and fail in Chromium, or need mocks for `getComputedStyle()`, `getBoundingClientRect()` and `matchMedia()`. Vitest browser mode runs tests in Chromium instead, and pays for starting a browser and its memory.

native-dom gives tests a browser without the browser. Tests run in Node's V8. Stylo, the style engine Firefox and Servo use, computes styles with Chromium's defaults. DOM behavior follows Chromium, and layout is opt-in. Its DOM work costs a fraction of jsdom's and happy-dom's, and no browser starts. When Vitest picks the worker count, native-dom fits it to the machine's cores and memory: 3 workers on a 4-CPU, 16 GiB runner and 12 on a 16-core, 64 GiB M4 Max.

It replaces jsdom or happy-dom, with [differences to check when you switch](docs/migration.md), and runs [Vitest browser-mode tests](#browser-mode-tests-replacing-chromium) in Node.

Requires Vitest 5 or Jest 30 and Node `^22.12.0 || ^24.0.0 || >=26.0.0`. Prebuilt bindings cover macOS, Windows and Linux (glibc and musl) on x64 and arm64.

[Why native-dom](docs/why-native-dom.md) · [Compare Vitest setups](docs/why-native-dom.md#how-the-vitest-setups-compare) · [Quick start](#quick-start) · [Real projects](#tested-on-real-projects) · [Results](#results) · [Limitations](#what-isnt-supported) · [Documentation](#documentation)

## Tested on real projects

[monitor-native-dom](https://github.com/Dunqing/monitor-native-dom) runs the test suites of 26 open-source projects, including Directus, Element Web, Lexical, Mantine, Mattermost, MUI and n8n, on native-dom's `main` every 6 hours. Once a day it times them against happy-dom, jsdom and Chromium. In its latest published run (run 49610150164, native-dom `c379cb5`), 212,539 tests passed across 21 Node suites and 16,798 across 6 browser-mode projects. Each failing test is listed with a reason in the [known failures](https://github.com/Dunqing/monitor-native-dom/tree/main/benchmarks/realworld-known-failures). Most are tests that expect jsdom's or happy-dom's output where native-dom matches Chromium, such as style serialization and `window.location`. The [dashboard](https://monitor-native-dom.void.app/) shows each run. <!-- refresh: monitor results.json, latest run -->

## Results

- **Closer to Chromium.** native-dom passes 87.9% of 126,684 [web-platform subtests](docs/compatibility.md#web-platform-tests), and every failure has a recorded reason (`6e686c6`). In the last comparison of the three DOMs, it passed 88.3%, jsdom 79.9% and happy-dom 11.0%. [Stylo](docs/compatibility.md#css) computes styles: for `width: calc(100px - 1rem)`, `getComputedStyle()` returns `84px` in Chromium and native-dom, and `calc(100px - 16px)` in happy-dom 21. <!-- refresh: compatibility.md, WPT on main -->
- **Less time in the DOM.** Environment setup plus DOM work cost a median 2.6× as much in happy-dom and 5.6× in jsdom, across 13 suites each (run 49610150164, `c379cb5`). happy-dom's was lower on Lexical. Setting up a test file takes about 75 ms, against about 316 ms in happy-dom and 898 ms in jsdom (`38230ac`). <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- **Shorter runs.** End to end, happy-dom took a median 1.19× as long as native-dom across 16 suites, and jsdom 1.52× across 15 (run 49610150164, `c379cb5`). happy-dom finished Lexical sooner, and Svelte and React Hook Form in about the same time. <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- **Less memory.** On each project's own pool, native-dom's peak memory was a median 5% below happy-dom's and 15% below jsdom's (run 49610150164, `c379cb5`). It was higher on Lexical against both, on tldraw editor against happy-dom and on Svelte against jsdom. <!-- refresh: benchmarks.md, monitor run 49610150164 --> Supabase Studio's 3,107 tests peaked at 1,456 MB, against 2,033 MB on jsdom (`0f0b83f`). Between files, the default `realmPool()` runs a full garbage collection while the heap is small. On Umbraco.UI and VueUse that cut peak memory 15-34% for up to 3% more wall time, a trade made on purpose ([numbers](docs/design/realm-mode.md#effect-of-the-hints)). `realmPool()` itself trades memory for speed: against the project's own pool it was a median 1.47× faster and used 1.62× the peak memory.
- **One-line switch.** Add the `nativeDom()` plugin in Vitest 5 or set `testEnvironment` in Jest 30. Prebuilt bindings install for macOS, Windows and Linux. The [migration guide](docs/migration.md) lists the differences. In realm mode, [warnings](docs/diagnostics.md#realms-that-stay-alive) name files that leave listeners or patches on the worker.
- **Browser mode without a browser.** On four projects' browser tests, native-dom used 3-74% less peak memory than Chromium with either pool (run 49610150164, `c379cb5`). On Preact's 1,486 tests, managed forks took 5.23 s at 1,066 MB, isolated threads 9.27 s at 672 MB, and Chromium 6.29 s at 1,095 MB. Managed forks were 2% slower than Chromium on Umbraco.UI. [All four projects](docs/benchmarks.md#browser-mode-vs-chromium). <!-- refresh: benchmarks.md, monitor run 49610150164 -->

See [why native-dom](docs/why-native-dom.md) for the details and [benchmarks](docs/benchmarks.md) for how each figure was measured.

## Install

```sh
pnpm add -D @native-dom/vitest vitest-environment-native-dom  # Vitest
pnpm add -D @native-dom/jest-environment                     # Jest
pnpm add -D @native-dom/vitest @vitest/browser-playwright    # Vitest browser mode
```

On 0.0.x, `^0.0.12` matches only 0.0.12, so a release-age gate such as Yarn's `npmMinimalAgeGate` leaves no version to install while the newest release is inside its window. Pin the previous release or [exempt the packages](docs/getting-started.md#install).

## Quick start

### Vitest

Pick the plugin for the tests you're moving:

| Your tests run on   | Use                  | From                         |
| ------------------- | -------------------- | ---------------------------- |
| jsdom or happy-dom  | `nativeDom()`        | `@native-dom/vitest/config`  |
| Vitest browser mode | `nativeDomBrowser()` | `@native-dom/vitest/browser` |

#### Unit tests (replacing jsdom or happy-dom)

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()]
});
```

The plugin sets `environment: "native-dom"` when the config names no environment. An environment you set in the config, a project or a `@vitest-environment` comment wins. Boxes have zero size unless you set [`layout: true`](docs/getting-started.md#layout).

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

#### Browser-mode tests (replacing Chromium)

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

The plugin runs tests in Node with layout on. Skip `playwright install`. [Keep screenshot tests on Chromium](docs/migration.md#tests-that-stay-on-a-real-browser) in the same config.

#### Worker pool (both plugins)

When the config sets no pool, both plugins run files in [`realmPool()`](docs/getting-started.md#realm-mode). It reuses worker processes and gives each DOM test file a fresh JavaScript context; files in one worker share process state. The trade-off is memory. Against happy-dom on each project's own pool, `realmPool()` ran TanStack React Query, Solid Query and Radix UI 1.60-1.91× faster (monitor run 49684497892, `6e686c6`). Against native-dom on the project's pool, VueUse went from 23.0 s to 8.1 s and peak memory was a median 1.62× higher across 14 suites ([benchmarks](docs/benchmarks.md#node-mode-real-world-suites)). If CI runs short of memory, or a suite needs Vitest's usual isolation, set `test.pool: "forks"`.

[Realm mode](docs/getting-started.md#realm-mode) lists the caveats: leftover-state warnings, files marked `@vitest-environment happy-dom` or `jsdom`, and [`require(esm)` on Node < 24.9](docs/migration.md#commonjs-packages-that-require-an-es-module). To turn off the realm warnings (`NATIVE_DOM_REALM_LEAK`, `_LEFTOVER`, `_ENVIRONMENT` and `_DOCBLOCK`), pass `nativeDom({ suppressRealmWarnings: true })` or `nativeDomBrowser({ suppressRealmWarnings: true })`. To turn off one, set `NODE_OPTIONS=--disable-warning=<code>` ([codes](docs/diagnostics.md#realms-that-stay-alive)).

#### Without a plugin

`environment: "native-dom"` alone also works, with Vitest's default pool (`forks`) and none of the plugin's worker settings.

### Jest

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment"
};
```

Jest's global is the window, as with `jest-environment-jsdom`, so `jest.useFakeTimers()` and `jest.spyOn(window, …)` reach the DOM globals.

## What isn't supported

native-dom doesn't paint, play media, load other pages or scripts, or run workers. Text sizes come from built-in font metrics, close to Chromium's but not exact, and layout is off by default. Keep tests that need those on a real browser. Canvas 2D draws through the optional `@napi-rs/canvas` package; WebGL and screenshots need a browser.

The [coverage table](docs/compatibility.md#coverage) gives each area's status: Chromium behavior, unsupported by design, or a known gap.

It isn't faster on every suite: happy-dom finished Lexical sooner, and Svelte and React Hook Form in about the same time.

The plain environments leave scripts inert by default. In [Vitest browser mode](packages/vitest/README.md#browser-mode), connecting an inline classic script created with `document.createElement("script")` runs it with the Node worker's privileges. **Only insert trusted code.**

See [Compatibility](docs/compatibility.md) for differences from Chromium 158, web-platform-test results and [CSS support](docs/compatibility.md#css). Thrown errors for unsupported calls are in [Errors for unsupported APIs](docs/migration.md#errors-for-unsupported-apis).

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
