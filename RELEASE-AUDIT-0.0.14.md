# native-dom release audit: v0.0.13 to main `b8c046e`

Audited 2026-12-18 ~14:00-15:00 UTC (t848), read-only on product code, in `/home/user/native-dom` at `46c7b858` and then `b8c046e7`.

- Last release: `native-core-v0.0.13` / `packages-v0.0.13` at `20391d90` (`release: native-dom v0.0.13`, 2026-12-17 05:24 UTC). npm has 0.0.13 for every package.
- Audited head: origin/main `b8c046e7` (`fix(native-core): lay out images at the natural size they loaded`, t849), 26 commits after the tag. Most checks ran on `46c7b858`, the head before t849 landed; section 6 covers `b8c046e`.
- Nothing was tagged, pushed to main, published or released. Research data: `wip/perf-2-t848` (`research/t848/`).

## Summary

- **Recommended version: 0.0.14, but not from `b8c046e`.** **Release blocker (found by t850, fix in t851):** `266deb5` `perf(native-core): hand out link mirror chunks of 256 nodes` makes CKEditor's `content_embed_caret` (Trilium `30d9a544`, browser mode) fail 28 of 29 tests: the first test's `insertBefore` throws `NotFoundError` ("not a child of this node") and the rest cascade. It fails only 1 on `9e5b721a`, and Chromium passes 29. `git bisect` names `266deb5` (`results/t850-a1.json`). The realm suites and the release check above don't exercise this path. Release only after t851's fix and its review t852 land on main with green CI. None of t848's runs covered Trilium or any browser-mode project (12 Node-mode suites on vm pools only), so nothing here contradicts t850's bisect.
- **CI (native-core jobs included), WPT and CodSpeed pass on `b8c046e`**, as on `46c7b858`. The two failures on main since the tag were fixed by the next push.
- **The realm teardown commits change no real-suite result.** 12 suites on `vmThreads` and `vmForks` (24 runs per side), release bindings, Node 24.22.3: every pass, fail and skip count, and every failing test, is the same at `46c7b858` as at v0.0.13. Monitor's scheduled Compatibility run on `f1cc93f` (12:53 UTC, after the three teardown commits) passed.
- **The published 0.0.13 packages pass a smoke install** on Node 22 and 24 (Vitest with and without the plugin, Jest).
- **`pnpm release:unified:check`** on `46c7b858`: see section 3.
- **Behavior changes users can see:**
  - Realm mode (`realmPool()`, `vmThreads`, `vmForks`) puts the worker's `process` state and shared Node members back after each file, and removes every `process` listener a file added, `exit` and `beforeExit` included. Node timers are still not cleared (the wrapper was reverted).
  - `location.reload()` fires `beforeunload`; the window's `Request` is named `"Request"`; `crypto` is the window's own object; window `FormData` bodies are sent as multipart on Node 24 and 26.
  - With layout on, rowless tables, table captions and `img` elements without both size attributes get sizes (`img` at its loaded natural size, `b8c046e`).
- **No change to `package.json` files** (peers, engines, exports), `pnpm-lock.yaml`, `Cargo.toml`, `Cargo.lock` or the workspace config since the tag. No release script changed.
- **One stale doc to fix before tagging (not a blocker):** `docs/compatibility.md` still lists the Node 24 `FormData` body gap as "Fix in progress" (section 4).

## 1. Changes since v0.0.13, by package and kind

Counts left out of the lists below:

- 3 docs commits: `70c07b1` (coverage table), `05d0bfa` (shorter compatibility and migration docs), `9e5b721` (five more known gaps).
- 1 comment-only commit: `05741ab` explains the realm teardown in source comments.
- 1 revert inside the range: `46c7b85` removes the `node:timers` wrapper that `d82b9c5` added and `e8089e3` extended. Its net effect is under Vitest.

`vitest-environment-native-dom` has no source changes. The only new export is `linkHostFormData` from the existing internal entry `@native-dom/runtime/internal`, used by `@native-dom/jest-environment`.

### @native-dom/vitest (and the `vitest-environment-native-dom` alias)

**Breaking or behavior change**

