# @native-dom/vitest

Run Vitest 5 tests in Node with [native-dom](https://github.com/Dunqing/native-dom), including [browser-mode tests](#browser-mode).

[Migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md) · [Guide for coding agents](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md)

## Usage

```sh
pnpm add -D @native-dom/vitest vitest-environment-native-dom
```

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()]
});
```

`nativeDom()` sets `environment: "native-dom"` when the config names no environment, and with no pool set selects [`realmPool()`](#managed-forks), which is faster and uses more memory ([benchmarks](https://github.com/Dunqing/native-dom/blob/main/docs/benchmarks.md#node-mode-real-world-suites)). An environment set in the config, an inline project or a `@vitest-environment` comment wins. If any inline project names an environment, or the plugin can't read the project list, it leaves the root's environment unset. For browser-mode projects, use [`nativeDomBrowser()`](#browser-mode).

Without the plugin, set `test.environment: "native-dom"`; Vitest then keeps its default pool, `forks`. Vitest resolves `"native-dom"` as the package `vitest-environment-native-dom`, which re-exports this package's environment, so install both.

Each test file gets a new `Window` from `@native-dom/runtime`, whose members are installed as globals with the keys and accessors of Vitest's `populateGlobal()`. `fetch`, `Request`, `Response`, `URL` and typed arrays stay Node's, and `Blob`, `File` and `FormData` are the window's ([fetch and network](https://github.com/Dunqing/native-dom/blob/main/docs/compatibility.md#fetch-and-network)). Host classes Node loads on first use (`Headers`, `Request`, `Response`, the web streams) stay lazy until a test reads them, so a file that doesn't use them doesn't load undici.

### With other Vitest pool plugins (for example `@cloudflare/vitest-plugin`)

`@cloudflare/vitest-plugin` sets its own pool in its `configureVitest` hook, and that pool accepts only Vitest's `node` environment. Register `nativeDom()` only in the DOM project:

```ts
import { cloudflareTest } from "@cloudflare/vitest-plugin";

export default defineConfig({
  test: {
    projects: [
      { plugins: [cloudflareTest(/* options */)], test: { name: "worker" } },
      { plugins: [nativeDom()], test: { name: "dom" } }
    ]
  }
});
```

Or keep `nativeDom()` at the root and give the Worker project `extends: false`. If another plugin's hook replaces the pool of a project that inherited the plugin's environment, `nativeDom()` sets that project back to `node`.

## Young generation

For a suite whose CPU profiles show heavy garbage collection while files start, a larger young generation (`--min-semi-space-size=32 --max-semi-space-size=64`) cut GC time by about 32% on Nuxt UI, for about 90-130 MB more peak heap per worker. These are V8 flags for the whole worker process, so set them yourself in `test.execArgv`; `realmPool()` passes them to its workers. [Performance tuning](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#young-generation) has the snippets for forks, inline projects and thread pools, and the measurements.

## Layout

Native layout is off by default. Without it, geometry behaves as in jsdom. Boxes are zero-sized, `elementFromPoint` finds nothing and scroll offsets are plain stored numbers. This keeps tests written against jsdom's geometry passing. To turn it on:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } }
  }
});
```

Geometry then follows Chromium: box sizes and client rects, hit testing, and scrolling with scroll events, smooth scrolling and scroll snapping. `NATIVE_DOM_LAYOUT=1` or `0` turns layout on or off for every window, overriding the option.

## Options

`environmentOptions.nativeDom` also takes `url` (default `http://localhost:3000`) and `html` (default `<!DOCTYPE html>`), the test document's URL and markup. Every option and environment variable is listed in [`docs/options.md`](https://github.com/Dunqing/native-dom/blob/main/docs/options.md).

## Recommended settings

- Leave `fsModuleCache` on (the default since Vitest 5.1). Disabling it slowed suites by 5-49% (`1eb1fe0`). When benchmarking different installs in a monorepo, give each its own `--fsModuleCachePath`.
- The environment alone keeps Vitest's `forks` default. Both plugins default to [managed forks](#managed-forks). If CI runs short of memory, set `test.pool: "forks"`. Use `test.pool` or `--pool` to override either. Avoid `threads` for suites that set the process time zone.
- Leave the client dependency optimizer on in browser mode. Pre-bundling dependencies cut the bits-ui run by 12-13% (`1eb1fe0`). In plain DOM tests, leave it off. Enabling it loaded Solid twice in solid-query and broke more than 20 tests (`1eb1fe0`).

