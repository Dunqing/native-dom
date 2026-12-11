# @native-dom/vitest

The Vitest 5 environment for [native-dom](https://github.com/Dunqing/native-dom), its
config plugin, and browser mode in Node ([Browser mode](#browser-mode)).

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md); coding agents, the [agent guide](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md).

## Usage

Until 0.0.11 is released, the current version is on the `next` tag:

```sh
pnpm add -D @native-dom/vitest@next vitest-environment-native-dom@next
```

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom"
  }
});
```

Vitest resolves `environment: "native-dom"` as the package `vitest-environment-native-dom`,
which re-exports this package's environment, so install both.

Each test file gets a new `Window` from `@native-dom/runtime`, whose members are installed
as globals with the keys and accessors of Vitest's `populateGlobal()`. Node's own `fetch`,
`URL`, `Blob` and typed arrays stay in place. Host classes Node loads on first use
(`Headers`, `Request`, `Response`, the web streams) stay lazy until a test reads them, so a
file that doesn't use them doesn't load undici; `Request` resolves relative URLs against
the page's URL, as `fetch` does.

## Young generation

Vitest starts a fresh worker for each test file with V8's default 1 MB young generation, so the module loading at the start of every file causes many scavenges, and scavenge time grows with what survives. For a suite whose CPU profiles show heavy garbage collection while files start, opt in with `nativeDom({ youngGeneration: true })` to start workers with `--min-semi-space-size=32 --max-semi-space-size=64`:

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom({ youngGeneration: true })],
  test: {
    environment: "native-dom"
  }
});
```

This cut garbage collection by about 32% on Nuxt UI's suite (wall time by about 3%) and by 13-18% on Ariakit's (wall time by up to 5%) in forked workers, and by about 22% on Nuxt UI's with `pool: "threads"` (Ariakit wasn't measured on threads). The cost is about 90-130 MB more peak heap per worker: 93 MB on Nuxt UI's suite and 130 MB on Ariakit's, in forked workers (f093fc7, main b26febf plus the plugin). It helps any DOM environment equally.

