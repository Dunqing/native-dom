# Public API

What each published package exports, and why the surface is this small. Applied in
0.0.11; the user-facing changes from 0.0.10 are in
[Packages merged in 0.0.11](../migration.md#packages-merged-in-0011).

## Decisions

- **One package per test runner.** `@native-dom/vitest` (environment, plugin, reset,
  browser mode) and `@native-dom/jest-environment`. Browser mode is a subpath of the
  Vitest package, not a package of its own, and the global installer is a subpath of the
  runtime (`@native-dom/runtime/register`; `@native-dom/register` gets no further
  releases).
- **The runtime exports the DOM, nothing else.** Every export is an API to keep stable,
  so helpers that exist only for sibling packages and this repository's tooling (window
  reset, layout checks, runtime stats, input-value helpers) live under `./internal`
  entry points with no compatibility guarantee. Users get runtime stats through
  `NATIVE_DOM_RUNTIME_STATS=1`.
- **`vitest-environment-native-dom` stays.** Vitest resolves `environment: "native-dom"`
  and a `@vitest-environment native-dom` docblock as that package name, in three places
  in Vitest 5.1.1, one of them (`loadNativeEnvironment`, through `import.meta.resolve`)
  out of reach of any Vite plugin. Without the alias, users would set `environment` to a
  file path. It is one line: `export { default } from "@native-dom/vitest";`.
- **Browser mode's peers are optional.** `@vitest/browser` and
  `@vitest/browser-playwright` are optional peers of `@native-dom/vitest`; only `./browser`
  loads them, and `nativeDomBrowser()` throws an error naming the missing one. `.` and
  `./config` must not import them, which `test:consumer` checks by loading both without
  them installed. Browser mode needs neither `@testing-library/user-event` nor
  `@testing-library/dom` (see [editing.md](editing.md)).
- **`@native-dom/native-core` is internal.** The runtime loads it; its JavaScript API
  carries no compatibility guarantee.
- **No migration CLI.** A `native-dom compare` command that ran a suite under its old
  environment and under native-dom was removed before it was published: the runtime
  reports unsupported cases itself, with errors where they happen
  ([Errors for unsupported APIs](../migration.md#errors-for-unsupported-apis)). CLI code
  stays out of the environment packages.

## Exports

| Package / entry                       | Exports                                                                                                                                                         |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@native-dom/runtime`                 | `Window`, every DOM class and constructor (`Document`, `Node`, `Element`, the `HTML*`/`SVG*` classes, events, observers, …), and the DOM init and option types. |
| `@native-dom/runtime/register`        | `register()`, `unregister()`, `createWindowGlobals()`, type `RegisterOptions`.                                                                                  |
| `@native-dom/runtime/internal`        | Internal: window reset, option and layout binding checks, host-global helpers, input-value helpers, runtime stats, `nativeDomGlobalNames`.                      |
| `@native-dom/vitest`                  | `default` and `environment`: the Vitest environment.                                                                                                            |
| `@native-dom/vitest/config`           | `nativeDom()`, type `NativeDomPluginOptions`.                                                                                                                   |
| `@native-dom/vitest/reset`            | A setup file.                                                                                                                                                   |
| `@native-dom/vitest/browser`          | `nativeDomBrowser()`, `default`.                                                                                                                                |
| `@native-dom/vitest/browser/commands` | `registerCommands`, `clickAtPoint`, `resolveSelector`, `pointAt`, `hitsElement`, `realSetTimeout`, `nativeWindowApi`, `NeedsBrowserError`.                      |
| `@native-dom/vitest/internal`         | Internal: `installWindowGlobals`, the file-reset hooks, the young-generation flags.                                                                             |
| `vitest-environment-native-dom`       | `default`: the environment, re-exported.                                                                                                                        |
| `@native-dom/jest-environment`        | `default`: `NativeDomEnvironment`.                                                                                                                              |

`./browser/commands` re-exports from the same `commands.ts` module the plugin's context
imports, so a setup file and the plugin share one command registry.

## Implementation notes

- One runtime instance for three entries. The runtime ships as a classic script compiled
  with a V8 code cache ([Code caching](performance.md#code-caching)), so `./register` and
  `./internal` can't be bundles of their own: each would carry a copy of the runtime.
  `vp pack` builds `src/index.ts`, `src/register.ts` and `src/internal.ts` together,
  Rolldown puts the runtime in a chunk the three entries import, and
  `build/script-bundle.mjs` turns that chunk into `index.script.js`, leaving an ESM module
  under the chunk's name that loads it.
- `internal.ts` imports `index.ts` first: the runtime's modules import each other in a
  cycle through it, and loading another module first broke class definitions in source
  runs.
- `@native-dom/vitest`'s environment is `src/node/environment.ts`, re-exported by
  `src/index.ts`, so `installWindowGlobals` can be on `./internal` without being on `.`;
  `dist/index.js` stays the environment file, which the real-world harness loads by path.
  The young-generation flags are in `src/node/young-generation.ts` for the same reason.
- Browser mode builds with a second `vp pack` into `dist/browser` (`--root src/browser`),
  so its shared chunks stay under `dist/browser/`, which `nativeDomBrowser()` inlines
  through Vite. The test environment it sets is the package's own `dist/index.js`,
  resolved relative to the plugin, not by package name.
- `nativeDom()` still recognizes the removed `vitest-environment-native-dom/reset`
  specifier in `setupFiles`, so it is deduplicated rather than loaded.
- `packages/vitest` runs its tests as two Vitest projects: `environment`, and `browser`
  with `NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT=1`, since the environment's own layout test needs
  that variable unset.

## Pending

- After the 0.0.11 release (an outward action that needs its own approval): `npm deprecate
  @native-dom/register "moved to @native-dom/runtime/register"`.