- `d82b9c5`, with `e8089e3` and `f1cc93f`; timers removed again by `46c7b85`. In realm mode, a finished file's teardown now:
  - puts back `process.env`, `argv`, `title`, `cwd` and `umask` as they were when the file started (`realm-process-state.ts`);
  - restores members a file added, replaced or deleted on `process`, `node:fs`, `Buffer` and its prototype, `Uint8Array`, the typed-array prototypes, `ArrayBuffer`, `util.inspect.defaultOptions` and `EventEmitter`, against a snapshot taken once per worker (`realm-shared-objects.ts`);
  - puts back native-dom's worker `process.emit` wrapper (`f1cc93f`);
  - removes every `process` listener the realm owns, for every event (`realm-host-handles.ts` `releaseProcessListeners`). 0.0.13 removed only the four error events. A file's `exit` or `beforeExit` handler no longer runs when the worker exits.

  Unchanged: `process.exit`, `process.exitCode`, non-configurable members, listeners Node creates (`events.once`), proxy callbacks, and **Node timers**, which a file can still leave running into later files (`docs/design/realm-mode.md`, "Process state").

- `d82b9c5`: `NATIVE_DOM_REALM_LEFTOVER` lines say what native-dom removed or restored instead of "stays until the worker retires". The `NATIVE_DOM_REALM_LEAK` retainer text no longer names the package.
- `69f9b2f`: the environment installs the window's own `crypto`. Node's `webcrypto` is left alone, so a file's patch to `crypto` no longer reaches later files. `Crypto` is now defined in forks and threads.

**Features**

- `32e9299` `NATIVE_DOM_VITEST_MODULES=1` counts the modules each realm-mode file evaluates, by package (one report at the end under `realmPool()`, a line per file on `vmThreads`/`vmForks`). It uses an inspector session, so timing changes while it is on.

**Fixes**

- `29ca675` Browser mode: action locators match the accessible name Playwright gives `::before`/`::after` content.
- `e8089e3`, `f1cc93f`: teardown restore edge cases (a replaced `process.env`, a frozen env, setup errors, a replaced `process.emit`).

**Performance**

- `b9b0ec6` After 16,384 guarded `Event`/`EventTarget`/`File` reads, the worker loads undici once and stops checking the call site (Trilium CKEditor files: 28.84 to 27.20 s summed test time).

### @native-dom/runtime

**Behavior change** (snapshots and assertions can change)

- `091d62b` `location.reload()` fires a trusted, cancelable `beforeunload` at the window, then still throws `NotSupportedError`.
- `f97a5d5` The window's `Request` is named `"Request"` (was `"NativeDOMRequest"`).
- `07b9133`, `48f0940` Once undici loads, the window's `FormData.prototype` inherits from Node's. In a realm, `formData instanceof Object` is `false`; `util.inspect` prints `FormData { ... }`; the window's `Response` is a construct `Proxy` over Node's.
- `69f9b2f` `window.crypto` is a per-window object over Node's Web Crypto; small `getRandomValues` requests come from a 4 KiB pool.
- `f07598e` With layout: `IntersectionObserver` reports a target inside a `content-visibility: hidden` ancestor as not intersecting, as Chromium 158 does.

**Fixes**

- `07b9133`, `48f0940` A window `FormData` body in `fetch`, `XMLHttpRequest`, and the window's `Request` and `Response` is sent as `multipart/form-data` on Node 24 and 26 (was `[object FormData]`, `text/plain`). Outside realm mode, Node's own `Request`/`Response` still send it as text.

**Performance**

- `5a60aba` `matches()` rejects by local name before the native call (miss 121 to 29 ns). Invalid selectors still throw; lists, combinators, namespaces and escapes fall back.
- `644a2fe` `display` of `li` and form controls is answered without Stylo when no sheet can change it (322 to 203 ns). Any sheet mentioning `display`, `visibility`, `all` or an escape, inline `display` and `hidden` disable it; a parity test compares against Stylo.
- `f037c61` A repeated `DOMParser` XML parse of the same well-formed markup is copied from a cache (64 KiB, 128 entries per window).

### @native-dom/jest-environment

- `07b9133` `setup()` links the window's `FormData` to Node's, so `Request`, `Response` and `fetch` send multipart under Jest on Node 24 and 26. Options and API unchanged.

### @native-dom/native-core (and its platform packages)

**Behavior change** (layout geometry, with layout on)

