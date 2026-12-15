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
scroll events, smooth scrolling and scroll snapping. `NATIVE_DOM_LAYOUT=1` or `0` turns layout on or off for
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
- **Pool:** with `nativeDom()` or `nativeDomBrowser()`, a project on native-dom's environment
  that sets no pool runs on [`realmPool()`](#realm-mode). Set `test.pool` (or pass `--pool`)
  to use another one. Without the plugins, keep Vitest's default, `forks`: `threads` didn't
  change wall time, made react-query's tests about 10% slower, and breaks suites that set the
  time zone per process.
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
modules. With `isolate: false`, `@native-dom/vitest/reset` resets the window's own state after every file. List it first,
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

## Realm mode

Realm mode gives each test file its own realm (a `vm` context) in a worker that runs many
files, as Chromium's browser mode gives each file a fresh iframe. Files keep their
isolation: fresh globals, built-ins, modules and window, so nothing a file leaves behind
reaches the next one. Workers and their compiled code are kept, which saves most of the
module loading that dominates small test files. With `nativeDom()` or `nativeDomBrowser()`
it is the default, through [`realmPool()`](#managed-forks-experimental). Without them, pick one
of Vitest's vm pools.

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

With `nativeDomBrowser()`, set `test.pool` the same way in the browser project; the plugin
keeps a pool you set. In native-dom's measurements (4 vCPU), browser-mode suites ran at
0.48-0.82x the wall time of the default pool (before the memory hints below, which add
about 1-3%), with the default's pass counts, and peak memory below Chromium browser mode's on the same machine (base-ui-solid about 2.6 GB
against 3.1 GB, Preact about 0.9 GB against 1.1 GB).

There is nothing else to configure: native-dom keeps the workers' memory down itself,
without V8 flags or Vitest's `vmMemoryLimit` (see
[`docs/design/realm-mode.md`](https://github.com/Dunqing/native-dom/blob/main/docs/design/realm-mode.md)).
Vitest's own caveats for its vm pools apply: Node built-ins and anything loaded outside the
file's context come from the worker's realm, so an `instanceof` check against them can
differ. If a suite's pass counts drop in realm mode, compare with `pool: "forks"`.

Check the exit code and unhandled errors even when every assertion passes. If a lazy
import reports `window is not defined` or `Vite module runner has been closed`, run the
file alone. A component can start an import that outlives the test. Await the component's
ready promise, or try `await vi.dynamicImportSettled()` in the affected test before
unmounting it. Keep the wait local to code that starts the import. A module with
unresolved top-level await can keep the wait pending until the test times out.

### Managed forks (experimental)

`realmPool()` runs each native-dom file in a fresh realm and recycles worker processes when memory
grows. `nativeDom()` and `nativeDomBrowser()` use it for a project on native-dom's
environment that sets no pool, and for each extending inline project that doesn't either.
A pool set in the config or with `--pool` stays; `pool: "forks"` (or `"threads"`) opts a
project out. You can also set it yourself:

```ts
import { nativeDom, realmPool } from "@native-dom/vitest/config";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: { environment: "native-dom", pool: realmPool() }
});
```

A browser project imports it from `@native-dom/vitest/browser` instead:

```ts
import { nativeDomBrowser, realmPool } from "@native-dom/vitest/browser";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: { pool: realmPool() }
});
```

Files that use Vitest's built-in `node` environment, including those marked
`// @vitest-environment node`, run in a fresh regular fork per file, even with
`isolate: false`. They don't share a VM or process with DOM files, so errors from
Node built-ins pass `instanceof Error` in those files.

The pool checks memory between VM files. A single worker restarts at 600 MiB RSS or
400 MiB of used heap. Parallel workers can borrow unused memory from peers to
keep their module caches longer, up to 900 MiB RSS or 600 MiB heap.
Setting `vmMemoryLimit` disables borrowing and replaces only the heap threshold.
For example, `vmMemoryLimit: "768MiB"` still restarts a fork at 600 MiB RSS.
These are not hard limits: a file can exceed them before it ends. Allow room
for the coordinator and reduce `maxWorkers` on memory-constrained machines.
Either plugin keeps explicit worker counts and isolation settings. With Vitest 5.1 in a
single project it uses at most four workers by default. An explicit `isolate: true`
starts a new process per file. Without either plugin, set `isolate: false` for worker
reuse. Each native-dom file still gets its own VM context. As with Vitest's `vmForks`, worker-scoped
fixtures run and tear down once per file, not once per process.

Files in one fork are isolated as in Vitest's `vmForks`: each has its own globals,
module graph and window, but they share the worker's `process` (`process.env`, its
listeners, `cwd()`), Node's built-in modules and native addons. A file that changes
those and doesn't undo it affects the next file in that fork. Keep such suites on the
default pool, or set `isolate: true` for them.

#### Trying fewer native threads in CI

If CI memory is tight and your project uses Vite with Rolldown, try a
single test run with smaller native thread pools. On macOS or Linux,
set the variables for just the Vitest command.

```sh
RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 pnpm exec vitest run
```

For a cross-platform package script, install `cross-env` as a dev dependency
and add a separate script alongside your usual test command.

```json
{
  "scripts": {
    "test:low-memory": "cross-env RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1 vitest run"
  }
}
```

Set the variables before Vitest starts. Vite can load Rolldown before
your project config runs. Other native dependencies in the process and
its children can also read these variables. They leave Vitest's
`maxWorkers` unchanged. Native-dom sets neither variable.

On Base UI Solid's 431-file browser-plugin suite (Linux x64, four CPUs,
Node 26.15.0, Vitest 5.1.0, three managed forks, native-dom `5e8fe1610`),
one matched pair used 9.6% less peak process-tree memory (PSS) and
finished 2.4% faster. Both runs had the same three failures. A repeat
had an extra Dialog failure on the baseline and was excluded. On Preact,
peak memory fell in only two of four pairs.

Alternate several runs with and without the variables under the same
cache and worker settings. Check that test outcomes match. Keep the
limits only if peak memory falls without increasing elapsed or CPU time.

#### Trying managed forks without V8 map retention

If peak memory is high with `realmPool()`, try one run without V8's map
retention. V8 can keep object shapes (maps) from optimized code alive across
garbage collections. Those shapes can keep a finished file's realm alive too.
On Node 26.15.0 we saw this with optimized async functions and `URL` instances
whose prototypes belonged to a finished realm. A later collection reclaimed
those realms, so a warning alone doesn't prove a permanent leak.

See [V8 issue 571157135](https://issues.chromium.org/issues/571157135) and
related reports for [Jest](https://github.com/nodejs/node/issues/66490) and
[Vitest with jsdom](https://github.com/vitest-dev/vitest/issues/11398).
The Vitest plugins leave V8's default alone because the flag affects all code
in the worker and can slow it down.

Check that `node --v8-options` lists `--retain-maps-for-n-gc`, then run:

```sh
vitest run --execArgv=--retain-maps-for-n-gc=0
```

Use this with forks, not worker threads or `NODE_OPTIONS`. Inline Vitest
projects may ignore the CLI argument. In that case, append the flag to the
managed project's `test.execArgv` for the trial, preserving existing arguments.

With one managed fork (macOS arm64, Node 26.15.0, release `7857ca9cc`), median
peak process-tree RSS fell 10% on Bootstrap (browser plugin) and 8% on Radix UI
(DOM). Directus and Element Web (DOM) showed no consistent savings. Across
three alternating pairs per suite, test outcomes matched and median elapsed
time changed by less than 1% in each suite.

Compare peak memory, elapsed time, CPU time and test outcomes over several
runs with and without the flag. Keep the same tests, worker count and cache
conditions. Fewer [realm warnings](#realm-leak-warning) alone don't show that
memory use fell or that a leak is fixed.

#### Trying a smaller V8 heap growth factor

If memory is still tight after reducing `maxWorkers`, you can try letting V8
collect garbage more often in managed forks. Native-dom leaves this choice to
you. First check that `node --v8-options` lists `--heap-growing-percent`.
V8 flags can change between Node releases.

Add the flag to `test.execArgv` in the project that uses `realmPool()`. Keep
any existing arguments in the array. For example, the browser project above
would use this configuration.

```ts
export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    pool: realmPool(),
    execArgv: ["--heap-growing-percent=60"]
  }
});
```

This example applies to forked workers. Avoid putting the flag in
`NODE_OPTIONS` or passing it to worker threads. The value 60 requests a
heap growth factor of 1.6. It sets no memory limit.

On Base UI Solid's 431-file browser-plugin suite (Linux x64, Node 26.15.0,
Vitest 5.1.0, three managed forks, native-dom `83cbb375b`), sampled peak
proportional set size (PSS) across the process tree fell about 8% in
two paired runs. A repeat of the baseline narrowed one difference to 2%.
Both configurations had the same three test failures. In a separate
comparison on the 27-file utilities suite (native-dom `f70b1e22b`),
the median increase in CPU time across paired runs was 7.8%.

Results varied on Directus in ordinary DOM mode (Vitest 5.1.2, native-dom
`2e6b17e6b`, same host and worker count). Peak PSS fell 9.2% in one pair
and rose 0.3% when we reversed the order. All four runs had the same 30
failures and four unhandled rejections.

Run your suite several times with and without the flag, keeping the worker
count and cache conditions the same. Compare test outcomes, retries and
unhandled errors, then check peak memory, elapsed time and CPU time. Remove
the flag if the savings don't justify the cost. Recheck after upgrading Node.

#### Checking Linux transparent huge pages

If a Vitest run uses much more memory than its JavaScript heap, check the
runner process as well as its forks. During a run, replace `PID` below
with the process ID of the Vitest coordinator or one of its workers.

```sh
grep -E '^(Pss|AnonHugePages):' /proc/PID/smaps_rollup
```

`Pss` counts each process's share of resident memory. `AnonHugePages`
reports anonymous memory backed by transparent huge pages. These readings
overlap. A large second number can come from native tools such as Vite's
Rolldown binding, even when the JavaScript heap is small.

If the process loads a build of mimalloc that supports `MIMALLOC_ALLOW_THP`
and the second number is large, try a single run with this setting.

```sh
MIMALLOC_ALLOW_THP=0 pnpm exec vitest run
```

Set it before starting Vitest. A project config can run after Vite has
already initialized the allocator. On Linux the setting can disable
transparent huge pages for the whole process and its descendants. Keep
it scoped to the command. Native-dom does not set it for you.

On Base UI Solid's 431-file browser-plugin suite (Linux x64, Node 26.15.0,
Vitest 5.1.0, three managed forks, native-dom `5e8fe1610`), one matched
pair used 17% less peak process-tree PSS and took 6% longer with 4% more
CPU time. Both runs had the same three failing tests. A second pair
differed on a Dialog assertion and was excluded. Baseline times varied
substantially. Compare several alternating runs with identical test
outcomes, worker counts and cache conditions before keeping this setting.
Check elapsed time and CPU time alongside peak PSS.

### Finding references to finished realms

When migrating to `realmPool()`, run a small selection with this flag in the shell
that starts Vitest:

```sh
NATIVE_DOM_VITEST_RETENTION=1 pnpm exec vitest run --maxWorkers=1
```

Look for `[native-dom:realm-retention]` JSON lines on stderr. Each names a test
`file` and reports worker references to its realm at environment teardown.
`listeners` groups surviving process listener slots by registration site, with a
count per event in `events`. A `project` site is under the Vitest project root.
For a `dependency` site, `packages` lists packages on the synchronous stack,
nearest first. `projectFrame`, when present, is the first project caller, not
necessarily the code responsible. Positions are in executed code, before source
mapping. Missing or ambiguous sites are `unknown`.

`properties` lists functions or accessors on shared `process` and `fs` objects.
These have no assignment stack: don't attribute them to a listener's package.
A line means a reference existed **then**, not that a realm leaked permanently,
how much memory it used, or that it caused a worker restart. `truncated` means
coverage was incomplete, even if both lists are empty. Silence doesn't rule out
other references. This is separate from Vitest's `detectAsyncLeaks` for pending
async resources and `NATIVE_DOM_VITEST_LEFTOVERS` for window tasks.

Remove listeners your code owns with the same callback in fixture cleanup or
`afterAll`. For a dependency, check its disposal API and whether the test loaded
a Node entry or executed a worker asset that the app loads by URL. Verify behavior
before changing resolution. Don't clear all listeners or undo shared patches
blindly. The diagnostic never does either. It adds a temporary `newListener`
observer and captures stacks, so leave it off for normal runs and benchmarks.

### Realm leak warning

In realm mode (`vmThreads`, `vmForks` or `realmPool()`), a worker keeps a weak
reference to each finished file's realm. If a realm is still in memory three files
and two major garbage collections after its teardown, the worker prints one Node
warning with code `NATIVE_DOM_REALM_LEAK` naming that file, and stops after three
per worker. A warning means the realm was still alive at that check. A later
collection may still reclaim it. [V8 map retention](#trying-managed-forks-without-v8-map-retention)
can delay collection even after teardown. If memory keeps growing, run
the named file with `NATIVE_DOM_VITEST_RETENTION=1` or take a heap snapshot to find
what still holds it. Hide the warning with
`NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_LEAK`.

At teardown native-dom closes the realm's `BroadcastChannel`s and both ports of
its `MessageChannel`s. It also tracks ports transferred with the realm's
`structuredClone`. A listener on an open port can keep the whole file alive.
Native-dom removes abort listeners the realm added to its `AbortController` and
`Request` signals. It also detaches the realm's listeners from signals it created
with `AbortSignal.timeout()`.
Node otherwise keeps those callbacks and their realm alive until the timeout fires.
The timeout itself and listeners from other realms remain active.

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

- Layout is always on; the plugin throws on `NATIVE_DOM_LAYOUT=0`.
- Actions wait for Playwright's actionability checks on the located element, up to the action timeout (the `timeout` option, else `providerOptions.actionTimeout`, else what is left of the test's timeout, as in Chromium mode): clicks and hovers until it is visible, enabled (clicks) and is the element hit at the action point, `fill()` and `clear()` until it is visible, enabled and editable, `selectOptions()` until it is visible and enabled. An action that times out fails without acting, as in Chromium; `force: true` skips the checks.
- Clicks and hovers happen at the element's center (or the `position` you pass), on the element hit there, with `clientX`/`clientY` and the held modifier keys set.
- Pointer input follows Chromium's order: `pointerout`, `pointerleave` (inner to outer), `pointerover`, `pointerenter` (outer to inner), then the mouse equivalents, then the move events; a press focuses the nearest click-focusable ancestor; `click` is a `PointerEvent` on the nearest common ancestor of the press and the release; `dblClick()` and `tripleClick()` send Chromium's click counts in `detail`; a disabled form control gets the pointer events but no mouse events or clicks.
- The keyboard handles Chromium's editing shortcuts: `ControlOrMeta+V`, `+X` and `+C` paste, cut and copy through the clipboard (so `userEvent.paste()` works), and `Control+Backspace`/`Delete` delete a word.
- Each test file starts at `test.browser.viewport` (Vitest's default is 414×896), the size Vitest gives the tester iframe in Chromium; `page.viewport()` resizes the window and re-evaluates media queries.
- `setTimeout()` and `setInterval()` return integer ids, as in Chromium, not the Node `Timeout` objects of the plain environment. The window's `fetch()` then uses a timer-free undici Agent, without undici's connect, headers and body timeouts or kept-alive connections; a dispatcher your suite installs globally is used as it is.
- CSS that a test imports is processed, as a browser loads it.
- The test window starts unfocused, like Vitest's tester iframe in Chromium. `window.parent` and `window.top` expose the same local parent document's window. Focusing an input there blurs the tester. `window.focus()` returns focus to the tester without moving the pointer. The parent is created on demand. It does not run Vitest's UI.
- The browser plugin runs inline classic scripts created with `document.createElement("script")` when inserted into the test document. They run synchronously with the test worker's Node privileges. Only insert trusted code. Scripts parsed by `innerHTML`, external scripts and modules stay inert. The plain environment still leaves scripts inert by default.

- `userEvent.dragAndDrop()` presses at the source's action point, moves to the target's and releases there, as Playwright's `dragTo`. A press on a draggable element (`draggable="true"`, an image, a link) starts HTML drag and drop in Chromium's order: `dragstart`, the mouse pointer's `pointercancel`, `drag`, `dragenter` and `dragover`, then `drop` (when a `dragover` was cancelled) and `dragend`.
- `cdp()` returns a session that runs `Input.dispatchMouseEvent`, `Input.dispatchTouchEvent` and `HeapProfiler.collectGarbage` in process. Mouse and touch input hit-test the point (the tester's client coordinates, with no offset or scaling), dispatch trusted events in Chromium's order, and for touch follow Chromium's gestures: the touch slop, the `pointercancel` when the element's `touch-action` lets the browser pan, and a tap's mouse events and `click`. Touch events are cancelable whether or not the page's listeners are passive. `HeapProfiler.collectGarbage` runs a full garbage collection. Other methods throw `NeedsBrowserError`, and no CDP events are emitted.

Screenshots and `toMatchScreenshot()` need a real browser and throw `NeedsBrowserError`.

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
- `test.pool`: [`realmPool()`](#managed-forks-experimental), unless the project sets one. Before 2026-12-14 it was `"threads"`, which you can set to go back.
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
`isolate: false` avoids it, at the cost of isolation between files. In a rough trial (2 runs per side, 4 cores; fate `8b56e25`,
native-dom main `be2f490`, release `--features layout` binding), 31 files ran in:

| Side                                   | Wall         |
| -------------------------------------- | ------------ |
| Chromium                               | 4.3 s, 4.2 s |
| `nativeDomBrowser()`, default          | 5.2 s, 5.5 s |
| `nativeDomBrowser()`, `isolate: false` | 1.7 s, 1.8 s |

A CPU profile of the default put about 50% of each file's time on waiting for the main
process's module RPC, about 20% on reloading modules in the fresh worker, and 3-4% on
native-dom's setup. Every side passed all 168 tests.

`isolate: false` with `pool: "threads"` and the per-file reset from `@native-dom/vitest/reset` works in browser mode too; it is optional. List the reset first among the project's `test.setupFiles` (see "Reused workers" above). It cut the wall time of the Vuetify and bits-ui browser-mode suites by about a third, but only Vuetify passed the same tests as with isolation: libraries that register test hooks when a module loads (`vitest-browser-svelte`'s cleanup, Testing Library adapters) do so for the first file of each worker only, and need them registered again in a setup file. Compare pass counts over a few runs before relying on it.

## Internal entry point

`@native-dom/vitest/internal` exports helpers shared with native-dom's other packages and
its repository's tooling. It has no compatibility guarantee; don't import it.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md).
`pnpm --filter @native-dom/vitest test` runs this package's tests.