- `forks` and `vmForks` (the default is `forks`): the plugin appends the flags to `test.execArgv`, at the root and in each inline project, skipping any flag you already set there or a project inherits, so your own values win. Projects listed by file or glob don't see the root's plugins; add `nativeDom({ youngGeneration: true })` to their own configs.
- `threads` and `vmThreads`: Node refuses V8 flags in a worker thread's `execArgv`, but a new thread reads the process's V8 flags, so the plugin sets them in Vitest's main process. Flags Node itself was started with win.
- It's off by default: V8 flags apply to the whole process (with thread pools, Vitest's main process), and they spend memory to save GC time, which is the suite's call. Without the option, workers keep V8's defaults.
- In browser mode the plugin's sizes added about a quarter to Vuetify's peak memory without changing wall time (see [Browser mode](#browser-mode)). Thread-pool workers there already start with 4 MB semi-spaces; smaller sizes set by hand on the `node` command (`--min-semi-space-size=4` or `8`) took about 3.5% off base-ui-solid's wall time with no peak memory change beyond run-to-run noise (126f186), and 8-16 MB took 1-4% off Umbraco.UI's for 23-34 MB more peak memory, within noise (21efe7a).

Vitest gives an environment no say over how its workers start, which is why this is a plugin rather than part of `environment: "native-dom"`. `@native-dom/vitest/config` doesn't load the runtime.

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
scroll events, smooth scrolling and scroll snapping. Published bindings include layout; a
binding built from source needs `--features layout`, and with layout on, the environment
throws when the binding has none. `NATIVE_DOM_LAYOUT=1` or `0` turns layout on or off for
every window, overriding the option.

## Options

`environmentOptions.nativeDom` also takes `url` (default `http://localhost:3000`) and
`html` (default `<!DOCTYPE html>`), the test document's URL and markup. Every option and
environment variable is listed in [`docs/options.md`](https://github.com/Dunqing/native-dom/blob/main/docs/options.md).

## Recommended settings

Most of a small test file's time goes to Vitest loading its module graph again: 62–74% of
worker CPU on the suites native-dom measured (main 1eb1fe0, release binding). These settings
are what helps, measured on native-dom's real-world suites with 4 CPUs and Node 22:

- **Keep Vitest's `fsModuleCache` on** (Vitest 5.1's default; 5.0.0 has it off). Turning it
  off made suites 5–49% slower (main 1eb1fe0, release binding). Its default location,
  `<workspace root>/node_modules/.vitest-cache`, is shared by every package of a monorepo;
  that is fine for normal runs. Give each variant its own `--fsModuleCachePath` only when you
  benchmark several installs or builds against each other, so one doesn't use the other's
  cached transforms.
- **Reuse workers with [`nativeDom({ reuseWorkers: true })`](#nativedom-reuseworkers-true-)**
  when the suite passes the same tests with it as without, over six or more runs; list files
  that still leak in [`isolatedFiles`](#files-that-need-a-worker-of-their-own-isolatedfiles).
  VueUse ran at 0.25x the default's wall time and tldraw-editor at 0.32x, with the default's
  pass counts in every round, at about 1.5x its peak RSS (c43bdf2, the source that landed as
  fc32079; release binding).
  In browser mode this matters most: per-file isolation dominates a small suite, enough to
  make the default slower than Chromium. Add
  `nativeDom({ reuseWorkers: true })` next to `nativeDomBrowser()` on
  the same terms; of three larger suites, only bits-ui passed the same tests (see
  [Reused workers in browser mode](#reused-workers-in-browser-mode)).
- **Pool:** keep Vitest's default, `forks`, outside browser mode. `threads` didn't change wall
  time, made react-query's tests about 10% slower, and breaks suites that set the time zone
  per process. In browser mode `nativeDomBrowser()` picks `threads`: wall time tied with
  `forks` on bits-ui, with less memory (main 978a15a, release `--features layout` binding).
- **Browser mode's client optimizer:** leave it on, as `nativeDomBrowser()` sets it. The plugin
  also works around a Vitest 5.1 bug that drops `@testing-library/dom`'s exports from
  pre-bundled packages that re-export it (`@solidjs/testing-library`); nothing to configure.
- Nothing to set for module fetching in browser mode. `nativeDomBrowser()` fetches each test
  file's modules ahead of Vitest's module runner: a module's static imports in parallel, the
  test file while the setup files run, and Vitest's warm-module snapshot again once the test
  file has been fetched (Vitest requests it before the test file's imports). On Preact this cut
  the wait for module fetches from 80 to 50 ms per file and wall time by 2-5% (251ebfe, c23f490). Outside
  browser mode a suite whose setup files import local code still waits for the snapshot's
  misses under any environment (see `docs/design/vitest-integration.md`).

## Reused workers (`isolate: false`)

By default Vitest gives every test file a fresh worker state: its modules are imported
again and native-dom builds a new window. With `isolate: false`, a worker keeps its modules
and its environment from one file to the next, which saves the module loading that
dominates small test files. The files a worker runs then share one window and one set of
modules, so what one file leaves behind, the next one sees.

Use it only if your suite passes the same tests with it as without: compare the counts
over a few runs, since which files share a worker changes from run to run. Of the suites
native-dom measures, only Vuetify's browser-mode suite did (with `pool: "threads"` and the
reset, 1.6x faster than the default); the others share state between files in their own
modules, which [`reuseWorkers`](#nativedom-reuseworkers-true-) resets. With `isolate: false`,
`@native-dom/vitest/reset` resets the window's own state after every file. List it first,
so it runs after your setup files' `afterAll` hooks:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    isolate: false,
    pool: "threads",
    setupFiles: ["@native-dom/vitest/reset", "./test/setup.ts"]
  }
});
```

After each file it empties the document back to `<html><head></head><body></body></html>`,
keeping the same `document`, `<html>`, `<head>` and `<body>` objects and the style sheets in
`<head>` (CSS-in-JS libraries record what they inserted in module state). It goes back to
the starting URL with a one-entry history, clears `localStorage`, `sessionStorage`,
cookies, `window.name`, the selection and focus, restores the scroll position and viewport,
and turns fake timers off.

It leaves listeners, observers, timers and globals alone. Libraries set those up lazily,
on first use, from module state that a reused worker keeps, and removing them broke later
files: a cancelled timer hung Ariakit's tests, a disconnected observer broke tldraw's
command palette, and restoring `fetch` undid a mock server's patch. Set
`NATIVE_DOM_VITEST_LEFTOVERS=1` to print, for each file, the timers, frames and idle
callbacks still pending when it ended
(`[native-dom:leftovers] {"file":…,"timeouts":2}`). Whatever the setting, a line with
`"notReset": true` means the reset left the document dirty.

### `nativeDom({ reuseWorkers: true })`

Plain `isolate: false` keeps everything a worker loaded, so state in your own modules
leaks from file to file, and that is what broke most suites above. `reuseWorkers` reuses
workers and resets the project's modules before each file: a worker keeps its window and
the modules Node loaded, and evaluates your project's modules again for every file, as the
default does. Only the module reset is per file: what Node loads and what the window holds
stay shared, as under `isolate: false`. The window reset then also removes the `<style>` elements of
the file's CSS imports, which Vite inserts again for the files that import them, so one file's
CSS doesn't apply to the next.

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom({ reuseWorkers: true })],
  test: {
    environment: "native-dom",
    pool: "threads"
  }
});
```

At the root and in each inline project, the plugin sets `isolate: false` and a pool that
wraps Vitest's `threads` or `forks` pool, whichever the project uses (the vm pools are
refused). It puts `@native-dom/vitest/reset` first in `setupFiles` and a file last that
registers Testing Library's cleanup again for every file. Projects listed by file or glob
need the plugin in their own configs.

- **What is reset:** before each file, the worker resets the mocker (`vi.mock`
  registrations) and every module Vitest's module runner evaluated: your project's code,
  test and setup files, and inlined dependencies. A module-level cache, store or counter in
  your code starts fresh in each file. Testing Library's adapters (React, Vue, Svelte,
  Preact, Solid) unmount what a file rendered, as they do in a fresh worker: the cleanup file
  calls the `cleanup` of the adapters the file loaded, when Vitest's globals are on and the
  adapter's `*_SKIP_AUTO_CLEANUP` variable is unset.
- **What stays shared across files,** as under `isolate: false`:
  - modules Node loads, which is most of `node_modules` (externalized dependencies) and
    Node's built-ins, together with their state;
  - globals and pending work: timers, `process` listeners, unfinished promises;
  - the environment, apart from what `@native-dom/vitest/reset` resets (above).

  The list below applies, apart from your own modules' state and Testing Library's cleanup.

- **When not to use it:** when a dependency Node loads holds state about your project's
  modules. Examples are a dependency-injection container that tests register mocks in, or
  a shared registry, such as prom-client's, that your modules register into each time they
  load. The reset evaluates your modules again against that leftover state. In n8n's CLI
  suite, a test left a mock in its externalized DI container (`@n8n/di`), so the next file
  that evaluated n8n's config module again threw, and every later file on that worker
  failed to load.
- **Before you keep it,** compare pass counts against the default over a few runs: which
  files share a worker changes from run to run.
- **Speed:** on native-dom's real-world suites, wall time was 0.23–0.83x the default's.
  React Query, Solid Query, VueUse and tldraw's UI and editor suites passed the same tests
  as by default; Nuxt UI, Lexical and MUI failed some tests depending on file order, and
  Reka UI and Element Plus broke on globals and dependency state.
- **Memory:** peak RSS was about 1.0–3.2x the default's. On Nuxt UI and Reka UI, a worker's
  live heap grew by about 5–26 MB per file and a full GC didn't free it; plain
  `isolate: false` grows just as much. Set `maxFilesPerWorker` to recycle workers or
  lower `maxWorkers` to run fewer at once. Vitest's `vmMemoryLimit` applies only to
  the vm pools.
- **Vitest versions:** the pool relies on two Vitest 5 internals: it gives its workers the
  pool's name, which Vitest checks before reusing one, and starts each worker with
  `isolate: true`, which makes it reset modules before each file. If a Vitest release
  changes either, every file gets a new worker again, which costs speed but fails nothing.
  The plugin then prints a warning that names the Vitest version at the end of the run, when
  a run with more files than `maxWorkers` started a worker for each file.

#### Recycling workers (`maxFilesPerWorker`)

```ts
export default defineConfig({
  plugins: [nativeDom({ reuseWorkers: true, maxFilesPerWorker: 4 })]
});
```

With the Vitest environment's `threads` and `forks` pools, the worker retires when
the next batch would take it past the configured file count. The limit accepts
integers of at least two. Omit it for unlimited reuse.

Vitest sends all files for a project in one batch when `maxWorkers` is 1. The
plugin keeps each batch together, so use at least two workers to recycle them
within a single project.

On Radix Primitives' full DOM unit project (`0c576f6a`), all three configurations
passed the same 1,188 tests in six interleaved timing rounds. The runs used
Node 24.22.3 and the `68a91a9` release binding on 4 vCPUs.

| Configuration         | Median wall time | Median peak process-tree PSS |
| --------------------- | ---------------: | ---------------------------: |
| Fresh workers         |          15.09 s |                       525 MB |
| Unlimited reuse       |           6.66 s |                       888 MB |
| Four files per worker |           9.20 s |                       644 MB |

#### Files that need a worker of their own (`isolatedFiles`)

When a few files break under `reuseWorkers`, list them in `isolatedFiles` instead of turning
it off. Each listed file runs on a fresh worker that no other file uses, before or after it,
as by default; the other files keep reusing workers. Entries are globs relative to the
project's root, as `include` takes, or absolute paths, and apply to the root and every inline
project.

```ts
export default defineConfig({
  plugins: [
    nativeDom({
      reuseWorkers: true,
      isolatedFiles: ["src/sync/LocalSyncClient.test.ts", "src/license/**/*.test.tsx"]
    })
  ]
});
```

A file belongs in the list when it leaks state that later files see, or when it sees what
earlier files leave behind; the failing file is not always the one that leaks. To find them:

1. Run the suite by default and with `reuseWorkers`, with the JSON reporter, and compare the
   failing tests. Only the files that fail with `reuseWorkers` alone are candidates.
2. List a failing file. If it still fails, the leak comes from a file that ran before it on
   the same worker: run Vitest with `--maxWorkers=2` and `--reporter=verbose`, or log
   `process.pid` from a setup file, to see which files shared its worker, and list those one
   at a time.
3. Confirm the list over six or more runs. Which files share a worker changes from run to
   run, so a leak can show up in one run of three.

Vitest sends all of a project's files to one worker in a single batch when `maxWorkers` is 1,
so the listed files can't get their own worker there; the plugin warns when that happens.

These leak between files under `isolate: false` whatever the environment, and native-dom
cannot reset them:

- Hooks a module registers when it loads run for the first file only. Testing Library's
  adapters (`@testing-library/react`, `/vue`, `/svelte`) register their `afterEach(cleanup)`
  that way, so later files never unmount what they render: register the cleanup again in a
  setup file. `vitest-browser-svelte` and mock servers set up in imported modules (MSW's
  `beforeAll(() => server.listen())`) need the same.
- State in library and helper modules: caches, singletons, stores, and listeners,
  observers and timers they created.
- Mocks created in shared modules keep their calls and implementations: set `clearMocks`,
  `mockReset` or `restoreMocks`. Vitest restores `vi.spyOn` spies after every file, but
  not patches made by assignment, such as `HTMLCanvasElement.prototype.getContext = …`.
- Values assigned to globals (`window.matchMedia = vi.fn()`) and globals a test adds:
  use `vi.stubGlobal` with `unstubGlobals`, and `vi.stubEnv` with `unstubEnvs`.
- Pending work outside the window: Node timers, sockets, child processes. Vitest's
  `detectAsyncLeaks` reports them.
- `pool: "threads"`, which reused workers are usually paired with, runs workers in one
  process: vueuse's `useDateFormat` tests, which depend on the time zone, failed there and
  passed in forked workers.

## Dependency optimizer

In browser mode, `nativeDomBrowser()` turns on Vitest's client dependency optimizer, which
pre-bundles dependencies so each test file loads fewer, larger modules (see
[Browser mode](#browser-mode)). It changed no test result in the browser-mode suites
native-dom measured and cut bits-ui's run by 12–13%; Vuetify was unchanged. As with any
pre-bundling, a dependency can behave differently bundled, for example in CommonJS interop.

Don't turn it on for `environment: "native-dom"`. There it changed nothing on tldraw-editor
or VueUse (wall time 1.00x and 0.97x, inside VueUse's A/A spread of 0.97x), and on
solid-query it pre-bundled `solid-js` while the test files' Solid stayed external: two Solid
instances, more than 20 failing tests and 13 GB of RSS (main 1eb1fe0, data in
`research/vitest/data/2026-11-29-v04/` on the research branch).

## Profiling

Set `NATIVE_DOM_VITEST_PROFILE=1` to emit setup and teardown timing records to stderr:

```sh
NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run
```

The benchmark harness parses these records to track environment overhead in real-world suites.

## Browser mode

`@native-dom/vitest/browser` runs Vitest browser-mode tests in Node on `native-dom`, without starting a browser, with `@vitest/browser-playwright` as the project's provider. Moving a browser-mode suite, or keeping some tests on a real browser? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#from-vitest-browser-mode).

Browser mode needs `@vitest/browser-playwright`, which the environment doesn't, so it is an optional peer dependency; install it in the project:

```sh
pnpm add -D @native-dom/vitest@next @vitest/browser-playwright
```

npm and pnpm also install `playwright`, a peer dependency of `@vitest/browser-playwright`. native-dom doesn't start a browser, so you don't need to download one with `playwright install`.

`nativeDomBrowser()` throws an error naming `@vitest/browser-playwright` when it is missing. `@native-dom/vitest` and `@native-dom/vitest/config` don't load it. Browser mode doesn't use `@testing-library/user-event`.

`vitest/browser` (`page`, `userEvent`, locators, `expect.element`, `commands`) resolves to Vitest's own client code running in the test worker, on top of an in-process provider that acts on native-dom's DOM the way Playwright drives Chromium:

- Layout is always on. Published bindings include it; the plugin throws on a binding built without the `layout` feature (in Vitest's main process with a thread pool, in each worker with `forks`), and on `NATIVE_DOM_LAYOUT=0`.
- Actions wait for Playwright's actionability checks on the located element, up to the action timeout (the `timeout` option, else `providerOptions.actionTimeout`, else what is left of the test's timeout, as in Chromium mode): clicks and hovers until it is visible, enabled (clicks) and is the element hit at the action point, `fill()` and `clear()` until it is visible, enabled and editable, `selectOptions()` until it is visible and enabled. An action that times out fails without acting, as in Chromium; `force: true` skips the checks.
- Clicks and hovers happen at the element's center (or the `position` you pass), on the element hit there, with `clientX`/`clientY` and the held modifier keys set.
- Pointer input follows Chromium's order: `pointerout`, `pointerleave` (inner to outer), `pointerover`, `pointerenter` (outer to inner), then the mouse equivalents, then the move events; a press focuses the nearest click-focusable ancestor; `click` is a `PointerEvent` on the nearest common ancestor of the press and the release; `dblClick()` and `tripleClick()` send Chromium's click counts in `detail`; a disabled form control gets the pointer events but no mouse events or clicks.
- The keyboard handles Chromium's editing shortcuts: `ControlOrMeta+V`, `+X` and `+C` paste, cut and copy through the clipboard (so `userEvent.paste()` works), and `Control+Backspace`/`Delete` delete a word.
- Each test file starts at `test.browser.viewport` (Vitest's default is 414×896), the size Vitest gives the tester iframe in Chromium; `page.viewport()` resizes the window and re-evaluates media queries.
- `setTimeout()` and `setInterval()` return integer ids, as in Chromium, not the Node `Timeout` objects of the plain environment. The window's `fetch()` then uses a timer-free undici Agent, without undici's connect, headers and body timeouts or kept-alive connections; a dispatcher your suite installs globally is used as it is.
- CSS that a test imports is processed, as a browser loads it.

- `userEvent.dragAndDrop()` presses at the source's action point, moves to the target's and releases there, as Playwright's `dragTo`. A press on a draggable element (`draggable="true"`, an image, a link) starts HTML drag and drop in Chromium's order: `dragstart`, the mouse pointer's `pointercancel`, `drag`, `dragenter` and `dragover`, then `drop` (when a `dragover` was cancelled) and `dragend`.
- `cdp()` returns a session that runs `Input.dispatchMouseEvent`, `Input.dispatchTouchEvent` and `HeapProfiler.collectGarbage` in process. Mouse and touch input hit-test the point (the window's client coordinates; there is no tester iframe), dispatch trusted events in Chromium's order, and for touch follow Chromium's gestures: the touch slop, the `pointercancel` when the element's `touch-action` lets the browser pan, and a tap's mouse events and `click`. Touch events are cancelable whether or not the page's listeners are passive. `HeapProfiler.collectGarbage` runs a full garbage collection. Other methods throw `NeedsBrowserError`, and no CDP events are emitted.

Screenshots and `toMatchScreenshot()` need a real browser and throw `NeedsBrowserError`. Without layout (`NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT=1`), so do `userEvent.dragAndDrop()` and CDP input, which hit-test points.

### Usage

Add the plugin to the browser project. It turns `test.browser` off for that project and keeps its other browser options (locators, provider options):

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    include: ["src/**/*.browser.test.ts"],
    browser: { enabled: true, provider: playwright(), instances: [{ browser: "chromium" }] }
  }
});
```

It doesn't size the young generation, nor does `nativeDom()` unless asked (see [Young generation](#young-generation)): on Vuetify's browser-mode suite `nativeDom({ youngGeneration: true })` added about a quarter to peak memory and didn't change wall time.

With `test.projects`, put the plugin in the browser project's own `plugins`: Vitest doesn't give projects the root config's plugins.

The plugin sets:

- `test.environment`: this package's environment, also over one the project inherits (`jsdom`, `happy-dom`; Chromium mode ignores it), with `environmentOptions.nativeDom.layout: true` (layout stays on even if the project sets it off). A file's `@vitest-environment` docblock doesn't change it either, as in Chromium mode: the file runs on native-dom with the project's `environmentOptions`.
- `test.testTimeout` and `test.hookTimeout`: browser mode's 15 s and 30 s, unless the project sets them (Vitest gives Node tests 5 s and 10 s).
- `server.fs.allow`: adds this package's files and Vitest's browser client files, which Vite then serves from wherever they are installed (pnpm's global virtual store, an install above the workspace).
- `test.pool`: `"threads"`, unless the project sets one. In browser-mode suites it was as fast as `forks` or faster, with less memory and the same pass counts.
- `test.css`: `{ include: /.+/ }`, unless the project sets it.
- A setup file of its own, before the project's.
- `test.server.deps.inline`: `@vitest/browser*`, `vitest-browser-*` and `@native-dom/vitest/browser`'s own modules, so their imports of `vitest/browser` reach the in-process version. Add any other dependency that imports `vitest/browser`.
  It also inlines a dependency that Vitest would leave to Node when a package that dependency uses, directly or through its own dependencies, resolves to another file through Vite: aliased (`resolve.alias`, the package or one of its subpaths) or deduplicated (`resolve.dedupe`), pre-bundled (`optimizeDeps.include`), or picked with other export conditions (Solid's plugin adds `browser` for the client). Node would load a second copy of that package, as `preact-render-to-string` did with Preact's `preact` alias and `@solidjs/testing-library` with Solid's server build; a browser loads one. Other dependencies stay in Node.
- `test.deps.optimizer.client.enabled`: `true`, unless the project sets it. In the browser, Vite pre-bundles dependencies; in Node, Vitest's client optimizer bundles the ones `optimizeDeps.include` lists the same way (it doesn't discover others). The plugin keeps `vitest`, `vitest/browser` and the packages it inlines out of that bundle. Vitest uses `test.deps.optimizer.client.include` and `exclude`, when set, in place of `optimizeDeps.include` and `exclude`; the plugin merges the latter into them, so the entries the project and its plugins list in `optimizeDeps` still count. An entry the project names in one of the client lists stays there.
- While the client optimizer is on, a workaround for a Vitest 5.1 bug: the optimizer bundles `@testing-library/dom` from the ESM build its `module` field names, as a browser does. Outside browser mode Vitest pre-bundles it from its CommonJS main, so a pre-bundled package that re-exports it (`export * from "@testing-library/dom"`, as `@solidjs/testing-library` does) loses `screen`, `waitFor` and every query. Only the optimizer resolves it this way, after the project's own optimizer plugins.

Keyboard actions (`keyboard()`, `type()`, `tab()`, and the modifiers a click holds) send the keys Vitest's Playwright provider sends to Chromium, with Playwright's US layout (`key`, `code`, `keyCode`, `location`; a held key repeats with `repeat: true`), and Chromium 158's default actions run for them: typing replaces the selection within `maxlength`, Backspace and Delete (with Ctrl, a word), Enter (a line break, a paragraph in a contenteditable, implicit form submission, activation), Space activation on release, Ctrl+A, Ctrl+Z and Ctrl+Shift+Z (undo and redo), Tab in sequential navigation order, and the arrow keys, Home and End in text controls. The edits fire `beforeinput` and `input` with Chromium's `inputType` and go through native-dom's editing (see [docs/design/editing.md](https://github.com/Dunqing/native-dom/blob/main/docs/design/editing.md)). Ctrl+C, Ctrl+X and Ctrl+V (`copy()`, `cut()`, `paste()`) fire Chromium's clipboard events and copy, cut and paste through native-dom's editing with the window's own `navigator.clipboard`; `selectOptions()` and `upload()` work as Playwright's `selectOption()` and `setInputFiles()`.

### Custom commands

Vitest's built-in `readFile`, `writeFile` and `removeFile` commands work as in Chromium mode: paths relative to the project's root, within `server.fs.allow`.

A project's `test.browser.commands` run in Vitest's main process, as in Chromium mode: once per run, not in each worker, so state they keep (a server they start, a counter) is shared by every test file. Each gets a context with `testPath`, `sessionId` (one per worker), `project` and `triggerCommand`; arguments and results cross as JSON, as through Vitest's browser RPC (`undefined` is kept, an `Error` becomes a plain object), and a command's error rejects the call with its name and message. There is no browser provider behind them: `context.provider.name` is `"native-dom"`, and `context.page`, `frame`, `iframe` and `context` throw an `Error` saying they need a real browser (a plain `Error`, not `NeedsBrowserError`, which lives in the workers).

A command that acts on the page through Playwright needs an in-process version instead, which replaces the project's command of the same name. Register it from a setup file:

```ts
// test/native-dom-commands.ts, listed in test.setupFiles
import {
  clickAtPoint,
  registerCommands,
  resolveSelector
} from "@native-dom/vitest/browser/commands";

registerCommands({
  async clickCenter(selector: string) {
    const rect = resolveSelector(selector).getBoundingClientRect();
    await clickAtPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }
});
```

`commands.clickCenter(...)` from `vitest/browser` then calls it. A command that is neither registered nor in `test.browser.commands` throws `NeedsBrowserError`. `@native-dom/vitest/browser/commands` also exports `cdpSession` (the session `cdp()` returns, for commands that drive input through CDP in Chromium mode), `pointAt()` (where Playwright would act on an element, and the element hit there), `hitsElement()`, `realSetTimeout` (captured before tests install fake timers) and `nativeWindowApi()` (window size and device settings).

### Reused workers in browser mode

Per-file isolation, not native-dom's DOM, dominates a small browser-mode suite: each file
gets a fresh worker that loads its module graph again over RPC to Vitest's main process.
Reusing workers is the fix. In a rough trial (2 runs per side, 4 cores; fate `8b56e25`,
native-dom main `be2f490`, release `--features layout` binding), 31 files ran in:

| Side                                   | Wall         |
| -------------------------------------- | ------------ |
| Chromium                               | 4.3 s, 4.2 s |
| `nativeDomBrowser()`, default          | 5.2 s, 5.5 s |
| `nativeDomBrowser()`, `reuseWorkers`   | 2.1 s, 2.1 s |
| `nativeDomBrowser()`, `isolate: false` | 1.7 s, 1.8 s |

A CPU profile of the default put about 50% of each file's time on waiting for the main
process's module RPC, about 20% on reloading modules in the fresh worker, and 3-4% on
native-dom's setup. Every side passed all 168 tests. Keep `reuseWorkers` only when your suite
passes the same tests with it as by default over six or more runs, and list files that leak
in [`isolatedFiles`](#files-that-need-a-worker-of-their-own-isolatedfiles).

`isolate: false` with `pool: "threads"` and the per-file reset from `@native-dom/vitest/reset` works in browser mode too; it is optional. List the reset first among the project's `test.setupFiles` (see "Reused workers" above). It cut the wall time of the Vuetify and bits-ui browser-mode suites by about a third, but only Vuetify passed the same tests as with isolation: libraries that register test hooks when a module loads (`vitest-browser-svelte`'s cleanup, Testing Library adapters) do so for the first file of each worker only, and need them registered again in a setup file. Compare pass counts over a few runs before relying on it.

`nativeDom({ reuseWorkers: true })` is the recommended way to reuse workers in browser mode, on the same terms as outside it: keep it when the suite passes the same tests with it as by default over six or more runs. Add it next to `nativeDomBrowser()`:

```ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser(), nativeDom({ reuseWorkers: true })]
});
```

With it, `nativeDomBrowser()` also evaluates the plugin's own modules, its reset and cleanup setup files, `@testing-library/dom` and `jest-dom`, and Vite's pre-bundled dependencies (`node_modules/.vite/vitest/<hash>/deps/`) again for every file, as Chromium loads them. Vitest's module reset skips any path containing `/vitest/dist/`, which includes `@native-dom/vitest/dist/`, and Vitest leaves pre-bundled dependencies to Node, which kept one instance per worker, so module state in them crossed files (base-ui-solid's unhandled `_$HY is not defined`).

Of the three suites measured, only bits-ui passed the same tests with it as by default; check yours before keeping it. On main fe25d54 (release `--features layout` binding, 4 vCPUs, `--maxWorkers=4`), the files that pass both in Chromium and on native-dom, medians of 4 rounds that rotate Chromium, the default, an A/A copy of the default and reuse:

| Suite (files)       | Default | Reuse         | Chromium | Peak PSS, default / reuse |
| ------------------- | ------- | ------------- | -------- | ------------------------- |
| base-ui-solid (324) | 114.2 s | 56.6 s, 0.50x | 111.6 s  | 1256 / 3403 MB, 2.7x      |
| bits-ui (33)        | 28.8 s  | 23.7 s, 0.82x | 46.7 s   | 1552 / 2164 MB, 1.4x      |
| Vuetify (51)        | 27.7 s  | 17.8 s, 0.64x | 32.2 s   | 1191 / 1809 MB, 1.5x      |

The A/A copy was within 0.5% of the default. With reuse, native-dom ran these files 1.8-2.0x faster than Chromium, against 0.98-1.6x by default. On the whole browser projects:

- **bits-ui** (1620 tests): the default's pass counts, apart from pin-input tests that flake either way, at 0.83x its wall time.
- **Vuetify** (1491 tests): one test more fails under reuse (`VDivider` "accepts custom margin", in 6 of 6 runs), at 0.90x the default's wall time.
- **base-ui-solid** (10644 tests): 137-152 more tests fail under reuse, a different set in each run, at about 0.78x the default's wall time. Within the 324 files above, the same 5 focus tests (PreviewCard's positioner and trigger, Tooltip's trigger) failed in 17 of 25 runs, against none in 16 default runs. No run had the `_$HY` error.

- **Memory:** reuse costs more memory than outside browser mode: peak PSS was 1.4-2.7x the default's above (1.4x and 1.9x on bits-ui's and Vuetify's whole projects; 1.2-2.4x on main d0bc51ae). Lower `maxWorkers` if memory runs short; workers are not recycled.
- **`isolatedFiles`** didn't help either failure above. `VDivider` and base-ui-solid's focus tests also fail on a worker of their own when the rest of the suite runs under reuse, and pass when their files run alone under reuse. Leaks from earlier files don't explain them; the cause is open.

## Internal entry point

`@native-dom/vitest/internal` exports helpers shared with native-dom's other packages and
its repository's tooling. It has no compatibility guarantee; don't import it.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md).
`pnpm --filter @native-dom/vitest test` runs this package's tests.