- `54d57e2` A `display: table` with block children and no rows lays out as one anonymous cell, not 0x0.
- `2d2e57a` Table captions lay out above or below the grid, and the table is at least as wide as its captions.
- `b8c046e` (native-core and runtime, t849) An `img` is laid out at the natural size of the image it loaded (the runtime mirrors it with the new napi `setImageNaturalSize`, only in windows with native layout); until one loads, `width` and `height` stand in. Before, an `img` without both attributes was 0x0 with layout on.

**Performance**

- `005fe36` Serializing or cloning a subtree marks unsynced `style` attributes in that subtree only (base-ui-solid `cloneNode` CPU 1.07 to 0.34 s).
- `05113c3` The UA sheet is parsed once per thread.
- `266deb5` Link-mirror chunks hold 256 nodes instead of 1024 (`parse/jsBytesPerOp` +5%, stated in the commit).

**Internal:** no dependency or `Cargo.lock` change.

## 2. User-visible changes a release note must call out

| Item                                         | SHA                                        | Finding                                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Realm teardown restores worker state         | `d82b9c5`, `e8089e3`, `f1cc93f`            | Verified in `environment.ts` teardown order (leftover report, retention report, process listeners, `process.emit` wrapper, shared members, process state). No real-suite change (section 3). Behavior change for suites that relied on state carrying over between files of one worker. |
| All realm `process` listeners removed        | `d82b9c5`                                  | Every event, including `exit`, `beforeExit` and signals. Per-file exit hooks stop running under realm pools. Needs an upgrade note.                                                                                                                                                     |
| Node timers                                  | `46c7b85`                                  | Net: not cleared, as in 0.0.13. No reference to the removed wrapper remains; docs no longer claim timers are cleared. The notes must not repeat `d82b9c5`'s message ("clears the realm's Node timers"). `46c7b85`'s message is empty.                                                   |
| Warning wording                              | `d82b9c5`, `f1cc93f`                       | `NATIVE_DOM_REALM_LEFTOVER` and `_LEAK` text changed; tools that grep them may need updating.                                                                                                                                                                                           |
| `beforeunload` from `reload()`               | `091d62b`                                  | A page's `beforeunload` handler now runs on `reload()`; it still throws.                                                                                                                                                                                                                |
| `Request.name`                               | `f97a5d5`                                  | `"Request"`.                                                                                                                                                                                                                                                                            |
| FormData multipart                           | `07b9133`, `48f0940`                       | Fix on Node 24 and 26 for window `fetch`, XHR, window `Request`/`Response` and Jest. `instanceof Object` is `false` in a realm.                                                                                                                                                         |
| Window `crypto`                              | `69f9b2f`                                  | Per file; patches don't leak; `Crypto` defined.                                                                                                                                                                                                                                         |
| Table and image layout, `content-visibility` | `54d57e2`, `2d2e57a`, `b8c046e`, `f07598e` | Layout-on geometry changes. Layout off (the Node default) is unaffected: `b8c046e` mirrors sizes only into windows with native layout.                                                                                                                                                  |
| `NATIVE_DOM_VITEST_MODULES`                  | `32e9299`                                  | New opt-in diagnostic. It sits in the "Developer-only" table of `docs/options.md` though `docs/diagnostics.md` tells users to run it (cosmetic).                                                                                                                                        |
| Peers, engines, exports                      | none                                       | Unchanged since `20391d90`.                                                                                                                                                                                                                                                             |

## 3. Release readiness

### CI, WPT and CodSpeed on `46c7b858` (main before t849; `b8c046e` is in section 6)

