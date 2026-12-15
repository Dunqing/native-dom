# Why native-dom

With native-dom you can test where a click lands or how far a transition has progressed without starting a browser. [Try it on one Vitest file](getting-started.md#vitest).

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

In the [Node benchmarks](benchmarks.md#node-mode-real-world-suites), happy-dom took a median 1.25× as long as native-dom and jsdom 1.59× as long with the same worker settings, across 12 valid comparisons each. These come from the daily run on 2026-12-15, on Linux with Node 26.13.1 and native-dom `a3a93b0`. The [benchmark dashboard](https://monitor-native-dom.void.app/) has current numbers for each project.

If [loading modules](benchmarks.md#where-the-time-goes) takes most of the run, try reusing workers. In the same run, switching native-dom to [`realmPool()`](getting-started.md#realm-mode) reduced median wall time in all 10 Vitest suites with valid runs on both pools and increased peak memory in 9. VueUse went from 21.58 s to 7.61 s, while peak memory rose from 518 MB to 1,545 MB.

Both `nativeDom()` and `nativeDomBrowser()` select `realmPool()` unless you set a pool. Each DOM file gets a fresh window and JavaScript context, but files in a worker share `process.env`. Use `pool: "forks"` with `isolate: true` for a fresh process per file. [Compare both pools](agents.md#compare-vitest-worker-pools) on the same tests and check peak memory against your CI limit.

On [Preact's 1,486 browser tests](benchmarks.md#browser-mode-vs-chromium), isolated threads took 14.08 s and peaked at 658 MB. Managed forks took 7.78 s and peaked at 1,198 MB. Chromium fell between them at 9.84 s and 1,067 MB. These are medians of five rounds on Linux with Node 26.13.1 and a release build at `198161fc4`. A [separate six-file comparison](benchmarks.md#managed-forks-vs-happy-dom) shows how enabling the browser API changed the result against happy-dom.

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