See [Performance tuning](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#performance-tuning) for Node and V8 flags, where to set them and their memory costs. [Vitest integration](https://github.com/Dunqing/native-dom/blob/main/docs/design/vitest-integration.md) explains how browser mode fetches modules.

## Reused workers (`isolate: false`)

With `pool: "forks"` or `"threads"`, `isolate: false` lets files in the same worker share modules and a window. The reset below is for these pools. With [`realmPool()`](#managed-forks), `isolate: false` reuses the process but each DOM file gets a fresh JavaScript context, modules and window. You don't need the reset there.

If a project sets `isolate: false` and no pool, `nativeDom()` leaves Vitest's default pool, `forks`, in place of `realmPool()`, so add the reset; it warns once if you haven't. On three suites, `realmPool()` took 1.09-1.88x the wall time of `forks` with `isolate: false` ([`isolate: false`](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#isolate-false)). If you choose `realmPool()` and `isolate: false` yourself, the plugin keeps it and warns once (`NATIVE_DOM_REALM_ISOLATE`).

Before sharing a window, check that the same tests pass with and without isolation over several runs; of the suites native-dom measures, only Vuetify's browser-mode suite did. List `@native-dom/vitest/reset` first, so it runs after your setup files' `afterAll` hooks:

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

After each file the reset empties the document back to `<html><head></head><body></body></html>`, keeping the same `document`, `<html>`, `<head>` and `<body>` objects and the style sheets in `<head>`. It also restores the starting URL with a one-entry history, storage, cookies, `window.name`, selection, focus, scroll position and viewport, and turns fake timers off. It leaves listeners, observers, timers and globals alone, since libraries set those up lazily from module state the worker keeps. Set `NATIVE_DOM_VITEST_LEFTOVERS=1` to print, for each file, the timers, frames and idle callbacks still pending when it ended. A line with `"notReset": true` means the reset left the document dirty.

When files share a window and modules, the reset leaves these sources of interference between files:

- Setup files, which Vitest runs again for every file, as under jsdom and happy-dom. A global a setup file defines with `Object.defineProperty` must be `configurable: true`, or the second file throws `Cannot redefine property`. Otherwise define it only when it is missing.
- Hooks a module registers when it loads, such as Testing Library's `afterEach(cleanup)` or a mock server's `beforeAll`, which run for the first file only. Register them again in a setup file.
- State in library and helper modules: caches, singletons, stores, and the listeners, observers and timers they created.
- Mocks in shared modules and values assigned to globals (teardown doesn't restore Node's `Request`, `Headers` or `Response`). Set `restoreMocks`, and use `vi.stubGlobal` with `unstubGlobals`. Vitest doesn't undo patches made by assignment.
- Pending work outside the window, such as Node timers, sockets and child processes, which Vitest's `detectAsyncLeaks` reports.
- The time zone with `pool: "threads"`, which runs workers in one process: vueuse's `useDateFormat` tests failed there and passed in forked workers.

## Realm mode

Each native-dom test file gets a fresh `vm` context with its own window, globals, JavaScript constructors and modules. The worker can reuse compiled code across files.

The plugins use [`realmPool()`](#managed-forks) by default. Without a plugin, you can select one of Vitest's built-in VM pools.

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom",
    pool: "vmThreads" // or "vmForks"
  }
});
```

Reusing a worker can save time and use more memory. On Vue core's unit tests, `vmThreads` took 2.8 s and peaked at 660 MB. The same tests on `threads` took 4.8 s and peaked at 410 MB (`0f0b83f`). See the [benchmarks](https://github.com/Dunqing/native-dom/blob/main/docs/benchmarks.md#realm-mode) for other suites.

### Managed forks

`nativeDom()` and `nativeDomBrowser()` select `realmPool()` for native-dom projects that don't specify a pool, including inline projects that inherit the plugin. Projects on another environment (`node`, `jsdom`) keep Vitest's default pool, `forks`. A pool set in the config or with `--pool` takes precedence.

To select the pool explicitly, import it from the same entry point as the plugin.

```ts
import { nativeDom, realmPool } from "@native-dom/vitest/config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: { pool: realmPool() }
});
```

Keep the plugin when you set the pool yourself: it turns off Vitest's default `isolate: true`, so files reuse forks. Without a plugin, set `isolate: false`, or every file starts a new process (319 forks for 319 files, and 1.6x the wall time, on one suite). `realmPool()` warns once when that happens ([`NATIVE_DOM_REALM_PLUGIN`](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#realmpool-without-a-plugin)); an explicit `isolate: true` silences it. Each file still gets a fresh realm with `isolate: false`.

A browser project imports it from `@native-dom/vitest/browser` instead:

```ts
import { nativeDomBrowser, realmPool } from "@native-dom/vitest/browser";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: { pool: realmPool() }
});
```

Outside browser mode, files using Vitest's built-in `node` environment, including files marked `// @vitest-environment node`, run in a fresh regular fork per file even with `isolate: false`. This keeps errors from Node built-ins such as `node:fs` in the same realm as the test, so they pass `instanceof Error`.