- CI [50308941175](https://github.com/Dunqing/native-dom/actions/runs/50308941175): success. Changed paths, Measurement screen and Workspace on Node 22, 24 and 26 passed; the two native-core jobs were skipped (HEAD changes no native file).
- WPT [50308941368](https://github.com/Dunqing/native-dom/actions/runs/50308941368): success, 11 of 11 jobs.
- CodSpeed [50308941246](https://github.com/Dunqing/native-dom/actions/runs/50308941246): success.
- The native-core release and package jobs last ran green on `f037c611` ([50097115863](https://github.com/Dunqing/native-dom/actions/runs/50097115863)), which includes `266deb5`, the last native-core change before `b8c046e`. They ran green again on `b8c046e`.

### Failures on main since the tag (65 runs: 58 success, 5 cancelled, 2 failed)

| Run                                                                              | Commit                                   | Failure                                                                                        | Fixed?                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI [50035756268](https://github.com/Dunqing/native-dom/actions/runs/50035756268) | `07b9133`                                | Workspace (Node 26): `form-data.test.ts`, the two multipart tests got `text/plain` (undici 8). | Yes. `48f0940` (next push) made FormData bodies pass undici 8's check; CI green from then on.                                                                                                               |
| CI [50063535736](https://github.com/Dunqing/native-dom/actions/runs/50063535736) | `9e5b721` (push that included `29ca675`) | Measurement screen: 4 `dist/browser:*` counters +5.8-6.1% (CHANGED > 2%).                      | Accepted growth from `29ca675` (locator names in the browser bundle), whose message doesn't mention the counter move as AGENTS.md asks. Later screens compare against the new size and pass. Not a blocker. |

### Real-world suites in realm mode (the teardown commits)

Harness: monitor-native-dom `3822d58`, `bench:real --dom=native-dom --pool=<vmThreads|vmForks> --runs=1 --warmup=0`, one suite at a time, Node 24.22.3, Linux x64, 4 CPUs. Each side installed from packs built by `scripts/build-native-dom.sh` with a release binding (harness `profile: release`): head `46c7b858` (19,342,824 bytes) and v0.0.13 `20391d90` (19,298,984 bytes). Data and scripts: `wip/perf-2-t848` `research/t848/realm-suites/`.

| Suite                | Pool      | v0.0.13 pass/fail/skip                           | `46c7b858` pass/fail/skip |
| -------------------- | --------- | ------------------------------------------------ | ------------------------- |
| tanstack-query-core  | both      | 1655/3/0                                         | 1655/3/0                  |
| tanstack-react-query | both      | 447/0/0                                          | 447/0/0                   |
| tanstack-solid-query | both      | 259/0/0                                          | 259/0/0                   |
| tanstack-lit-query   | both      | 307/0/1                                          | 307/0/1                   |
| vueuse               | vmThreads | 921/4/6                                          | 921/4/6                   |
| vueuse               | vmForks   | 925/0/6                                          | 925/0/6                   |
| react-hook-form      | both      | 2005/0/7                                         | 2005/0/7                  |
| radix-ui             | both      | 1188/0/9                                         | 1188/0/9                  |
| reka-ui-core         | both      | 7071/3/95                                        | 7071/3/95                 |
| element-plus         | both      | 2443/2/166 (1 accepted known failure)            | 2443/2/166 (same)         |
| nuxt-ui              | both      | 3273/3/1157 (accepted in-place failures, exit 0) | 3273/3/1157 (same)        |
| lexical              | both      | 11589/0/271                                      | 11589/0/271               |
| mantine              | both      | 14839/0/2436                                     | 14839/0/2436              |

**No new failure, and no test fixed or lost.** The failing tests are the same names on both sides, so none comes from the teardown commits. All are vm-pool limitations at v0.0.13 already, not on the harness's known-failure lists for vm pools:

- tanstack-query-core: 3 tests delete or redefine `globalThis.window`/`document` (`Cannot delete property 'document'`, `Cannot redefine property: window`).
- vueuse (vmThreads only): 4 `useDateFormat` timezone tests get `GMT+0` where they expect `GMT+1`.
- reka-ui-core: 3 `PopperContent.build.test.ts` tests run a Vite/rolldown build inside the test, which rejects the realm's plugin objects.
- element-plus: `crowdin-generate.test.ts` checks `toBeInstanceOf(SyntaxError)` across realms.

Not covered: Directus, n8n, Element Web, Mattermost, antd and the browser-mode projects (setup cost); the default `realmPool()` side. Monitor's scheduled Compatibility run [50299339447](https://github.com/Dunqing/monitor-native-dom/actions/runs/50299339447) (12:53 UTC, 33 jobs) built native-dom `f1cc93f`, which has all three teardown commits but not `46c7b85`, and passed.

### Smoke install of the published 0.0.13

In a fresh directory, `npm install` of `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom`, `@native-dom/jest-environment`, `@native-dom/native-core` at 0.0.13 (npm pulled `@native-dom/native-core-linux-x64-gnu@0.0.13`), `vitest@5.1.2` and `jest@30.5.2`. A test that builds DOM, dispatches a click and reads `getComputedStyle` passed:

- Vitest with `plugins: [nativeDom()]` (realm pool by default) and with `test.environment: "native-dom"`: 1/1 on Node 22.23.5 and 24.22.3.
- Jest with `testEnvironment: "@native-dom/jest-environment"`: 1/1 on both.

Files: `research/t848/smoke013/`.

### `pnpm release:unified:check`

No release script changed since 0.0.13, so the previous audit's reading still holds: `release:unified:check` runs `release:native-core:sync` (napi version, `cargo check`), `notices:check`, `release:packages:check` (check, typecheck, test, build, pack:js:check, test:consumer, release:packages:pack) and the native-core `pack --dry-run`. It writes only local build output and makes no git or network writes. `pnpm release` itself (bumpp commit and tag, `git push`) was not run.

**Result on `46c7b858`: passed (exit 0) in 7 min 57 s**, Node 22.23.5, Linux x64, debug binding for the tests. Log: `research/t848/release-check.txt`.

- Version sync and `cargo check` passed. `notices:check`: "THIRD-PARTY-NOTICES.txt is current (125 crates)".
- `check` and `typecheck`: 0 errors, 51 lint warnings (50 at 0.0.13).
- Tests all passed: native-core `cargo test` 435 passed, 1 ignored; Vitest runs 1381/1381, 221 passed with 2 skipped, 187/187, 88/88 and 32/32 (output interleaved, so the counts aren't matched to packages).
- build, pack:js:check, the consumer smoke ("native-dom consumer smoke passed"), `release:packages:pack` and the native-core `pack --dry-run` passed.
- No tracked file changed.

It doesn't cover the eight-platform binding builds, which run only in `Release: native core` after the tag push.

## 4. Open items that could block a release

Board `coord/perf-2` at the time of writing.

- **Release blocker (found by t850, fix in t851):** `266deb5` `perf(native-core): hand out link mirror chunks of 256 nodes` makes CKEditor's `content_embed_caret` (Trilium `30d9a544`, browser mode) fail 28 of 29 tests: the first test's `insertBefore` throws `NotFoundError` ("not a child of this node") and the rest cascade. It fails only 1 on `9e5b721a`, and Chromium passes 29. `git bisect` names `266deb5` (`results/t850-a1.json`). The realm suites and the release check above don't exercise this path. Release only after t851's fix and its review t852 land on main with green CI. None of t848's runs covered Trilium or any browser-mode project (12 Node-mode suites on vm pools only), so nothing here contradicts t850's bisect.
- **Fix before tagging (docs, not a blocker):** `docs/compatibility.md` lists "A `FormData` body in Node's `Request`, `Response` or `fetch()` on Node 24 ... Fix in progress" under known gaps, and its intro counts it as one of two. `07b9133` and `48f0940` fixed it except for Node's own `Request`/`Response` outside realm mode (`docs/design/environments.md`, "One FormData"). The entry should be narrowed to that case.
- **Docs, low:** `docs/design/realm-mode.md` keeps the end-to-end numbers measured with the timer wrapper present (the 44-file suite's 2.4% gain); they weren't measured again after `46c7b85`. The notes shouldn't cite that gain.
- **Cosmetic:** two overlapping "Shared members" comments in `packages/vitest/src/node/environment.ts` (~783-786); the JSDoc in `realm-leftovers.ts` (~226) still says the retainer can come from `finish`, but `f1cc93f` removed that map.
- **Plausible, no evidence:** `realm-shared-objects.ts` snapshots `process`, `fs`, `Buffer`, `EventEmitter` and others once per worker and reverts later changes after each file. Host-side code that patches those objects later in a worker's life would be reverted too. Vitest 5.1.2's dist has no such case, and no suite above changed.
- **t849 landed** as `b8c046e` (section 6); its review t850 is running.
- **On hold by the user, not release blockers:** P3 upstream (Vitest PR rule), t829 plan, t835 archive.

## 5. Recommended version: 0.0.14

- The project releases 0.0.x patch steps, and every published package shares one version.
- `^0.0.13` doesn't match 0.0.14, so the realm teardown and `beforeunload` behavior changes fit a 0.0.14 with upgrade notes.
- No manifest, peer, engines or exports change; no published API removal.

### Draft release notes (format of the `packages-v0.0.13` release)

```markdown
All published packages move to 0.0.14: `@native-dom/native-core` and its platform packages, `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom` and `@native-dom/jest-environment`. No peer, engine or export changes since 0.0.13.

### Upgrade notes

- **Realm mode puts the worker back after each file.** Under `realmPool()`, `vmThreads` and `vmForks`, a finished file's teardown restores `process.env`, `argv`, `title`, `cwd` and `umask`, and the members it changed on `process`, `fs`, `Buffer`, typed arrays, `util.inspect.defaultOptions` and `EventEmitter`. `process.exit`, `process.exitCode` and non-configurable members stay. Timers scheduled through `node:timers` are not cleared (`d82b9c5`, `e8089e3`, `f1cc93f`).
- **Every `process` listener a file adds in realm mode is removed at teardown**, not only error listeners. A per-file `process.on("exit")` or `"beforeExit"` handler no longer runs when the worker exits: register such hooks once for the run, for example in `globalSetup`. `NATIVE_DOM_REALM_LEFTOVER` now says what native-dom removed or restored (`d82b9c5`).
- **`location.reload()` fires `beforeunload`** at the window, as Chromium does, and still throws `NotSupportedError` (`091d62b`).
- **The window's `Request` is named `"Request"`** (`f97a5d5`).
- **`crypto` is the window's own object.** Node's `webcrypto` is left alone, so a file's patch no longer reaches later files, and `Crypto` is defined (`69f9b2f`).
- **The window's `FormData` inherits from Node's** once undici loads. In a realm, `formData instanceof Object` is `false`, as for the realm's `Blob` (`07b9133`, `48f0940`).
- **With layout on, geometry snapshots may change:** tables without rows and table captions have sizes (`54d57e2`, `2d2e57a`), and an `img` is laid out at the natural size of the image it loaded, as in Chromium, instead of 0x0 when it lacks `width` and `height` (`b8c046e`).

### Features

- Vitest: `NATIVE_DOM_VITEST_MODULES=1` reports the modules each realm-mode file loads, by package (`32e9299`).

### Fixes

- Runtime and Jest: a `FormData` body in `fetch`, `XMLHttpRequest` and the window's `Request` and `Response` is sent as `multipart/form-data` on Node 24 and 26 (`07b9133`, `48f0940`).
- Runtime: with layout, an `IntersectionObserver` target inside a `content-visibility: hidden` ancestor isn't intersecting (`f07598e`).
- Browser mode: actions resolve accessible names from `::before`/`::after` content as Playwright does (`29ca675`).
- Layout: rowless tables, table captions and images without size attributes are laid out as in Chromium (`54d57e2`, `2d2e57a`, `b8c046e`).

### Performance

- `matches()` rejects by tag name before the native call, and `display` of `li` and form controls skips Stylo (`5a60aba`, `644a2fe`).
- Repeated `DOMParser` XML parses are copied, small `crypto.getRandomValues` calls come from a pool, and undici loads once a file reads the guarded globals often (`f037c61`, `69f9b2f`, `b9b0ec6`).
- Native: the UA style sheet is parsed once per thread, and subtree serialization no longer scans every unsynced style attribute (`05113c3`, `005fe36`, `266deb5`).
```

## 6. t849 on main and the final head `b8c046e`

`b8c046e` `fix(native-core): lay out images at the natural size they loaded` (t849) landed at ~14:36 UTC, after the suite runs and the first release check. Author and committer: Dunqing.

- **Review of the diff (10 files, +160/-4):** native-core keeps an `image_natural_sizes` side table in the store, freed with the node and copied on adoption; `setImageNaturalSize` (napi) rejects sizes outside Chromium's LayoutUnit range so the ratio can't overflow; `layout/replaced.rs` sizes an `img` by it, falling back to the attributes. The runtime mirrors the size only into windows with native layout and clears it when a new request replaces an available image; `image-size.ts` returns no size for a length that overflows a double. The `docs/compatibility.md` "SVG images in a flex wrapper" gap is removed, and `docs/design/image-loading.md` records the design. No issue found. Layout is off by default under Node, so the realm-suite results above still apply. t850 (its review) is running.
- **CI on `b8c046e`:** CI [50317134643](https://github.com/Dunqing/native-dom/actions/runs/50317134643) success (Workspace on Node 22, 24 and 26, Measurement screen, Native core release binding, Native core package); WPT [50317134464](https://github.com/Dunqing/native-dom/actions/runs/50317134464) success, 11 of 11 jobs; CodSpeed [50317134566](https://github.com/Dunqing/native-dom/actions/runs/50317134566) success.
- **`pnpm release:unified:check` on `b8c046e`: passed (exit 0) in 5 min 33 s.** Same results as on `46c7b858`, with runtime tests at 1382/1382 (t849 adds one); 0 errors, 51 warnings; notices current (125 crates); consumer smoke passed; no tracked file changed. Log: `research/t848/release-check-b8c.txt`.

## 7. Release plan (needs the user's confirmation)

Not run: `pnpm release`, tag creation, publishing. Cloud sessions can't create tags, so the user runs this.

0. **Precondition: t851 fixes the `266deb5` link-mirror regression and t852 (its review) lands** (Trilium `content_embed_caret` 28/29 failures) on main, with CI, WPT and CodSpeed green and `content_embed_caret` passing again. `b8c046e` is not releasable.
1. Optional, before releasing: narrow the stale `docs/compatibility.md` FormData entry (section 4).
2. On a clean checkout of `main` at **the head that has t851's fix and t852** (`b8c046e794b392db1154c476da64b66768a6767d` plus t851 and t852; name the exact SHA when it lands), run `pnpm release --release 0.0.14`. `scripts/release-unified.mjs` then:
   - runs bumpp on the six version files (native-core `package.json` and `Cargo.toml`, runtime, vitest, vitest-environment, jest-environment), which runs `release:unified:check`, commits **`release: native-dom v0.0.14`** on top of `b8c046e`, and tags it **`native-core-v0.0.14`**;
   - tags the same commit **`packages-v0.0.14`**;
   - pushes `main` and both tags to origin (bumpp pushes the commit and `native-core-v0.0.14` after asking for confirmation; the script then pushes `packages-v0.0.14`).
3. The tag pushes start `Release: native core` (eight platform bindings and `@native-dom/native-core`) and `Release: JS packages` (runtime, vitest, vitest-environment-native-dom, jest-environment), which publish 0.0.14 to npm. Published Smoke runs after them.
4. The release builds on whatever main is at step 2: check that head's CI, and that it includes t851, first.

## 8. Addendum (t854): re-audit of `ac52bdc..be9a13d`

**Verdict: go for `be9a13d007d0cb393959b6deba939fe56318d2af`** (main's head when checked, 2026-12-22 ~03:10 UTC). No new failure in any suite, CI, WPT and CodSpeed are green, and `release:unified:check` passes. The review found two non-blocking issues in `9b60e45` (below), for follow-up tasks. Data: `wip/perf-2-t854` `research/t854/`.

Range: 10 commits after the audited candidate `ac52bdc` (20ea41e, 9b7896c, 9aeedfe, cfb1e31, 1103cb6 #2, efe6156 #3, a34424f #4, 9b60e45, d84b184, be9a13d), 31 files, +1028/-84.

### Review (`/code-review medium` on the range)

- **Link mirror contract holds.** efe6156 widens a mirror chunk to its link slots plus one name code per node. `link_mirror.rs` hands out 256*8 + 256 = 2304 words, and `tree-links.ts` checks `MIRROR_CHUNK_WORDS`, also 2304, in 4865c13's load-time check. Held chunks are unchanged. The 132 name codes match `MIRRORED_HTML_NAMES` in name and order (checked by script and by `mirror-names.test.ts`). `STATUS_MAY_HAVE_FORM` is 11 on both sides. So `linkChunk(0).length` is now 2304, not 2048.
- **Follow-up, not a blocker:** `window-options.ts:388` (9b60e45). A fetch that replaced Node's global before the Window was created now gets a Proxy over the caller's init. An unlinked window FormData reaches it as a multipart Blob. This is intended (comment and new test: wrapper fetches send multipart), but a mock that asserts `toBe(init)` or `body instanceof FormData` on that path now fails. The Vitest environment creates its Window before setup files, so mocks installed by tests don't take this path. No suite hit it.
- **Follow-up, not a blocker:** `document-io.ts:165` (9b60e45). DOMParser's XML copy cache now parses and keeps a copy on first sight. A one-off parse costs a parse plus a native import (about 260 + 110 µs by t847's figures, against 260 µs before), and a window keeps up to 128 copies. The doc comment still says "null the first time". This is performance only: the output is the same.

### CI, WPT and CodSpeed on `be9a13d`

- CI [50811540105](https://github.com/Dunqing/native-dom/actions/runs/50811540105): success (Workspace on Node 22, 24 and 26, Measurement screen). The native-core jobs were skipped on `be9a13d`, which has no native change. They last ran green on `a34424f` and `cfb1e31`, whose pushes contain every native change in the range (9b7896c, 9aeedfe, 20ea41e and efe6156).
- WPT [50811540613](https://github.com/Dunqing/native-dom/actions/runs/50811540613): success (Plan, 8 shards, Merge and classify).
- CodSpeed [50811540264](https://github.com/Dunqing/native-dom/actions/runs/50811540264): success.
- Every push in the range ran CI green. No run on the range failed or is pending.

### Real-world suites in realm mode, on `be9a13d`

Same harness command as section 3 (`bench:real --dom=native-dom --pool=<vmThreads|vmForks> --runs=1 --warmup=0`), monitor-native-dom `4544c97`, Node 24.24.0, installed from packs of `be9a13d` with a release binding (19,351,568 bytes, harness `profile: release`, commit `be9a13d`, not dirty).

**All 24 runs match `46c7b858` (section 3) in pass, fail and skip counts, and the failing tests have the same names.** The failures are section 3's pre-existing vm-pool failures: tanstack-query-core 3, vueuse vmThreads 4, reka-ui-core 3, element-plus 2 and nuxt-ui 3 accepted. Table: `research/t854/realm-suites/compare-46c7b858-vs-be9a13d.md`.

### Browser-mode projects, on `be9a13d`

`bench:browser --mode=native-dom`, same install and binding (release, stylo+layout, `be9a13d`), Node 24.24.0. The counts are identical to t849's run on `2eeb49f` (release binding from that commit, Node 22):

| Project       | `2eeb49f` (t849)      | `be9a13d`             |
| ------------- | --------------------- | --------------------- |
| vuetify       | 1455/1491, 0 failed   | 1455/1491, 0 failed   |
| bits-ui       | 1609/1620, 0 failed   | 1609/1620, 0 failed   |
| umbraco-ui    | 1122/1122             | 1122/1122             |
| bootstrap     | 1664/1664             | 1664/1664             |
| preact        | 1486/1497, 0 failed   | 1486/1497, 0 failed   |
| base-ui-solid | 10166/10644, 0 failed | 10166/10644, 0 failed |
| vueuse        | 750/766, 8 failed     | 750/766, 8 failed     |

All 8 vueuse failures are `useIDBKeyval` cross-tab tests. They are not a regression: IndexedDB is a listed missing API, and the same tests failed in t849's run.

### Trilium ckeditor5, on `be9a13d`

Trilium `30d9a544`, `packages/ckeditor5` in browser mode (t850's `vitest.native.config.ts`, pool forks), with runtime and vitest packed from `be9a13d`. t851's pnpm override links native-core to the checkout's **release** binding. The runtime loads `/home/user/native-dom/packages/native-core` (no nested copy), and `linkChunk(0).length` is 2304, head's size.

- Full suite: **3260 passed / 64 failed of 3324**, 26 failed files. t851's `b8c046e` run (debug binding) got 3260 / 64 with **the same 64 failing tests by name**. The known-flaky "scrollable bar stops a hold…" test failed in both runs.
- `content_embed_caret`: 29/29 (none of its tests are among the failures).

### `pnpm release:unified:check` on `be9a13d`

**Passed (exit 0) in 9 min 40 s**, Node 22.24.0, debug binding for the tests. Notices are current (125 crates). `check` and `typecheck` report 0 errors and 50 warnings. Tests: native-core `cargo test` 436 passed, 1 ignored; Vitest 1394/1394, 221 passed with 2 skipped, 187/187, 88/88 and 32/32. build, pack:js:check, the consumer smoke, `release:packages:pack` and the native-core `pack --dry-run` passed. No tracked file changed. Log: `research/t854/release-check-be9a13d.txt`.

### Not covered

Directus, n8n, Element Web, Mattermost and antd (as in section 3), the default `realmPool()` side, and `suite:element-plus` with the extended options. No commit in the range touches timers, `requestAnimationFrame` or observers.

### Release plan update

Section 7 applies with **`be9a13d007d0cb393959b6deba939fe56318d2af`** as the head to release, provided main hasn't moved. If main moves, a new commit needs its own check. `pnpm release`, tags and publishing remain the user's steps.
