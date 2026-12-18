# Getting started

To try native-dom, switch the environment of one test file or project. What you get:

- Shorter runs. happy-dom took a median 1.19× as long as native-dom across 16 real-world suites, and jsdom 1.52× across 15 ([benchmarks](benchmarks.md#node-mode-real-world-suites), native-dom `c379cb5`). <!-- refresh: benchmarks.md, monitor run 49610150164 -->
- Computed styles from Stylo, and [layout](#layout) for geometry and hit testing when you turn it on.
- CSS transitions and animations that follow Vitest and Jest fake timers.
- [Browser-mode tests](#vitest-browser-mode) in Node, without downloading a browser.

[Why native-dom](why-native-dom.md) has the details and where it loses. The [migration guide](migration.md) lists the differences you may meet.

## Requirements

- Vitest 5 or Jest 30. native-dom doesn't support Vitest 4 or earlier, so upgrade an older Vitest first.
- Node `^22.12.0 || ^24.0.0 || >=26.0.0` (Node 22, 24 and 26).
- On Node 24, use 24.22.0 or later for [realm mode](#realm-mode). Earlier Node 24 releases have a V8 bug that crashes realm workers with SIGSEGV ([nodejs/node#62393](https://github.com/nodejs/node/issues/62393)). Until you upgrade, set `test.execArgv: ["--no-sparkplug"]` ([Node 24 Sparkplug crash](design/realm-mode.md#node-24-sparkplug-crash)).
- macOS, Windows or Linux (glibc and musl), on x64 or arm64. Prebuilt bindings install with the packages, so nothing is compiled on install.

## Install

[Install the packages for your runner](../README.md#install). The commands use pnpm. Substitute `npm install -D` or `yarn add -D` if your project uses npm or Yarn.

On 0.0.x versions, a caret range matches one version: `^0.0.12` means `>=0.0.12 <0.0.13`. A package manager that holds back new releases, such as Yarn's `npmMinimalAgeGate` or pnpm's `minimumReleaseAge`, then can't resolve a version published within its window, and has no older one to fall back on. Pin the previous release, or exempt native-dom's packages (`@native-dom/*` and `vitest-environment-native-dom`) with Yarn's `npmPreapprovedPackages` or pnpm's `minimumReleaseAgeExclude`.

## Vitest

For tests that run on jsdom or happy-dom, add the `nativeDom()` plugin. For browser-mode tests, see [Vitest browser mode](#vitest-browser-mode).

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()]
});
```

The plugin sets `environment: "native-dom"` when the config names no environment; one set in the config, an inline project or a `@vitest-environment` comment wins. It selects [realm mode](#realm-mode) when you haven't chosen a pool. That runs faster and uses more memory: VueUse went from 23.0 s to 8.1 s, and peak memory was a median 1.62× higher across 14 suites ([benchmarks](benchmarks.md#node-mode-real-world-suites)). If CI runs short of memory, set `test.pool: "forks"`. For suites with heavy garbage collection during startup, [Performance tuning](diagnostics.md#young-generation) shows the V8 flags to try.

With another plugin that sets its own pool, such as `@cloudflare/vitest-plugin`, register `nativeDom()` only in the DOM project, or give the other project `extends: false` ([example](../packages/vitest/README.md#with-other-vitest-pool-plugins-for-example-cloudflarevitest-plugin)).

Without the plugin, `environment: "native-dom"` alone works, on Vitest's default pool (`forks`). Vitest loads `vitest-environment-native-dom`, which re-exports the environment from `@native-dom/vitest`. Install both packages.

To try native-dom in just one file, leave the config unchanged and add this comment at the top of that file.

```ts
// @vitest-environment native-dom
```

Options go under `environmentOptions.nativeDom`:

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

An unknown or misspelled option throws a `TypeError` that names the closest one.

## Jest

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment",
  testEnvironmentOptions: { nativeDom: { layout: false } } // optional: layout, url, html
};
```

Jest's global is the window, as with `jest-environment-jsdom`, so `jest.useFakeTimers()` reaches `window.setTimeout` and `jest.spyOn(window, …)` reaches the globals. Packages resolve with the `browser` export condition, as under `jest-environment-jsdom`. The [`@native-dom/jest-environment` README](../packages/jest-environment/README.md) describes setup, teardown and what is shared between the files of a worker.

## Vitest browser mode

`@native-dom/vitest/browser` runs a browser-mode project (`page`, `userEvent`, locators, `expect.element`, `commands` from `vitest/browser`) in Node, without starting a browser. Keep the project's `browser` config and add the plugin:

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

With `test.projects`, add the plugin to the browser project itself. npm and pnpm install the Playwright peer dependency. You can skip the browser download.

The plugin enables layout and browser-mode timeouts. Actions follow Playwright's actionability checks and Chromium's input events. [Screenshots](migration.md#tests-that-stay-on-a-real-browser) require Chromium and throw `NeedsBrowserError` in native-dom.

**Only insert trusted scripts.** When you connect an inline classic script created with `document.createElement("script")`, it runs synchronously with the worker's Node privileges. Scripts in `innerHTML`, modules and external scripts stay inert. See [browser mode](../packages/vitest/README.md#browser-mode).

## Layout

In plain Vitest and Jest environments, boxes start with zero dimensions, `elementFromPoint()` returns `null` and scroll offsets are stored numbers. This preserves the geometry that jsdom tests often expect.

Set `layout: true` in the environment options, `register()` or `new Window()` when you need box sizes, client rects, hit testing or scrolling. Text widths are approximate because the engine uses tables of Chromium's font metrics.

`NATIVE_DOM_LAYOUT=1` or `0` overrides the option for every window. Browser mode requires layout and throws if you set `NATIVE_DOM_LAYOUT=0`.

## Realm mode

A realm is a fresh JavaScript context with its own globals, modules and window. A worker can run many native-dom files, each in its own realm, and reuse compiled code between them.

- **With `nativeDom()` or `nativeDomBrowser()`**, the plugins select `realmPool()` unless you set a pool. It restarts workers as memory grows, and when Vitest picks the worker count (you don't set `maxWorkers`), it limits it to the smallest of one less than the CPUs, the performance cores and one worker per 2,400 MiB of memory ([Worker count](design/realm-mode.md#worker-count)). In ordinary Vitest projects, `realmPool()` gives files marked `// @vitest-environment node` a fresh process even with `isolate: false`. [Browser projects](migration.md#from-vitest-browser-mode) ignore that comment. If you set `isolate: false` and no pool, `nativeDom()` keeps Vitest's `forks` pool: on three suites, `realmPool()` took 1.09-1.88x its wall time ([`isolate: false`](design/realm-mode.md#isolate-false)).
- **With a `// @vitest-environment native-dom` comment** in a project whose environment isn't native-dom's and that sets no `pool`, the file runs on Vitest's default pool, `forks`: `nativeDom()` chooses the pool from the project's environment. The run ends with a [`NATIVE_DOM_REALM_DOCBLOCK` warning](diagnostics.md#native-dom-files-outside-realm-mode) naming those files.
- **With just `environment: "native-dom"`**, Vitest keeps its default pool, `forks`. To use Vitest's own VM pools, set `test.pool` to `"vmThreads"` or `"vmForks"`.

Reusing workers can help when small files spend most of their time loading modules. It can also increase [peak memory](benchmarks.md#realm-mode). Two isolation differences matter when migrating a suite.

- **Shared process state.** A realm-mode worker runs files in one process. A finished file's teardown puts back `process.env`, the working directory and other process state, removes the process listeners its realm owns and Node timers, and restores shared members on `process`, `fs`, `Buffer`, typed arrays, `util.inspect` and `EventEmitter` where it can ([Process state](design/realm-mode.md#process-state)). `process.exit`, the worker's global and Node built-in module state are still shared; a file that replaced or deleted `process.emit` gets native-dom's worker wrapper back. Set `isolate: true` for a fresh process per file, or [register listeners once](migration.md#setup-files-that-add-process-listeners).
- **Different constructors.** Node's errors pass `instanceof Error` inside a VM, but an array or promise from a Node API, such as `fs.readdirSync()` or `fs.promises`, can fail `instanceof Array` or `expect.any(Promise)`, even with `isolate: true`. Set `pool: "forks"` for ordinary Node constructors and leave isolation on for a fresh process per file.

A file that selects happy-dom or jsdom with a `@vitest-environment` comment also runs in a realm under `realmPool()`, with the caveats those environments have on Vitest's `vmThreads` and `vmForks`: a value they create, such as a `Blob`'s `ArrayBuffer` or a `structuredClone` copy, can fail `instanceof` or a constructor check. After each run, `realmPool()` prints one `NATIVE_DOM_REALM_ENVIRONMENT` warning naming those files, or every file when the project's own environment is happy-dom or jsdom. If one fails, remove its comment (or change the project's environment) to use native-dom, or run it in a project with `pool: "forks"`. Hide the warning with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_ENVIRONMENT` ([why](design/realm-mode.md#other-dom-environments)).

To turn off all four realm warnings (`NATIVE_DOM_REALM_LEAK`, `_LEFTOVER`, `_ENVIRONMENT`, `_DOCBLOCK`), pass `suppressRealmWarnings: true` to `nativeDom()` or `nativeDomBrowser()`. It applies to `realmPool()` and to Vitest's `vmThreads` and `vmForks` pools.

If tests start failing or memory grows, compare with `pool: "forks"`. A [`NATIVE_DOM_REALM_LEAK` warning](../packages/vitest/README.md#realm-leak-warning), which prints when retained realms cost a worker memory, identifies files whose realms were still in memory at the check. A later collection may free one. `NATIVE_DOM_VITEST_LEAKS=1` lists every retained realm. See [how to find retained references](diagnostics.md#realms-that-stay-alive).

## Outside a test runner

`@native-dom/runtime` creates windows directly, and `@native-dom/runtime/register` installs a window's globals on `globalThis` for scripts and runners without an environment package. See the [`@native-dom/runtime` README](../packages/runtime/README.md).

## Where to go next

- [Migration guide](migration.md): five steps for moving a suite from jsdom, happy-dom or browser mode, the differences you will meet and the fix for each, and notes per library.
- [Setup and migration for coding agents](agents.md) includes a smoke test and commands to compare runs.
- [Options and environment variables](options.md): every option native-dom reads.
- [Compatibility](compatibility.md): what native-dom follows in Chromium, where it differs on purpose and its known gaps.
