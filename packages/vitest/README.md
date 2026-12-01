# @native-dom/vitest

Vitest environment for `native-dom`.

It supports Vitest 5, the latest major.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md).

This package creates a `Window` from `@native-dom/runtime`, copies compatible host globals such as `Blob`, `URL`, and typed arrays into the window when needed, then installs browser globals for each test environment with the keys and accessors of Vitest's `populateGlobal()`. Host classes that Node loads on first use, such as `Headers`, `Request`, `Response`, and the web streams, stay the global's own until a test reads them, so a test file that doesn't use them doesn't load undici; Node's `Request` then resolves relative URLs against the page's URL, as `fetch` does.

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

## Young generation

Vitest starts a fresh worker for each test file with V8's default 1 MB young generation, so the module loading at the start of every file causes many scavenges, and scavenge time grows with what survives. Add the `nativeDom()` plugin to start workers with `--min-semi-space-size=32 --max-semi-space-size=64`:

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

This cuts garbage collection by about 32% on Nuxt UI's suite (wall time by about 3%) and by 13-18% on Ariakit's (wall time by up to 5%), under both process and thread pools. The cost is up to about 100 MB more peak heap per worker. It helps any DOM environment equally.

- `forks` and `vmForks` (the default is `forks`): the plugin appends the flags to `test.execArgv`, at the root and in each inline project, skipping any flag you already set there or a project inherits, so your own values win. Projects listed by file or glob don't see the root's plugins; add `nativeDom()` to their own configs.
- `threads` and `vmThreads`: Node refuses V8 flags in a worker thread's `execArgv`, but a new thread reads the process's V8 flags, so the plugin sets them in Vitest's main process. Flags Node itself was started with win.
- Opt out with `nativeDom({ youngGeneration: false })`, or leave the plugin out.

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
scroll events, smooth scrolling and scroll snapping. This needs a binding built with the
`layout` feature; with layout on, the environment throws when the binding has none. The
published binding is built without it for now. `NATIVE_DOM_LAYOUT=1` or `0` turns layout
on or off for every window, overriding the option.

## Options

`environmentOptions.nativeDom` also takes `url` (default `http://localhost:3000`) and
`html` (default `<!DOCTYPE html>`), the test document's URL and markup. Every option and
environment variable is listed in [`docs/options.md`](../../docs/options.md).

## Reused workers (`isolate: false`)

By default Vitest gives every test file a fresh worker state: its modules are imported
again and native-dom builds a new window. With `isolate: false`, a worker keeps its modules
and its environment from one file to the next, which saves the module loading that
dominates small test files. The files a worker runs then share one window and one set of
modules, so what one file leaves behind, the next one sees.

Use it only if your suite passes the same tests with it as without: compare the counts
over a few runs, since which files share a worker changes from run to run. Of the suites
native-dom measures, only Vuetify's browser-mode suite did (with `pool: "threads"` and the
reset, 1.6x faster than the default); every other suite shared state between files in its
own modules (see `docs/design/defaults.md`, "Reused workers"). With it,
`@native-dom/vitest/reset` (or `vitest-environment-native-dom/reset`) resets the window's
own state after every file. List it first, so it runs after your setup files' `afterAll`
hooks:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    isolate: false,
    pool: "threads",
    setupFiles: ["vitest-environment-native-dom/reset", "./test/setup.ts"]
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
stay shared, as under `isolate: false`.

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
  `isolate: false` grows just as much. Workers are not recycled: Vitest's `vmMemoryLimit`
  applies only to the vm pools. Lower `maxWorkers` if memory runs short.
- **Vitest versions:** the pool relies on two Vitest 5 internals: it gives its workers the
  pool's name, which Vitest checks before reusing one, and starts each worker with
  `isolate: true`, which makes it reset modules before each file. If a Vitest release
  changes either, every file gets a new worker again, which costs speed but fails nothing.
  The plugin then prints a warning that names the Vitest version at the end of the run, when
  a run with more files than `maxWorkers` started a worker for each file.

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

Native-dom recommends turning on Vitest's client dependency optimizer, which pre-bundles
dependencies so each test file loads fewer, larger modules:

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    deps: { optimizer: { client: { enabled: true } } }
  }
});
```

It changed no test result in any suite native-dom measured, and cut bits-ui's browser-mode
run by 12–13%; Vuetify and tldraw were unchanged. As with any pre-bundling, a dependency
can behave differently bundled, for example in CommonJS interop.

## Profiling

Set `NATIVE_DOM_VITEST_PROFILE=1` to emit setup and teardown timing records to stderr:

```sh
NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run
```

The benchmark harness parses these records to track environment overhead in real-world suites.

## Development

```sh
pnpm --filter @native-dom/vitest build
pnpm --filter @native-dom/vitest typecheck
pnpm --filter @native-dom/vitest test
```
