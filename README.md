# native-dom

A DOM for Vitest and Jest tests, with the tree, parser, selectors and styles in Rust.
It replaces jsdom or happy-dom as the test environment, and it can run Vitest
browser-mode tests in Node without starting a browser. Where browsers, jsdom and
happy-dom disagree, native-dom does what Chromium does.

native-dom is pre-release. Supported: Vitest 5 and Jest 30, on Node
`^22.12.0 || ^24.0.0 || >=26.0.0`, with prebuilt bindings for macOS, Windows and Linux
(glibc and musl, x64 and arm64).

- [Getting started](#getting-started)
- [Usage](#usage)
- [Benchmarks](#benchmarks)
- [What isn't supported](#what-isnt-supported)
- [How it works](#how-it-works)
- [Documentation](#documentation)

## Getting started

Install the Vitest package and the environment alias. Until 0.0.11 is released, the
current version is on the `next` tag:

```sh
pnpm add -D @native-dom/vitest@next vitest-environment-native-dom@next
```

Set the environment in `vitest.config.ts`. The `nativeDom()` plugin is optional; it
starts Vitest's workers with a larger young generation, which cuts garbage collection
([details](packages/vitest/README.md#young-generation)):

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: {
    environment: "native-dom"
  }
});
```

Write a test against the globals, as you would under jsdom:

```ts
// src/button.test.ts
import { expect, test } from "vitest";

test("a click runs the listener", () => {
  document.body.innerHTML = `<button type="button">Save</button>`;
  const button = document.querySelector("button")!;
  let clicks = 0;
  button.addEventListener("click", () => clicks++);

  button.click();

  expect(clicks).toBe(1);
  expect(getComputedStyle(button).display).toBe("inline-block");
});
```

```sh
pnpm exec vitest run
```

Testing Library, Vue Test Utils and the framework adapters work as they do under
jsdom. Moving an existing suite? The [migration guide](docs/migration.md) starts with five
steps and lists what changes coming from jsdom, happy-dom or browser mode, with the fix
for each. A coding agent doing the migration should read
[`docs/agents.md`](docs/agents.md); [`llms.txt`](llms.txt) lists the docs for LLM tools.

### Browser mode

`@native-dom/vitest/browser` runs a browser-mode project (`page`, `userEvent`,
locators, `expect.element`, `commands` from `vitest/browser`) in Node. Keep your
`browser` config and add the plugin:

```sh
pnpm add -D @native-dom/vitest@next @vitest/browser-playwright
```

npm and pnpm also install `playwright`, a peer dependency of `@vitest/browser-playwright`.
native-dom doesn't start a browser, so you don't need to download one with
`playwright install`.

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

Layout is always on in browser mode, and actions follow Playwright's actionability
checks and Chromium's input events. Screenshots need a real browser and throw
`NeedsBrowserError`, and `cdp()` runs only mouse and touch input and garbage collection;
see
[Tests that stay on a real browser](docs/migration.md#tests-that-stay-on-a-real-browser)
for running those files on Chromium in the same config.

## Usage

### Packages

| Package                         | Use it for                                                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@native-dom/vitest`            | The Vitest environment, the `nativeDom()` plugin (`./config`), the reused-worker reset (`./reset`) and browser mode (`./browser`). [README](packages/vitest/README.md) |
| `vitest-environment-native-dom` | The name Vitest loads for `environment: "native-dom"`. Re-exports the environment. [README](packages/vitest-environment/README.md)                                     |
| `@native-dom/jest-environment`  | The Jest environment. [README](packages/jest-environment/README.md)                                                                                                    |
| `@native-dom/runtime`           | `Window` and the DOM classes, and `./register` to install a window's globals in any script. [README](packages/runtime/README.md)                                       |
| `@native-dom/native-core`       | The Rust binding the runtime loads. Internal; installed with the runtime. [README](packages/native-core/README.md)                                                     |

### Vitest

`environment: "native-dom"` needs `vitest-environment-native-dom` installed. Options go
under `environmentOptions.nativeDom`:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: {
      nativeDom: {
        layout: true, // default false: jsdom-style zero geometry
        url: "http://localhost:3000/app", // default http://localhost:3000
        html: "<!DOCTYPE html><html lang='en'></html>" // default <!DOCTYPE html>
      }
    }
  }
});
```

A file can pick its environment with a `// @vitest-environment native-dom` docblock.

`nativeDom()` from `@native-dom/vitest/config` takes:

- `youngGeneration` (default `true`): start workers with
  `--min-semi-space-size=32 --max-semi-space-size=64`. About 32% less GC time on Nuxt
  UI's suite, for about 90-130 MB more peak heap per worker (Nuxt UI and Ariakit, forked
  workers, f093fc7).
- `reuseWorkers` (default `false`): reuse workers between test files and reset your
  project's modules before each file. 0.23–0.83x of the default's wall time on the
  measured suites, but only where no state leaks between files: compare pass counts
  before keeping it.
- `isolatedFiles`: with `reuseWorkers`, files that get a worker of their own.

The [`@native-dom/vitest` README](packages/vitest/README.md) covers each of these, the
`./reset` setup file for plain `isolate: false`, and browser mode's commands and
settings.

### Layout

Layout is off by default: boxes are zero-sized, `elementFromPoint()` returns `null` and
scroll offsets are stored numbers, as in jsdom, so tests written against jsdom keep
passing. Turn it on with `layout: true` (Vitest and Jest options, `register()`,
`new Window()`) or `NATIVE_DOM_LAYOUT=1` for every window. Geometry then follows
Chromium: box sizes, client rects, hit testing and scrolling. Text is measured with
built-in tables of Chromium's font metrics, so widths are close to Chromium's, not
exact.

### Jest

```sh
pnpm add -D @native-dom/jest-environment@next
```

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment",
  testEnvironmentOptions: { nativeDom: { layout: false } } // optional: layout, url, html
};
```

Jest's global is the window, as with `jest-environment-jsdom`, so `jest.useFakeTimers()`
and `jest.spyOn(window, …)` reach the DOM globals.

### Runtime

`@native-dom/runtime` creates windows directly, outside a test runner:

```ts
import { Window } from "@native-dom/runtime";

const window = new Window({ html: "<main id='app'>Hello</main>", url: "http://localhost/" });
console.log(window.document.getElementById("app")?.textContent); // "Hello"
window.close();
```

`@native-dom/runtime/register` installs a window's globals on `globalThis` and removes
them again, for scripts and runners without an environment package:

```ts
import { register, unregister } from "@native-dom/runtime/register";

register();
try {
  document.body.innerHTML = "<button>Save</button>";
} finally {
  unregister();
}
```

A runner that keeps one window for the whole run, such as a Mocha runner in one window the
way VS Code's browser tests run, leaves garbage under Node's large default heap limit until
the end. Cap the V8 heap there, for example with `node --max-old-space-size=1024`. On a
227-file slice of VS Code's browser tests (VS Code `14b51783`, main `3f35001` with the
innerText line-break fix, release `--features layout` binding), peak PSS fell from
1397–1571 MB to 910 MB, against 903 MB for VS Code's Electron runner, with wall time within
run-to-run noise. Size the cap from the suite's live heap: the same slice also finished
under a 512 MB cap (830 MB), but before the fix one failing assertion built an 84 MB
message and ran out of memory there. Keep the default limit for Vitest and Jest workers,
which create a window per test file, and for suites whose live heap is close to the cap.

### Options and errors

Every option and environment variable is in [`docs/options.md`](docs/options.md). An
unknown or misspelled option of the Vitest and Jest environments, `nativeDom()` or
`register()` throws a `TypeError` that lists the options and names the closest one
(`nativeDom()` names one only when the spelling differs in case). `new Window(options)` accepts
happy-dom's options and ignores the ones it doesn't use. Options removed in 0.0.11 throw
with their replacement everywhere.

## Benchmarks

Measured at [`134257f`](https://github.com/Dunqing/native-dom/commit/134257fca23d6e682c7ce0f60a7a9c811afcf603)
on 2026-12-01: a 4-vCPU Linux cloud container (Xeon 2.10 GHz), Node 22.23.5, the release
binding built with layout (layout off in the Node-mode suites). Each number is a median
over interleaved rounds, with an A/A run of a second install as the noise control. Full
data and method:
[`research/browser-mode/data/baselines/134257f….json`](https://github.com/Dunqing/native-dom/blob/research/browser-mode-on-native-dom/research/browser-mode/data/baselines/134257fca23d6e682c7ce0f60a7a9c811afcf603.json)
on the research branch.

**Test environments.** The real-world suites in [`packages/bench`](packages/bench/README.md)
run their own tests under each DOM. Own cost is the time Vitest spends setting up the
environment plus the CPU time the DOM library spends itself, summed over workers; it
leaves out module loading and test code, which cost the same under every DOM and are
most of a suite's wall time. Peak memory is the PSS of the whole process tree.

| Suite                | Own cost, native-dom | happy-dom ÷ native-dom | jsdom ÷ native-dom | Peak PSS MB, native-dom / happy-dom / jsdom |
| -------------------- | -------------------: | ---------------------: | -----------------: | ------------------------------------------- |
| ariakit              |               75.6 s |                  2.26x |                  – | 2517 / 2844 / –                             |
| element-plus         |               21.0 s |                  4.28x |              5.50x | 1223 / 1635 / 1336                          |
| lexical              |               38.2 s |                  2.74x |              6.85x | 2428 / 2399 / 2455                          |
| mantine (Jest)       |               41.5 s |                  1.92x |              2.00x | 2084 / 2365 / 1847                          |
| mui-material         |               25.8 s |                  2.74x |              5.35x | 1008 / 1201 / 1120                          |
| nuxt-ui              |               20.5 s |                  2.76x |                  – | 1380 / 1607 / –                             |
| reka-ui-core         |               50.8 s |                  1.67x |              3.12x | 1680 / 1429 / 1229                          |
| tanstack-react-query |                1.9 s |                  3.71x |              8.29x | 635 / 618 / 758                             |
| tanstack-solid-query |                1.0 s |                  3.66x |              8.80x | 543 / 603 / 638                             |
| tldraw-editor        |                4.0 s |                  4.48x |             12.21x | 600 / 619 / 761                             |
| tldraw-ui            |               13.5 s |                  1.57x |              2.95x | 1407 / 1963 / 2014                          |
| vueuse               |                6.3 s |                  5.23x |             12.85x | 582 / 595 / 709                             |

Own cost is 1.6–5.2x lower than happy-dom's and 2.0–12.9x lower than jsdom's at
134257f. At [`3ed8b2a`](https://github.com/Dunqing/native-dom/commit/3ed8b2a990a6420260624605a43336f627ac6223),
the 0.0.11-next.1 release commit, the same runs gave 1.5–4.6x and 2.0–11.2x: the runtime
allocates more while it loads, which moves one young-generation collection into
environment setup in nearly every worker, and small suites show it most (tanstack-react-query
3.71x → 3.25x against happy-dom). Their wall time and worker CPU didn't change.

Peak memory is noisier: the A/A run differed from its pair by up to 7% (mui-material,
reka-ui-core), so read a difference under about 5% as a tie. Against happy-dom, native-dom's
peak PSS was clearly lower in six suites (11–28% lower: ariakit, element-plus, mantine,
mui-material, nuxt-ui, tldraw-ui), higher in reka-ui-core (+18%), and within about ±5% in
lexical, tanstack-react-query, tldraw-editor and vueuse. tanstack-solid-query was 10% lower
here and 12% higher at 3ed8b2a (622 against 557 MB). Against jsdom, it was clearly lower in
seven of ten suites (8–30% lower), higher in reka-ui-core (+37%) and mantine (+13%), and
within noise in lexical (−1% here, +8% at 3ed8b2a). In the peak-memory runs of seven
suites, native-dom and jsdom also run tests that happy-dom's known failures skip. ariakit
and nuxt-ui have no jsdom setup. The 3ed8b2a numbers:
[`research/browser-mode/data/2026-12-02-t191/`](https://github.com/Dunqing/native-dom/tree/research/browser-mode-on-native-dom/research/browser-mode/data/2026-12-02-t191)
on the research branch.

**Browser mode.** `@native-dom/vitest/browser` against the same project on Playwright's
Chromium 158. Speed is Chromium's wall time over native-dom's, so above 1 means
native-dom is faster. The first table runs the test files that pass under both, with
`--maxWorkers=4`, one warmup and three rounds per side; every file passed in every
native-dom run (Chromium failed 2 of bits-ui's 792 tests in one round).

| Project       | Tests | native-dom | Chromium | Speed | Peak PSS MB, native-dom / Chromium |
| ------------- | ----: | ---------: | -------: | ----: | ---------------------------------- |
| base-ui-solid |  4823 |    117.0 s |  110.2 s |  0.94 | 1287 / 2683                        |
| bits-ui       |   792 |     27.7 s |   44.1 s |  1.59 | 1533 / 2067                        |
| Bootstrap     |  1364 |      8.7 s |   10.6 s |  1.22 | 512 / 1103                         |
| Preact        |   802 |     10.5 s |    9.6 s |  0.92 | 512 / 1016                         |
| Umbraco.UI    |   197 |      4.9 s |    5.2 s |  1.06 | 484 / 1243                         |
| Vuetify       |   576 |     35.1 s |   43.8 s |  1.25 | 1130 / 2415                        |
| VueUse        |   719 |     17.4 s |   18.4 s |  1.06 | 411 / 1654                         |

On these files native-dom uses a quarter to three quarters of Chromium's memory, at
0.92–1.59x its speed.

The second table runs each whole browser project, including the files that fail under
native-dom, with Vitest's default workers and two rounds per side without a warmup (the
first round partly cold). Passed is the second round's count; the first differed by at
most two tests.

| Project       | Tests | Passed, native-dom / Chromium | native-dom | Chromium | Speed | Peak PSS MB, native-dom / Chromium |
| ------------- | ----: | ----------------------------- | ---------: | -------: | ----: | ---------------------------------- |
| base-ui-solid | 10644 | 9949 / 10166                  |    304.1 s |  229.8 s |  0.76 | 2150 / 3005                        |
| bits-ui¹      |  1620 | 1600 / 1616                   |     35.6 s |   59.9 s |  1.68 | 1978 / 3221                        |
| Bootstrap     |  1707 | 1690 / 1707                   |     20.4 s |   21.8 s |  1.07 | 657 / 1234                         |
| Preact        |  1497 | 1467 / 1486                   |     14.4 s |   11.9 s |  0.82 | 570 / 1020                         |
| Umbraco.UI    |  1122 | 1072 / 1122                   |     23.5 s |   15.9 s |  0.68 | 667 / 1493                         |
| Vuetify²      |  1491 | 1391 / 1461                   |    155.6 s |  149.4 s |  0.96 | 3169 / 4090                        |
| VueUse        |   766 | 746 / 759                     |     23.6 s |   22.1 s |  0.94 | 527 / 1662                         |

¹ bits-ui is from a later rerun of `134257f` on another machine, with a warmup and the
medians of four rounds per side ([t199's data](https://github.com/Dunqing/native-dom/tree/research/browser-mode-on-native-dom/research/browser-mode/data/2026-12-02-t199-bits-ui-whole)):
the first run's 1.42x didn't reproduce; its first round was likely partly cold.

² Since CSS `zoom` and CDP touch input landed, 1431 of Vuetify's 1491 tests pass (main
`e5495283`, release `--features layout` binding); the row is `134257f`'s.

On whole projects native-dom is 0.68–1.68x Chromium's speed and uses 0.32 (VueUse) to
0.78 (Vuetify) of its peak memory. These runs isolate every file, which is most of a small
file's time; with reused workers, native-dom ran the passing files of base-ui-solid,
bits-ui and Vuetify 1.8–2.0x faster than Chromium, though only bits-ui passed the same
tests on its whole project
([reused workers in browser mode](packages/vitest/README.md#reused-workers-in-browser-mode)).

**Web platform tests.** On the full selection in [`tests/compat/wpt`](tests/compat/wpt/README.md)
(2,631 files), native-dom passes 99,462 of 106,663 subtests (93.2%) at `a06134b`, without
layout. Every failure is classified: a known native-dom gap, or a test that needs
layout, navigation or a harness feature the runner lacks.

## What isn't supported

native-dom is a DOM for tests, not a browser. It has no paint or pixels, no network
fetching, one document per window (script navigation to another URL changes only the
URL), no media playback, and doesn't load scripts from parsed markup. Where it can't give
Chromium's answer, it throws an error that says so instead of returning a made-up one:
see [Errors for unsupported APIs](docs/migration.md#errors-for-unsupported-apis).

Behavior follows Chromium 158. The [migration guide](docs/migration.md) lists the
differences from jsdom and happy-dom that real suites hit, and
[`docs/design/stylo-servo-gaps.md`](docs/design/stylo-servo-gaps.md) the CSS that the
style engine doesn't support.

## How it works

- Rust ([`packages/native-core`](packages/native-core/README.md)) owns the node tree
  (arena storage with generational ids), HTML parsing through html5ever, serialization,
  selector matching and the id, class and tag indexes.
- Styles come from [Stylo](https://github.com/servo/stylo), Servo's style engine,
  patched to compute and serialize as Chromium does. Optional layout uses Taffy.
- TypeScript ([`packages/runtime`](packages/runtime/README.md)) owns what JavaScript
  sees: wrappers and their identity, prototypes, events, observers, custom elements,
  forms, editing, timers and the test-runner integration. It reads tree links from a
  typed array shared with Rust instead of calling native for each one.
- The runtime's bundle is compiled once per install with a V8 code cache, so each new
  test worker skips most of compiling it
  ([details](packages/runtime/README.md#code-cache)).

## Documentation

- [Migration guide](docs/migration.md): five steps, then the differences from jsdom,
  happy-dom and browser mode, notes per library, errors for unsupported APIs.
- [Migration guide for coding agents](docs/agents.md): the commands, a table from failure
  messages to fixes, and what not to change. [`llms.txt`](llms.txt) indexes the docs for
  LLM tools.
- [Options and environment variables](docs/options.md).
- [Design decisions](docs/design/): browser behavior, performance rules, the public API
  and the engine internals.
- [Contributing](docs/contributing.md): building, testing, benchmarks, releases and CI.

## License

MIT.
