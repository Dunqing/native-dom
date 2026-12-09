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

Set the environment in `vitest.config.ts`:

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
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

- `youngGeneration` (default `false`): opt in to start workers with
  `--min-semi-space-size=32 --max-semi-space-size=64`, for suites whose profiles show
  heavy garbage collection while files start. About 32% less GC time on Nuxt UI's suite,
  for about 90-130 MB more peak heap per worker (Nuxt UI and Ariakit, forked workers,
  f093fc7).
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
happy-dom's options and ignores the ones it doesn't use.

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
134257f.

Peak memory is noisier: the A/A run differed from its pair by up to 7% (mui-material,
reka-ui-core), so read a difference under about 5% as a tie. Against happy-dom, native-dom's
peak PSS was clearly lower in six suites (11–28% lower: ariakit, element-plus, mantine,
mui-material, nuxt-ui, tldraw-ui), higher in reka-ui-core (+18%), and within about ±5% in
lexical, tanstack-react-query, tldraw-editor and vueuse, and 10% lower in
tanstack-solid-query. Against jsdom, it was clearly lower in
seven of ten suites (8–30% lower), higher in reka-ui-core (+37%) and mantine (+13%), and
within noise in lexical (−1%). In the peak-memory runs of seven suites, native-dom and
jsdom also run tests that happy-dom's known failures skip. ariakit and nuxt-ui have no
jsdom setup.

**Browser mode.** `@native-dom/vitest/browser` against the same project on Playwright's
Chromium 158, measured at
[`2ea2d75`](https://github.com/Dunqing/native-dom/commit/2ea2d75b07d5d100a5b2c7266a1ac8b885e24fe6)
on 2026-12-09 on the same kind of container, with the release binding built with layout.
Speed is Chromium's wall time over native-dom's, so above 1 means native-dom is faster.
Peak memory is the PSS of the whole process tree, Chromium's processes included. Each
number is a median over interleaved rounds, and a second install of the same build ran
as the A/A control. Full data and method:
[`research/browser-mode/data/2026-12-09-t520b-browser-2ea2d75`](https://github.com/Dunqing/native-dom/tree/research/browser-mode-on-native-dom/research/browser-mode/data/2026-12-09-t520b-browser-2ea2d75)
on the research branch.

The first table runs the test files that passed in every whole-project run under both,
with `--maxWorkers=4`, one warmup and five rounds per side. Tests is the number that
passed under native-dom, the same in every run; Chromium passed the same tests, except
that it skips 3 more of base-ui-solid's and passes 1 more of Preact's. The A/A install's
wall time was within 4.4% of the first's.

| Project       | Tests | native-dom | Chromium | Speed | Peak PSS MB, native-dom / Chromium |
| ------------- | ----: | ---------: | -------: | ----: | ---------------------------------- |
| base-ui-solid |  9697 |    136.3 s |  135.1 s |  0.99 | 2153 / 3281                        |
| bits-ui       |  1271 |     24.2 s |   42.7 s |  1.76 | 1384 / 2247                        |
| Bootstrap     |  1529 |      8.0 s |    9.2 s |  1.14 | 544 / 1175                         |
| Preact        |  1485 |      8.5 s |    7.1 s |  0.83 | 667 / 1190                         |
| Umbraco.UI    |  1122 |     11.4 s |    9.5 s |  0.83 | 661 / 1598                         |
| Vuetify       |   688 |     29.3 s |   34.5 s |  1.18 | 1046 / 2501                        |
| VueUse        |   738 |     12.1 s |   12.0 s |  0.99 | 456 / 1699                         |

On these files native-dom is 0.83–1.76x Chromium's speed and uses 0.27 (VueUse) to 0.66
(base-ui-solid) of its peak memory.

The second table runs each whole browser project, including the files that fail under
native-dom, with Vitest's default workers, one warmup and four rounds per side (eight for
Bootstrap, Preact, Umbraco.UI and VueUse). Bootstrap leaves out `collapse.spec.js` in both
modes (see [`packages/bench`](packages/bench/README.md#browser-mode-suites)). Passed gives
the range over the rounds; bits-ui runs without retries, and some of its tests fail in
some Chromium rounds. The A/A install's wall time was within 3.2% of the first's.

| Project       | Tests | Passed, native-dom / Chromium | native-dom | Chromium | Speed | Peak PSS MB, native-dom / Chromium |
| ------------- | ----: | ----------------------------- | ---------: | -------: | ----: | ---------------------------------- |
| base-ui-solid | 10644 | 10163 / 10164–10166           |    170.2 s |  168.1 s |  0.99 | 2265 / 3152                        |
| bits-ui       |  1620 | 1609–1610 / 1615–1618         |     26.5 s |   45.2 s |  1.71 | 1551 / 2871                        |
| Bootstrap     |  1664 | 1657 / 1664                   |     12.3 s |   15.1 s |  1.22 | 479 / 1156                         |
| Preact        |  1497 | 1485 / 1486                   |      9.2 s |    6.7 s |  0.73 | 601 / 1126                         |
| Umbraco.UI    |  1122 | 1122 / 1122                   |     12.5 s |    9.9 s |  0.79 | 591 / 1472                         |
| Vuetify       |  1491 | 1432–1433 / 1461              |    107.8 s |  103.9 s |  0.96 | 2324 / 4299                        |
| VueUse        |   766 | 749 / 759                     |     16.3 s |   14.8 s |  0.91 | 630 / 1600                         |

On whole projects native-dom is 0.73–1.71x Chromium's speed and uses 0.39 (VueUse) to
0.72 (base-ui-solid) of its peak memory. Peak memory varies between installs: the A/A
install's differed from the first's by up to 125 MB (Umbraco.UI). These runs use
Vitest's default isolation, a fresh worker for every file, which is most of a small
file's time.

**Web platform tests.** On the full selection in [`tests/compat/wpt`](tests/compat/wpt/README.md)
(3,011 files), native-dom passes 111,043 of 126,684 subtests (87.7%) at `2ea2d75`, without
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