**File isolation.** Files in one fork run in one process, and a finished file's teardown puts back the `process` state it changed (`env`, `argv`, `title`, `cwd`, `umask`), removes the process listeners its realm owns, and restores shared members on `process`, `fs`, `Buffer`, typed arrays, `util.inspect` and `EventEmitter` where it can ([Process state](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#process-state)). `process.exit`, the worker's global and module state are still shared; a file that replaced or deleted `process.emit` gets native-dom's worker wrapper back. Worker-scoped fixtures run and tear down once per file.

- If a file changes shared state, restore it after the test or set `isolate: true` to start a new process per file.
- If an array or promise from a Node API fails `instanceof`, use `pool: "forks"`. A fresh process alone still gives the test and Node built-ins different constructors in VM pools. Node's errors pass the test's `instanceof Error` there.

Check the exit code and unhandled errors even when all assertions pass. If a lazy import reports `window is not defined` or `Vite module runner has been closed`, await the component's ready promise before unmounting it, or try `await vi.dynamicImportSettled()` in the test.

**Workers.** Both plugins respect explicit isolation and worker counts. Set `test.maxWorkers` in the project or pass `--maxWorkers` on the CLI. When Vitest chooses the count itself, the plugins limit it to the smallest of one less than the CPUs, the machine's performance cores and what memory allows; an explicit count always wins (see [Worker count](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#worker-count)). If you select `realmPool()` without a plugin, set `isolate: false` to reuse workers ([Managed forks](#managed-forks)).

