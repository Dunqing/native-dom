# Why native-dom

jsdom and happy-dom approximate a browser: they resolve only part of CSS, give every element a 0×0 box, and differ from Chromium in events, focus and selection. Tests pass there that fail in Chromium, or mock `getComputedStyle()` and `getBoundingClientRect()`. Running them in Chromium fixes that, at the cost of a browser's startup and memory.

native-dom gives tests a browser without the browser: Node's V8, Stylo computing styles with Chromium's defaults, DOM behavior that follows Chromium and opt-in layout. Its DOM work costs a fraction of happy-dom's and jsdom's, and no browser starts. When Vitest picks the worker count, native-dom fits it to the machine's cores and memory ([worker count](design/realm-mode.md#worker-count)). The figures below come from [benchmarks](benchmarks.md) and [compatibility](compatibility.md). [Try it on one Vitest file](getting-started.md#vitest).

## What it does better

- **Speed.** In [run 49610150164, `c379cb5`](benchmarks.md#node-mode-real-world-suites) on Node 26.13.1, with each project's own worker settings, happy-dom took a median 1.19× as long as native-dom across 16 real-world suites, and jsdom 1.52× across 15. <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- **DOM cost.** Environment setup plus DOM work cost a median 2.64× as much in happy-dom (0.57-4.93×) and 5.55× in jsdom (1.09-11.16×), across 13 suites each ([same run](benchmarks.md#where-the-time-goes)). Per-file setup takes about 75 ms, against about 316 ms and 898 ms (`38230ac`). <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- **Memory.** On each project's own pool, native-dom's peak PSS was a median 0.95× happy-dom's and 0.85× jsdom's in the same run. <!-- refresh: benchmarks.md, monitor run 49610150164 --> Supabase Studio's [3,107 tests](benchmarks.md#supabase-studio) peaked at 1,456 MB against jsdom's 2,033 MB, and finished in 399 s against 651 s (`0f0b83f`).
- **Standards.** [web-platform-tests](compatibility.md#web-platform-tests): 87.9% of 126,684 subtests pass, with every failure classified (`6e686c6`). In the last three-DOM comparison, 88.3% against jsdom's 79.9% and happy-dom's 11.0%. happy-dom's own tests: 5,066 of 5,463 pass, and the rest follow Chromium on purpose or are known gaps (`943376a`). <!-- refresh: compatibility.md, WPT on main -->
- **Styles and layout.** [Stylo computes styles](#computed-styles-and-hit-testing), and [Taffy lays out boxes](getting-started.md#layout) when you turn layout on, for geometry, hit testing and scrolling.
- **Animations under fake timers.** Vitest and Jest fake timers drive [CSS transitions and animations](#animation-timing).
- **Browser mode in Node.** [`nativeDomBrowser()`](getting-started.md#vitest-browser-mode) runs `page`, locators and `userEvent` without a browser. On [four projects](benchmarks.md#browser-mode-vs-chromium), it used less peak memory than Chromium with either pool, and managed forks finished sooner on three. <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- **Leak reports.** In realm mode, the [leak and leftover warnings](diagnostics.md#realms-that-stay-alive) name the file, and often the listener or patch, that keeps a finished file's memory alive.
- **Runners and platforms.** Vitest 5 and Jest 30, on Node 22, 24 and 26, with prebuilt bindings for macOS, Windows and Linux (glibc and musl) on x64 and arm64.

Where it loses: happy-dom finished Lexical sooner and Svelte and React Hook Form in about the same time, and native-dom used more memory on Lexical, on tldraw editor against happy-dom and on Svelte against jsdom. Worker reuse with `realmPool()` trades memory for speed ([below](#runtime-and-memory)). Some tests [stay on a real browser](#what-stays-on-a-real-browser).

## How the Vitest setups compare

Suppose an overlay covers a menu button. A test that calls `button.click()` directly skips hit testing. To check whether a user can click the button, the test needs layout and an action that checks what the pointer hits.

| Setup                                                                                    | Where the test runs                                                                                 | What happens with the overlay                                                                           |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [happy-dom](migration.md#from-happy-dom)                                                 | Node, with a JavaScript DOM                                                                         | Elements have zero-sized bounding boxes. You need to mock geometry to test positioning.                 |
| [native-dom environment](getting-started.md#vitest)                                      | Node, with a [Rust DOM tree, Stylo and Taffy](design/architecture.md#the-javascript-and-rust-split) | Layout is off by default. Enable it to check which element covers the button with `elementFromPoint()`. |
| [`nativeDomBrowser()`](getting-started.md#vitest-browser-mode)                           | Node, with the same DOM and Vitest's browser API                                                    | Layout is on. A locator click waits for the overlay to clear and times out if the button stays covered. |
| [Vitest browser mode with Playwright](migration.md#use-the-browser-api-in-both-projects) | Chromium, in a browser iframe                                                                       | Playwright checks the click in a rendered page. You can also assert how the menu looks in a screenshot. |

For tests that use `document` and DOM events, start with `environment: "native-dom"`. It keeps your existing worker pool. Enable [layout](getting-started.md#layout) if you need geometry. Use `nativeDomBrowser()` for tests that import `page`, locators or `userEvent` from `vitest/browser`. Keep [visual checks and navigation](#what-stays-on-a-real-browser) on Playwright.

## Computed styles and hit testing

Give the button an inline `width: calc(100px - 1rem)` and set the root font size to 16 px. In native-dom, with the button attached to the document, the two reads differ.

- `button.style.width` gives the declaration, `"calc(100px - 1rem)"`.
- `getComputedStyle(button).width` gives the result, `"84px"`. As in Chromium, [detached elements](migration.md#detached-computed-style) have an empty computed style.

For the same button, happy-dom 21.0.4 returns `"calc(100px - 16px)"` from `getComputedStyle()`. In native-dom the computed width is `"84px"` even with [layout](getting-started.md#layout) off. Enable layout to get the button's position and size from `getBoundingClientRect()`.

## Animation timing

With Vitest or Jest fake timers, you can [check opacity halfway through a fade](../README.md#vitest), then advance past the end and check for `transitionend`. CSS animations and Web Animations follow the same clock.

[Event timestamps](migration.md#event-timestamp-under-fake-timers) and image events still use real time. So does the [first frame after a style change](design/stylo-servo-gaps.md#animation-frames) if no animation is running.

## Runtime and memory

The runtime reuses [compiled code](design/performance.md#code-caching) and shares parsed style sheets across windows. [Selector matching](design/architecture.md#the-javascript-and-rust-split) runs in Rust, so `querySelectorAll()` can search the tree without creating a JavaScript wrapper for every node it visits.

If [loading modules](benchmarks.md#where-the-time-goes) takes most of the run, try reusing workers. In run 49610150164, `c379cb5`, switching native-dom from the project's own pool to [`realmPool()`](getting-started.md#realm-mode) cut wall time in 12 of 14 suites, a median 1.47× faster, and raised peak memory in 12, a median 1.62×. VueUse went from 23.0 s to 8.1 s, while peak memory rose from 520 MB to 1,004 MB. <!-- refresh: benchmarks.md, monitor run 49610150164 -->

Both `nativeDom()` and `nativeDomBrowser()` select `realmPool()` unless you set a pool. Each DOM file gets a fresh window and JavaScript context, but files in a worker share `process.env`. Use `pool: "forks"` with `isolate: true` for a fresh process per file. [Compare both pools](agents.md#compare-vitest-worker-pools) on the same tests and check peak memory against your CI limit.

In [browser mode](benchmarks.md#browser-mode-vs-chromium), both pools used less peak memory than Chromium on all four projects: isolated threads 39-74% less, managed forks 3-42% less. Managed forks finished sooner than Chromium on three and took 2% longer on Umbraco.UI. Isolated threads were faster only on Bootstrap. On Preact's 1,486 tests, isolated threads took 9.27 s at 672 MB, managed forks 5.23 s at 1,066 MB, and Chromium 6.29 s at 1,095 MB (run 49610150164, `c379cb5`). <!-- refresh: benchmarks.md, monitor run 49610150164 -->

Managed forks [collect finished realms](design/realm-mode.md#effect-of-the-hints) at file boundaries. On Umbraco.UI and VueUse browser tests, that cut peak RSS 15-18% at 12 workers and 30-34% at 4 workers, for at most 3% more wall time (M4 Max, against managed forks without the collection hints). The collection pauses the worker between files, so it trades that time for memory on purpose.

## Migration

Switch the [Vitest or Jest environment](getting-started.md), or add [`nativeDomBrowser()`](getting-started.md#vitest-browser-mode) to an existing browser project. Check that [prebuilt bindings](getting-started.md#requirements) cover your CI workers.

The [migration guide](migration.md) covers tests that replace `window.location`, check `window.happyDOM` or compare serialized CSS. [Ariakit's test helpers](migration.md#ariakit) also wait longer between interactions when they detect an unfamiliar DOM.

## What stays on a real browser

- Screenshots, visual checks and exact text measurements. native-dom uses font metrics to estimate text sizes and doesn't paint pages.
- Navigation between documents, external scripts, iframes that load pages and workers.
- `@container` rules. With layout enabled, native-dom supports [container units](design/stylo-servo-gaps.md#container-lengths) such as `cqw`.
- Firefox and WebKit behavior, and end-to-end tests of the application in a browser.

Vitest can [run some files on Chromium](migration.md#tests-that-stay-on-a-real-browser) and the rest on native-dom. For suites with many small files and isolated workers, Chromium can be faster because [opening an iframe costs less than starting a Node worker](benchmarks.md#why-small-files-are-slower-than-in-chromium).

[Compatibility](compatibility.md) lists differences from Chromium 158 and web-platform-test results.
