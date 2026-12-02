# Public API consolidation

Status: decided 2026-12-01 (the user approved the plan below with its three
recommended choices: `@native-dom/cli` stays in the repository as a private
package, out of the release (superseded the same day: the package was removed,
see [CLI](#native-domcli)); `@testing-library/user-event` and `/dom` are
optional peers of `@native-dom/vitest`; the runtime stats helpers move to
`@native-dom/runtime/internal`) and applied for 0.0.11. The inventory was
measured against main 91365b8. [Implementation notes](#implementation-notes)
records where the code differs from the plan's wording.

## Why

Users today pick between seven published packages, and several of them export
helpers that exist only so sibling packages can share code (`resetWindow`,
`checkLayoutBinding`, ...). Every such export is an API we would have to keep
stable. The goal: one package per test runner, a runtime with only the DOM, and
internal wiring behind explicitly internal entry points.

What is on npm today (checked with `npm view`, 2026-12-01):

| Package                                                                                                                              | Published        |
| ------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| `@native-dom/runtime`, `@native-dom/register`, `@native-dom/vitest`, `vitest-environment-native-dom`, `@native-dom/jest-environment` | 0.0.2 to 0.0.10  |
| `@native-dom/native-core` (+ 8 platform packages)                                                                                    | 0.0.1 to 0.0.10  |
| `@native-dom/vitest-browser`, `@native-dom/cli`                                                                                      | never (npm E404) |

So folding in `@native-dom/vitest-browser` and dropping `@native-dom/cli` from
the release break no installed user; removing `@native-dom/register` and the
runtime helpers does.

## Packages after the change

| Package                                   | After                                                                                    |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| `@native-dom/vitest`                      | The main package: environment, `nativeDom()` config plugin, browser mode at `./browser`. |
| `@native-dom/jest-environment`            | Unchanged surface; depends on `@native-dom/runtime` instead of `@native-dom/register`.   |
| `@native-dom/runtime`                     | `Window` and the DOM classes, plus `./register`. Helpers move to `./internal`.           |
| `@native-dom/native-core` + platform pkgs | Unchanged; README says internal (loaded by the runtime, no API guarantees).              |
| `vitest-environment-native-dom`           | One-line alias, kept: Vitest needs it for `environment: "native-dom"` (see below).       |
| `@native-dom/register`                    | Removed (folded into `@native-dom/runtime/register`); deprecated on npm after release.   |
| `@native-dom/vitest-browser`              | Removed (folded into `@native-dom/vitest/browser`); never published.                     |
| `@native-dom/cli`                         | Removed from the repository; never published (see [CLI](#native-domcli)).                |

## Before and after, per package

"Internal" below means: exported from an `./internal` subpath that the README
marks as having no compatibility guarantee, for sibling packages and this
repository's tooling. It is not documented for users.

### `@native-dom/runtime`

Exports map before: `.`, `./package.json`. After: `.`, `./register`,
`./internal`, `./package.json`.

`.` keeps every DOM class and constructor (`Window`, `Document`, `Node`,
`Element`, the `HTML*`/`SVG*` classes, events, observers, `FileReader`,
`XMLSerializer`, `VisualViewport`, `KeyframeEffect`, `XMLHttpRequestUpload`,
...: 266 value exports) and the DOM init/option types (`WindowOptions`,
`EventInit` and the other `*Init` types, `MutationObserverInit`,
`ShadowRootInit`, `FormDataEntryValue`, `HappyDOMDetachedWindowAPI`, ...).

Leaves `.` (value exports, with who imports each today):

| Export                                                                                        | Imported by                                                                                                     | After                                                               |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `resetWindow`, type `WindowPendingTasks`                                                      | `packages/vitest/src/index.ts`                                                                                  | `./internal`                                                        |
| `checkLayoutBinding`                                                                          | `packages/vitest/src/index.ts`, `packages/register/src/index.ts`, `packages/vitest-browser/src/layout-check.ts` | `./internal`                                                        |
| `hostLazyGlobalNames`                                                                         | `packages/vitest/src/index.ts` (and its test)                                                                   | `./internal`                                                        |
| `isUntouchedHostGlobal`                                                                       | `packages/vitest/src/index.ts`                                                                                  | `./internal`                                                        |
| `sharedHTMLElementMember`                                                                     | nobody outside `runtime/src`                                                                                    | not exported                                                        |
| `inputDateIsoWeek`, `inputIsoWeekDate`, `sanitizeInputValue`                                  | `scripts/happy-dom-upstream-compat.mjs` (the happy-dom upstream shim)                                           | `./internal`                                                        |
| `getRuntimeStats`, `resetRuntimeStats`, `setRuntimeStatsEnabled`, type `RuntimeStatsSnapshot` | `packages/vitest/src/index.ts`, `packages/bench/src/microbench.ts`; listed in the runtime README                | `./internal` (users get stats through `NATIVE_DOM_RUNTIME_STATS=1`) |
| type `NodeId`                                                                                 | nobody outside `runtime/src` (the Rust `NodeId` hits are unrelated)                                             | not exported                                                        |

No real-world suite config, browser-mode project config, `docs/` page or
README example imports any of these.

New `./register` (from `@native-dom/register`): `register()`, `unregister()`,
`createWindowGlobals()`, type `RegisterOptions`. `nativeDomGlobalNames`
(imported only by register's own test) moves to `./internal`.

### `@native-dom/register` (removed)

Before: `.` with `register`, `unregister`, `createWindowGlobals`,
`nativeDomGlobalNames`, `RegisterOptions`. After: `@native-dom/runtime/register`
as above.

Imported by: `packages/jest-environment/src/index.ts` (`createWindowGlobals`,
`RegisterOptions`), `packages/bench` (Testing Library smoke tests,
`vitest.config.ts` alias, `realworld-native-dom.ts` install list),
`vite.config.ts` alias, `scripts/smoke-published.mjs`, the root README and
`docs/options.md`.

### `@native-dom/vitest`

Exports map before: `.`, `./reset`, `./config`, `./package.json`. After: `.`,
`./reset`, `./config`, `./browser`, `./browser/commands`, `./internal`,
`./package.json`.

| Entry                | Before                                                                                                                     | After                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.`                  | `default`, `environment`, `installWindowGlobals`, `fileResetKey`, `registerFileReset`, types `FileReset`, `FileResetHooks` | `default`, `environment`                                                                                                                                              |
| `./config`           | `nativeDom`, `NativeDomPluginOptions`, `youngGenerationFlags`, `missingYoungGenerationFlags`                               | `nativeDom`, `NativeDomPluginOptions`                                                                                                                                 |
| `./reset`            | setup file                                                                                                                 | unchanged                                                                                                                                                             |
| `./browser`          | (was `@native-dom/vitest-browser`) `nativeDomBrowser`, `default`                                                           | `nativeDomBrowser`, `default`                                                                                                                                         |
| `./browser/commands` | (was `@native-dom/vitest-browser/commands`, 19 value exports)                                                              | the 8 the README documents: `registerCommands`, `clickAtPoint`, `resolveSelector`, `pointAt`, `hitsElement`, `realSetTimeout`, `nativeWindowApi`, `NeedsBrowserError` |
| `./internal`         | —                                                                                                                          | `installWindowGlobals`, `fileResetKey`, `registerFileReset`, `FileReset`, `FileResetHooks`, `youngGenerationFlags`, `missingYoungGenerationFlags`                     |

Who imports what leaves:

- `installWindowGlobals`: `packages/bench/src/wpt/worker.ts`.
- `fileResetKey`, `registerFileReset`, `FileReset*`: `packages/vitest/src/reset.ts`,
  `packages/vitest-environment/src/reset.ts` (removed, see below), the vitest test.
- `youngGenerationFlags`, `missingYoungGenerationFlags`: `packages/vitest/src/config.test.ts` only.
- `@native-dom/vitest-browser/commands` exports that become internal (`resetUser`,
  `ELEMENT_ENGINE`, `installLocators`, `createLocator`, `locatorsInstalled`,
  `elementSelector`, `generatedSelector`, `waitForSelector`, `wordDeletionRange`,
  `caretDestination`, `dispatchCommand`): imported only
  by the package's own `context.ts`, `locators.ts`, `setup.ts` and tests. The
  research Vuetify commands file (`research/browser-mode/scripts/perf/t58/configs/vuetify/vuetify-commands.ts`)
  uses only documented ones.
- `@native-dom/vitest-browser/context` and `./setup`: no importer by specifier; the
  plugin loads them by file path (`ownModule()`), so they leave the exports map.

`./browser/commands` is a public re-export file over the same `commands.ts`
module the plugin's `context.ts` imports, so a setup file and the plugin still
share one command registry.

Dependencies of `@native-dom/vitest` after: `@native-dom/runtime`. Peers:
`vitest` (required); `@vitest/browser`, `@vitest/browser-playwright`,
`@testing-library/user-event`, `@testing-library/dom` (all optional, needed
only for `./browser`; `nativeDomBrowser()` already throws a named error when
`@vitest/browser-playwright` is missing and gets the same for user-event).
Superseded by t189 (2026-12-02): browser mode no longer uses user-event, and
both Testing Library peers were dropped (see [editing.md](editing.md)).
`.` and `./config` must not import any of them, which the consumer smoke checks
by installing without them.

Decided: optional peers. The two Testing Library packages were regular
dependencies of `@native-dom/vitest-browser`; as dependencies of
`@native-dom/vitest` they would add about 4 MB to every jsdom-replacement
install. The alternative was regular dependencies (one less install step for
browser-mode users).

### `vitest-environment-native-dom`

Kept, because Vitest resolves `environment: "native-dom"` (and a
`@vitest-environment native-dom` docblock) as the package
`vitest-environment-native-dom`. Vitest 5.1.1 does this in three places,
including `loadNativeEnvironment` with `import.meta.resolve`, which no Vite
plugin can intercept, so `nativeDom()` cannot replace the package. Without it,
users would have to set `environment` to a file path
(`./node_modules/@native-dom/vitest/dist/index.js`), as the real-world harness
does.

Before: `.` (`default`, `environment`), `./reset`. After: `.` only, one line:
`export { default } from "@native-dom/vitest";`. `./reset` goes (use
`@native-dom/vitest/reset`; `nativeDom()` already accepts both and will keep
accepting the old specifier in `setupFiles` so it is deduplicated, not loaded).

### `@native-dom/jest-environment`

Unchanged: `.` default export `NativeDomEnvironment`. Dependency
`@native-dom/register` becomes `@native-dom/runtime`.

### `@native-dom/native-core` and platform packages

Unchanged exports. The README states it is internal: loaded by
`@native-dom/runtime`, its JavaScript API carries no compatibility guarantee,
and users install it only through the runtime.

### `@native-dom/cli`

Today: bin `native-dom` with one command, `native-dom compare`, and an export
`./wrap` that only the CLI itself loads (by file path, so it can go). What it
does: runs a Vitest suite under its current environment (jsdom, happy-dom or
browser mode) and under native-dom, reruns the files that differ with the
layout, box and hit passes, groups the differing tests by cause with a link to
the matching migration fix, and with `--split` writes a config that keeps the
differing files on the old environment. Nothing in the repository's harnesses,
the real-world suites or the browser-mode research uses it; only its own tests.
It was never published.

Options:

1. Keep it in the repository as a private package (`"private": true`), out of
   the release; `docs/migration.md` mentions it as a tool you can run from a
   checkout. No npm package to maintain. (Chosen: it costs nothing now and
   can be published later without a rename.)
2. Publish it as an optional migration tool, `@native-dom/cli`, with its peer
   switched from `@native-dom/vitest-browser` to `@native-dom/vitest`.
3. Remove it.

Folding the command into `@native-dom/vitest` as a bin is ruled out:
`docs/design/defaults.md` keeps CLI code out of the environment packages.

Update 2026-12-01: option 3 replaced option 1. The user said they don't need
it: the runtime can report unsupported cases itself by throwing errors where
they happen. `packages/cli` and its references (workspace, lockfile,
`pack:js:check`, `packages.yml`, docs) were removed. How the runtime reports
those cases is a separate question.

## Migration note (for `docs/migration.md` and the release notes)

> ### Packages merged in 0.0.11
>
> - Browser mode moved into `@native-dom/vitest`. Replace
>   `import { nativeDomBrowser } from "@native-dom/vitest-browser"` with
>   `import { nativeDomBrowser } from "@native-dom/vitest/browser"`, and
>   `@native-dom/vitest-browser/commands` with
>   `@native-dom/vitest/browser/commands`. Install `@vitest/browser-playwright`
>   yourself; it is an optional peer now (t189 dropped `@testing-library/user-event`
>   and `/dom`, which browser mode no longer uses).
> - `@native-dom/register` moved into the runtime:
>   `import { register, unregister } from "@native-dom/runtime/register"`.
>   Uninstall `@native-dom/register`; it gets no further releases.
> - `vitest-environment-native-dom/reset` was removed; use
>   `@native-dom/vitest/reset`.
> - `@native-dom/runtime` no longer exports `resetWindow`, `checkLayoutBinding`,
>   `hostLazyGlobalNames`, `isUntouchedHostGlobal`, `sharedHTMLElementMember`,
>   `inputDateIsoWeek`, `inputIsoWeekDate`, `sanitizeInputValue`, or the runtime
>   stats functions. They were internal; for stats set
>   `NATIVE_DOM_RUNTIME_STATS=1`.
> - `@native-dom/vitest` no longer exports `installWindowGlobals`,
>   `registerFileReset` or `fileResetKey`, and `@native-dom/vitest/config` no
>   longer exports `youngGenerationFlags` or `missingYoungGenerationFlags`.
>   `nativeDom()` still applies the flags.

## Step 2 change list (as planned)

Packages:

- `packages/vitest-browser/src/*` moves to `packages/vitest/src/browser/`;
  `packages/vitest-browser` is deleted. `layout-check.ts` resolves the runtime
  directly instead of through `@native-dom/vitest/package.json`. New
  `src/browser/commands-public.ts` (the 8 documented exports).
- `packages/register/src/*` moves to `packages/runtime/src/register.ts` (tests
  with it); `packages/register` is deleted.
- New `src/internal.ts` in runtime and vitest; the moved helpers re-exported
  there, removed from `index.ts`. `sharedHTMLElementMember` and `NodeId` lose
  `export` where nothing else needs them.
- `packages/vitest/package.json`: exports map and peers as above;
  `packages/runtime/package.json`: exports map; `packages/jest-environment`:
  dependency and import; `packages/vitest-environment`: drop `./reset` and
  `src/reset.ts`; `packages/cli`: per the chosen option (option 1:
  `"private": true`, drop `./wrap`, peer to `@native-dom/vitest`, imports in
  `classify.ts`, `compare.ts`, `split.ts`, `wrap.ts`, fixtures).
- `nativeDom()`'s reset specifier set keeps `vitest-environment-native-dom/reset`
  for deduplication; `nativeDomBrowser()`'s `test.environment` default resolves
  `@native-dom/vitest` from itself.
- Runtime messages that name `@native-dom/vitest-browser` or
  `@native-dom/register` (`window-options.ts`, vitest `index.ts`, register's
  layout message, `vitest-internals.ts`) name the new entry points.
  `environmentOptions["@native-dom/vitest-browser"]` (internal channel) is
  renamed to `"@native-dom/vitest/browser"`.

Release and CI:

- `package.json` scripts `release:packages`, `release:packages:pack`,
  `pack:js:check`: drop register and vitest-browser (and cli under option 1);
  `pack:js:check` packs the new vitest entries (`src/browser/index.ts`,
  `src/internal.ts`) and runtime's `src/register.ts`, `src/internal.ts`.
- `scripts/release-unified.mjs`: the version file list loses
  `packages/register`, `packages/vitest-browser` (and `packages/cli` under 1).
- `.github/workflows/packages.yml`: the `paths` filters, typecheck/test/build
  steps, pack dry run, release-tag validation list, pack, publish, npm
  propagation wait, and GitHub release text all lose the same packages.
  `native-core.yml` is unaffected.
- `scripts/smoke-published.mjs`: package list and imports
  (`@native-dom/runtime/register`, `@native-dom/vitest/browser`).
- `packages/bench/src/vitest-environment-consumer-smoke.ts` (`test:consumer`):
  packs and installs runtime, vitest, the alias and jest-environment; adds a
  case that `.` and `./config` load without the optional browser peers.
- After release (outward, needs separate approval): `npm deprecate
  @native-dom/register "moved to @native-dom/runtime/register"`.

Harness configs and research setups:

- `vite.config.ts` and `packages/bench/vitest.config.ts` aliases: drop
  `@native-dom/register`, add `@native-dom/runtime/register`,
  `@native-dom/runtime/internal`, `@native-dom/vitest/internal`.
- `packages/bench`: `realworld-native-dom.ts` install and link lists drop
  `@native-dom/register`; Testing Library smoke tests import
  `@native-dom/runtime/register`; `wpt/worker.ts` imports
  `@native-dom/vitest/internal`; `microbench.ts` imports
  `@native-dom/runtime/internal`; `package.json` deps. The real-world suite
  configs (`benchmarks/realworld-configs/*`) take the environment path from
  `NATIVE_DOM_REALWORLD_ENVIRONMENT` (`@native-dom/vitest/dist/index.js`),
  which doesn't change.
- `scripts/happy-dom-upstream-compat.mjs`: the shim reads the three input
  helpers from `@native-dom/runtime/internal`.
- `research/browser-mode-on-native-dom`: `scripts/perf/t58/install.sh` installs
  without `@native-dom/vitest-browser` and prints
  `@native-dom/vitest/dist/browser/index.js`; the t58/t62 package configs alias
  `@native-dom/vitest/browser/commands`; the README and `run-suite.sh` mention
  `ND_BROWSER_PACKAGE` with the new path. Pushed to that research branch, not
  main.

Docs: root README (package map, examples), each package README (the folded
ones merged into `packages/vitest/README.md` "Browser mode" and
`packages/runtime/README.md` "register"), `docs/options.md`,
`docs/migration.md` (install lines, the note above),
`docs/design/defaults.md` and `docs/design/vitest-integration.md` mentions,
`tests/compat/happy-dom/CHECKLIST.md`.

Verification for step 2: the gate in `AGENTS.md`, `native-core.yml` steps,
`release:packages:pack`, `test:consumer`, the real-world suites
(`bench:real`) and both browser-mode projects in package mode (Vuetify and
bits-ui pass counts against the last recorded ones). Versions and tags stay as
they are (release on hold).

## Implementation notes

Where the code differs from the wording above, and why:

- One runtime instance for three entries. The runtime ships as a classic script
  compiled with a V8 code cache ([Code caching](performance.md#code-caching)),
  so `./register` and `./internal` can't be bundles of their own: they would
  each carry a copy of the runtime. `vp pack` builds `src/index.ts`,
  `src/register.ts` and `src/internal.ts` together, Rolldown puts the runtime
  in a chunk the three entries import, and `build/script-bundle.mjs` turns that
  chunk (instead of `dist/index.js`) into `index.script.js`, leaving an ESM
  module under the chunk's name that loads it.
- `sharedHTMLElementMember` and `NodeId` are imported by other runtime modules,
  so they moved out of `index.ts` instead of losing `export`:
  `src/shared-html-element-members.ts` (the descriptor map `index.ts` fills)
  and `src/node-id.ts`. `register.ts` re-exports the public part of
  `src/register-globals.ts` (the former `@native-dom/register` source), which
  also holds `nativeDomGlobalNames` for `./internal`. `internal.ts` imports
  `index.ts` first: the runtime's modules import each other in a cycle through
  it, and loading another module first broke class definitions in source runs.
- `@native-dom/vitest`'s environment moved from `src/index.ts` to
  `src/environment.ts`, so `installWindowGlobals` can be exported to
  `./internal` without being on `.`; `src/index.ts` re-exports `default` and
  `environment`, and `dist/index.js` stays the environment file (the real-world
  harness loads it by path). The young-generation flags moved from `config.ts`
  to `src/young-generation.ts` for the same reason.
- Browser mode builds with a second `vp pack` into `dist/browser`
  (`--root src/browser`), so its shared chunks stay under `dist/browser/`, which
  `nativeDomBrowser()` inlines through Vite (`/@native-dom/vitest/dist/browser/`).
  The test environment it sets is the package's own `dist/index.js`, resolved
  relative to the plugin, not by package name.
- The optional peers' ranges are `catalogs.peer` entries (`>=10.4.0 <11` and
  `>=14.6.0 <15`), not the exact versions the workspace installs.
- `packages/vitest` runs its tests as two Vitest projects: `environment`, and
  `browser` with `NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT=1` (as the old package's
  config set), since the environment's own layout test needs that variable
  unset.
- `@native-dom/cli` was later removed (see [CLI](#native-domcli)).