**Memory.** The [pool checks memory](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#managed-forks) between files. A single worker restarts at 600 MiB RSS or 400 MiB of used heap. Parallel workers can borrow unused capacity from peers, up to 900 MiB RSS or 600 MiB heap. Setting `vmMemoryLimit` disables borrowing and replaces only the heap threshold.

A worker can exceed those thresholds during a file. Allow room for the coordinator and reduce `maxWorkers` first. If memory keeps growing, check for [realm warnings](#realm-leak-warning) and [references to finished realms](#finding-references-to-finished-realms).

The settings below are opt-in. Keep one only after alternating runs with the same worker count show the same outcomes and lower peak memory.

#### Trying fewer native threads in CI

If your project uses Vite with Rolldown, set smaller native thread pools for the Vitest command, before Vitest starts:

```sh
RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 pnpm exec vitest run
```

Other native dependencies in the process can read them too. Results were mixed ([native memory](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#native-memory)).

#### Trying managed forks without V8 map retention

V8 can keep object shapes (maps) from optimized code alive across garbage collections, and a map can hold a finished file's realm through its prototype ([V8 issue 571157135](https://issues.chromium.org/issues/571157135)). The plugins keep V8's default, which affects all code in the worker. If peak memory is high and `node --v8-options` lists `--retain-maps-for-n-gc`, try one run with managed forks:

```sh
vitest run --execArgv=--retain-maps-for-n-gc=0
```

Use it only with forks: worker threads and `NODE_OPTIONS` reject it. With one managed fork, peak RSS fell 10% on Bootstrap and 8% on Radix UI, with no consistent saving on Directus and Element Web ([performance tuning](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#performance-tuning)).

#### Trying a smaller V8 heap growth factor

To let V8 collect garbage more often in managed forks, add `--heap-growing-percent=60` (a growth factor of 1.6, no memory limit) to `test.execArgv` in the project that uses `realmPool()`, after checking that `node --v8-options` lists it. It applies to forked workers only, not `NODE_OPTIONS`. With `--maxWorkers=8` it cut peak RSS 12-13% on Preact and VueUse for 6-10% more CPU time; reducing `maxWorkers` saved more ([measurements](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#performance-tuning)).

#### Checking Linux transparent huge pages

If a run uses much more memory than its JavaScript heap, check a worker's `AnonHugePages` with `grep -E '^(Pss|AnonHugePages):' /proc/PID/smaps_rollup`. native-dom's binding keeps its own heap out of huge pages ([Transparent huge pages](https://github.com/Dunqing/native-dom/blob/main/docs/design/memory.md#transparent-huge-pages)), so what remains comes from V8 or other native tools such as Vite's Rolldown binding. `MIMALLOC_ALLOW_THP=0` turns transparent huge pages off for the whole process tree on Linux; scope it to one command (`MIMALLOC_ALLOW_THP=0 pnpm exec vitest run`) and compare peak memory and wall time before keeping it.

### Finding references to finished realms

When migrating to `realmPool()`, run a small selection with the retention diagnostic:

```sh
NATIVE_DOM_VITEST_RETENTION=1 pnpm exec vitest run --maxWorkers=1
```

Each `[native-dom:realm-retention]` JSON line on stderr names a test `file` whose realm the worker still referenced at teardown. `listeners` groups surviving process listeners by registration site (`project`, `dependency` with its `packages`, or `unknown`), `properties` lists functions left on shared `process` and `fs` objects, and `truncated` means coverage was incomplete. A line means a reference existed then, not a permanent leak, and silence doesn't rule out other references: find those with a [heap snapshot](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#finding-what-holds-a-realm-in-a-heap-snapshot). Remove listeners your code owns in `afterAll`, and don't clear all listeners blindly. The diagnostic captures stacks, so leave it off for normal runs.

### Realm leak warning

In realm mode (`vmThreads`, `vmForks` or `realmPool()`), a finished file's realm still in memory three files and three major garbage collections after its teardown counts as retained. The `NATIVE_DOM_REALM_LEAK` warning prints only when retained realms cost memory: a worker keeps two or more and its live heap has grown 192 MiB, or 96 MiB when `realmPool()` replaces it for memory ([why](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#leak-warning)). `NATIVE_DOM_VITEST_LEAKS=1` prints it for every retained realm. Under `realmPool()` the run ends with one warning listing up to 10 retained files and what likely holds each; under `vmThreads` and `vmForks` each worker prints it for up to three files. To find what holds a realm, use [the retention diagnostic](#finding-references-to-finished-realms) or a [heap snapshot](https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#finding-what-holds-a-realm-in-a-heap-snapshot).

Hide it with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_LEAK`, or all four realm warnings (`_LEAK`, `_LEFTOVER`, `_ENVIRONMENT`, `_DOCBLOCK`) with `suppressRealmWarnings: true` on `nativeDom()`, `nativeDomBrowser()` or `realmPool()`.

At teardown native-dom closes the realm's `BroadcastChannel`s and `MessageChannel` ports, removes its listeners from its `AbortController`, `Request` and `AbortSignal.timeout()` signals, removes the process listeners its realm owns, and puts back process state and the shared members it can ([Process state](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md#process-state)).

## Profiling

Set `NATIVE_DOM_VITEST_PROFILE=1` to emit setup and teardown timing records to stderr:

```sh
NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run
```

The benchmark harness parses these records to track environment overhead in real-world suites.

## Browser mode

`@native-dom/vitest/browser` runs Vitest browser-mode tests in Node on `native-dom`, without starting a browser, with `@vitest/browser-playwright` as the project's provider. Moving a browser-mode suite, or keeping some tests on a real browser? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#from-vitest-browser-mode).

Browser mode needs `@vitest/browser-playwright`, an optional peer dependency:

```sh
pnpm add -D @native-dom/vitest @vitest/browser-playwright
```

npm and pnpm also install its peer `playwright`, but you don't need to download a browser with `playwright install`. `nativeDomBrowser()` throws an error naming `@vitest/browser-playwright` when it is missing, and `@native-dom/vitest` and `@native-dom/vitest/config` don't load it. Browser mode doesn't use `@testing-library/user-event`.

`vitest/browser` (`page`, `userEvent`, locators, `expect.element`, `commands`) resolves to Vitest's own client code running in the test worker, on top of an in-process provider that acts on native-dom's DOM the way Playwright drives Chromium. Details are in [`docs/design/vitest-browser-mode.md`](https://github.com/Dunqing/native-dom/blob/main/docs/design/vitest-browser-mode.md). What a test sees:

- Layout is always on. The plugin throws on `NATIVE_DOM_LAYOUT=0`.
- Actions wait for Playwright's actionability checks (visible, enabled, editable, hit at the action point) up to the action timeout: the `timeout` option, else `providerOptions.actionTimeout`, else what is left of the test's timeout. An action that times out fails without acting, as in Chromium. `force: true` skips the checks.
- Clicks and hovers happen at the middle of the element's first box in the viewport (the first line of a wrapped link), or at the `position` you pass, on the element hit there. Pointer, mouse, click, drag and drop events follow Chromium's order. A disabled form control gets the pointer events but no mouse events or clicks.
- When `userEvent.dragAndDrop()` starts from a draggable element, the target must call `event.preventDefault()` on the last `dragover` to receive `drop`. The target's `dropEffect` must be an operation the source allows in `effectAllowed`.
- Keyboard actions send Playwright's keys with its US layout, and Chromium 158's default actions run for them, including the editing and clipboard shortcuts (so `userEvent.paste()` works), implicit form submission and Tab navigation ([editing](https://github.com/Dunqing/native-dom/blob/main/docs/design/editing.md)). `selectOptions()` and `upload()` work as Playwright's `selectOption()` and `setInputFiles()`. `ControlOrMeta` is Meta on a macOS host and Control elsewhere, as in Playwright. The `platform` [environment option](https://github.com/Dunqing/native-dom/blob/main/docs/options.md) sets `navigator.platform`, `userAgent` and `appVersion` for code that picks Ctrl or ⌘ from them, and doesn't change which key `ControlOrMeta` sends.
- The tester starts unfocused. Reading `window.parent`, `window.top` or `window.frameElement` creates a same-origin parent on demand. Focusing an input there blurs the tester. Calling `window.focus()` returns focus to the tester without moving the pointer. The parent doesn't run Vitest's UI.
- Inline classic scripts created with `document.createElement("script")` run synchronously when connected to the test document. Only insert trusted code. It runs with the worker's Node privileges. Scripts parsed by `innerHTML`, modules and external scripts stay inert. The plain environment leaves scripts inert by default.
- Each test file starts at `test.browser.viewport` (Vitest's default is 414×896), as the tester iframe does in Chromium. `page.viewport()` resizes the window.
- `setTimeout()` and `setInterval()` return integer ids, as in Chromium, not Node `Timeout` objects. The window's `fetch()` then uses a timer-free undici Agent, with no connect, headers or body timeouts and no kept-alive connections, unless your suite installs its own global dispatcher.
- CSS that a test imports applies to the document. A `<link rel="stylesheet">` whose `href` comes from a `?url` import loads when it names a plain `.css` file Vite serves. A file Vite compiles (`.scss`, `.less`), a CSS module and an `@import` of a package name don't load ([Files Vite serves](https://github.com/Dunqing/native-dom/blob/main/docs/design/resources.md#files-vite-serves)).
- `cdp()` supports only `Input.dispatchMouseEvent`, `Input.dispatchTouchEvent` (both in the tester's client coordinates, without offset or scaling) and `HeapProfiler.collectGarbage`, and emits no events.
- Emulation is limited to `page.viewport()`, which resizes the window, and the `platform` option.

These throw `NeedsBrowserError` (`[native-dom] … needs a real browser`), [by design](https://github.com/Dunqing/native-dom/blob/main/docs/compatibility.md#unsupported-by-design):

- `page.screenshot()` and `toMatchScreenshot()`.
- `cdp().send()` with any method but the three above, including emulation such as `Emulation.setTouchEmulationEnabled` and `Emulation.setEmulatedMedia`.
- A click at coordinates outside the viewport through `clickAtPoint()`.
- A browser command that is neither built in, registered with `registerCommands()` nor in `test.browser.commands` ([custom commands](#custom-commands)).

### Usage

Add the plugin to the browser project. It preserves project-level browser options but disables Vitest's browser instance expansion. [Move instance-specific settings into separate projects](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#from-vitest-browser-mode). The plugin ignores environment docblocks, so run Node-only files in a project without it.

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    include: ["src/**/*.browser.test.ts"],
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }]
    }
  }
});
```

With `test.projects`, put the plugin in the browser project's own `plugins`, because Vitest doesn't give projects the root config's plugins. It sets no V8 flags (see [Young generation](#young-generation)).

The plugin sets:

- `test.environment`: this package's environment with layout on, also over an inherited `jsdom` or `happy-dom` and a file's `@vitest-environment` docblock, which Chromium mode ignores too. The project's other `environmentOptions` apply.
- `test.testTimeout` and `test.hookTimeout`: browser mode's 15 s and 30 s, unless the project sets them (Vitest gives Node tests 5 s and 10 s).
- `server.fs.allow`: adds this package's files and Vitest's browser client files, wherever they are installed.
- `test.pool`: [`realmPool()`](#managed-forks), unless the project sets one. Set `"threads"` to go back to the default before 2026-12-14.
- `test.css`: `{ include: /.+/ }`, unless the project sets it.
- The `browser` resolve condition, added to the client environment's conditions as in Chromium mode. Packages that list `node` before `browser` keep their Node build.
- A setup file of its own, before the project's.
- `test.server.deps.inline`: `@vitest/browser*`, `vitest-browser-*` and `@native-dom/vitest/browser`'s own modules, so their imports of `vitest/browser` reach the in-process version. Add any other dependency that imports `vitest/browser`. It also inlines a dependency whose own dependencies Vite resolves to another file (an alias, `resolve.dedupe`, `optimizeDeps.include`, other export conditions), so Node doesn't load a second copy where a browser loads one.
- `test.deps.optimizer.client.enabled`: `true`, unless the project sets it. In Node it bundles only what `optimizeDeps.include` lists, and the plugin merges the project's `optimizeDeps.include` and `exclude` into the client lists. It also works around a Vitest 5.1 bug that drops `screen`, `waitFor` and every query from pre-bundled packages that re-export `@testing-library/dom` (`@solidjs/testing-library`).

### Custom commands

Vitest's built-in `readFile`, `writeFile` and `removeFile` commands work as in Chromium mode: paths relative to the project's root, within `server.fs.allow`.

A project's `test.browser.commands` run once in Vitest's main process, as in Chromium mode, so state they keep (a server they start, a counter) is shared by every test file. Each gets a context with `testPath`, `sessionId` (one per worker), `project` and `triggerCommand`. Arguments and results cross as JSON, as through Vitest's browser RPC. There is no browser provider behind them: `context.provider.name` is `"native-dom"`, and `context.page`, `frame`, `iframe` and `context` throw an `Error` saying they need a real browser.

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

[Reused workers](#reused-workers-isolate-false) work in browser mode too, with the same caveats. They cut Vuetify's and bits-ui's wall time by about a third, but only Vuetify passed the same tests ([benchmarks](https://github.com/Dunqing/native-dom/blob/main/docs/benchmarks.md#changes-that-didnt-help)).

## Internal entry point

`@native-dom/vitest/internal` exports helpers shared with native-dom's other packages and its repository's tooling. It has no compatibility guarantee, so don't import it.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/CONTRIBUTING.md). `pnpm --filter @native-dom/vitest test` runs this package's tests.
