# Options and environment variables

Every option and environment variable native-dom reads, by package. Options and
variables marked developer-only are for native-dom's own development and benchmarks;
they can change without a migration note. Options removed in 0.0.11 fail with an
error naming their replacement; see
[Removed options](migration.md#removed-options). An unknown or misspelled option, or a
`layout` that isn't `true` or `false`, fails with a `TypeError` that lists the options and
names the closest one (`nativeDom` options in every package, `register()`,
`createWindowGlobals()` and `nativeDom()`, which names one only when the spelling differs
in case); `new Window(options)` keeps accepting happy-dom's options. See
[Errors for unsupported APIs](migration.md#errors-for-unsupported-apis).

## User-facing

### `@native-dom/vitest` and `vitest-environment-native-dom`

`environmentOptions.nativeDom`:

| Option    | Default                 | Meaning                                                                                                                                                                                                        |
| --------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `browser` | `"chromium"`            | The browser to emulate. `"firefox"` is accepted but throws "not supported yet" until its profile exists. Fixed per process: a second, different value throws ([Browser profiles](design/browser-profiles.md)). |
| `layout`  | `false`                 | Lay documents out with the native layout engine (a binding built with the `layout` feature): real geometry, hit testing and scrolling. Off: jsdom-style zero geometry.                                         |
| `url`     | `http://localhost:3000` | The test document's URL. Assigning `location.href` later changes only the URL ([Navigation](migration.md#navigation)).                                                                                         |
| `html`    | `<!DOCTYPE html>`       | The test document's markup. Without a doctype the document is in quirks mode, as in Chromium.                                                                                                                  |

`timers: "node"` is also accepted here, in Jest's `testEnvironmentOptions.nativeDom`,
`register()` and `createWindowGlobals()`, and changes nothing: timers return Node's
`Timeout` objects either way. `timers: "window"` was removed
([Removed options](migration.md#removed-options)).

`nativeDom(options)`, the Vitest plugin from `@native-dom/vitest/config`:

| Option            | Default | Meaning                                                                                                                                                                                       |
| ----------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `youngGeneration` | `true`  | Size the workers' young generation (`--min-semi-space-size`, `--max-semi-space-size`).                                                                                                        |
| `reuseWorkers`    | `false` | Reuse workers and reset the project's modules before each file. Modules Node loads, globals and the window stay shared, as under `isolate: false`.                                            |
| `isolatedFiles`   | `[]`    | With `reuseWorkers`, test files that each run on a worker no other file uses: globs relative to the project's root, or absolute paths. Without `reuseWorkers: true`, a non-empty list throws. |

| Variable                      | Meaning                                                                                                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NATIVE_DOM_VITEST_LEFTOVERS` | The leftover report of reused workers (`reuseWorkers`, `@native-dom/vitest/reset`): one `[native-dom:leftovers]` line per file that ended with timers, frames or idle callbacks pending. Off by default; `1` turns it on. A warning, never a failure. |

### `@native-dom/vitest/browser`

`nativeDomBrowser()` takes no options. It sets `environmentOptions.nativeDom.layout` to
`true` and keeps the project's other `nativeDom` options. Unless `nativeDom.browser` is
set, it takes the browser from the browser-mode instances it replaces
(`test.browser.instances[].browser`: `chromium`, `chrome` and `edge` are Chromium); it
throws for instances of several profiles and for WebKit. It also sets
`environmentOptions["@native-dom/vitest/browser"]`, an internal channel to the
environment (integer timer ids, as Chromium returns), which isn't a user option.

### `@native-dom/jest-environment`

`testEnvironmentOptions.nativeDom`: `browser`, `layout`, `url` and `html`, as for
`@native-dom/vitest`.

V8's map retention is off in each worker (`--retain-maps-for-n-gc=0`) unless Node's command
line sets it, as in `node --retain-maps-for-n-gc=2 node_modules/jest/bin/jest.js`, which the
workers inherit; Node refuses it in `NODE_OPTIONS`. See `docs/design/defaults.md`, "Jest map
retention".

### `@native-dom/runtime/register`

`register(options)` and `createWindowGlobals(options)`: `browser`, `layout`, `url` and `html`, as for
`@native-dom/vitest`.

### `@native-dom/runtime`: `new Window(options)`

`new Window(html, url)` takes the markup and URL; `new Window(options)` takes:

| Option           | Default           | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `html`           | `""`              | The document's markup. Without a doctype the document is in quirks mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `url`            | `about:blank`     | The document's URL.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `width`          | `1024`            | The viewport width (`innerWidth`, `outerWidth`, `screen.width`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `height`         | `768`             | The viewport height.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `browser`        | `"chromium"`      | The browser to emulate, as above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `layout`         | `false`           | Native layout, as above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `uncaughtErrors` | `"console"`       | Where errors nothing handled go: `"console"` keeps them in the window's virtual console, which prints nothing, even when the `console` option is set; `"host"` also reports them to Node as uncaught, so a test runner fails the test. The test environments use `"host"`.                                                                                                                                                                                                                                                                                                                       |
| `console`        | a virtual console | The window's `console`. By default a virtual console that records calls and prints nothing; pass `console` to see what the page logs. Uncaught errors don't reach it.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `timers`         | `"node"`          | Timers return Node's `Timeout` objects. `"node"` is the only value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `settings`       | happy-dom's       | happy-dom's browser settings, for code written against happy-dom's `Window`: `device.mediaType`, `device.prefersColorScheme`, `device.prefersReducedMotion`, `device.forcedColors`, `navigator.userAgent`, `viewport.width` and `.height` (`width` and `height` win), and happy-dom's flags the runtime reads (`enableJavaScriptEvaluation`, `disableJavaScriptEvaluation`, `disableCSSFileLoading`, `handleDisabledFileLoadingAsSuccess`, `disableComputedStyleRendering`). There is no `window.happyDOM`; the happy-dom upstream comparison's shim exposes them as `window.happyDOM.settings`. |

### All packages

| Variable            | Meaning                                                                       |
| ------------------- | ----------------------------------------------------------------------------- |
| `NATIVE_DOM_LAYOUT` | `1` or `0` turns layout on or off for every window, over the `layout` option. |

## Developer-only

| Variable                                                                                                        | Read by                                              | Meaning                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NATIVE_DOM_STYLE_VERIFY`                                                                                       | native-core                                          | After each style flush, restyle the whole document from scratch and panic where the incremental flush differs (always on in the Rust tests).                  |
| `NATIVE_DOM_LAYOUT_VERIFY`                                                                                      | native-core                                          | Compare incremental layout with a full layout (always on in debug builds).                                                                                    |
| `NATIVE_DOM_RUNTIME_STATS`                                                                                      | `@native-dom/vitest`                                 | Print the runtime's counters per file (`[native-dom:runtime-profile]`).                                                                                       |
| `NATIVE_DOM_VITEST_PROFILE`                                                                                     | `@native-dom/vitest`                                 | Print setup and teardown timing records (`[native-dom:vitest-profile]`), which the benchmark harness reads.                                                   |
| `NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT`                                                                             | runtime, `@native-dom/vitest/browser`                | Keep geometry stubbed when layout is on and the binding has none, instead of throwing: native-dom's own tests run on the gate's binding without layout.       |
| `NATIVE_DOM_REALWORLD_ROOT`                                                                                     | bench                                                | Where the real-world suites are checked out (default `/tmp/native-dom-realworld`).                                                                            |
| `NATIVE_DOM_REALWORLD_DOM`, `NATIVE_DOM_REALWORLD_ENVIRONMENT`                                                  | bench configs                                        | Set by the harness for each run: the DOM and its environment module.                                                                                          |
| `NATIVE_DOM_REALWORLD_TURBO_DOM`                                                                                | bench                                                | The turbo-dom package directory, for `--dom=turbo-dom`.                                                                                                       |
| `NATIVE_DOM_USAGE_DIR`, `NATIVE_DOM_USAGE_CHROMIUM`                                                             | bench usage hook                                     | Where the usage hook writes its counts, and Chromium's interface list to compare with.                                                                        |
| `NATIVE_DOM_HAPPY_DISABLE_MATCH_MEDIA`                                                                          | bench's happy-dom environment                        | Remove happy-dom's `matchMedia` in the harness's happy-dom runs.                                                                                              |
| `NATIVE_DOM_KEEP_CONSUMER_SMOKE`                                                                                | bench                                                | Keep the consumer smoke test's temporary project.                                                                                                             |
| `NATIVE_DOM_PUBLISHED_VERSION`, `NATIVE_DOM_NATIVE_CORE_VERSION`, `NATIVE_DOM_KEEP_PUBLISHED_SMOKE`             | `scripts/smoke-published.mjs`                        | The published versions to smoke-test, and keeping its temporary project.                                                                                      |
| `NATIVE_DOM_FIXTURE_POOL`, `NATIVE_DOM_FIXTURE_OUT`, `NATIVE_DOM_FIXTURE_INLINE`, `NATIVE_DOM_FIXTURE_ISOLATED` | `@native-dom/vitest` tests                           | Set by the reused-worker fixture tests: the pool, the output file, an inline project, and the `isolatedFiles` list (comma-separated).                         |
| `NATIVE_DOM_NATIVE_PROF_DIR`, `NATIVE_DOM_NATIVE_PROF_HZ`                                                       | native-core built with the `native-profiler` feature | Sample the process's native stacks at `NATIVE_DOM_NATIVE_PROF_HZ` (default 997) and write `<dir>/native-<pid>.folded` at exit. Never in a published binding.  |
| `NATIVE_DOM_CPU_PROF_DIR`, `NATIVE_DOM_CPU_PROF_INTERVAL_US`, `NATIVE_DOM_CPU_PROF_ROTATE_MS`                   | bench's Jest CPU profiler                            | Set by the real-world harness: where Jest workers write CPU profiles, the sampling interval (default 1000 µs), and how often a profile is cut (default 20 s). |
