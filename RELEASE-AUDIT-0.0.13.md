# native-dom release audit: v0.0.12 to the v0.0.13 release commit

Audited 2026-12-16 ~23:30 UTC, read-only, in a fresh clone at `/tmp/claude-0/s/635294300216/scratchpad/release-audit`.

- Last release: `native-core-v0.0.12` / `packages-v0.0.12` at `478486e0` (2026-12-16 05:32 UTC). Release workflows on that tag passed: Native Core 05:35, JS Packages 05:42, Published Smoke on `674dc5dc` 05:49.
- Draft notes base: the release commit `20391d90` (`release: native-dom v0.0.13`, on `5bc70b65`). The audit itself ran at `99480e2d`.
- Nothing was tagged, pushed, published or released.

## Summary

- **Recommended version: 0.0.13.**
- **Behavior changes users can see:**
  - `nativeDom()` with no environment in the config now runs on native-dom with `realmPool()`.
  - `NATIVE_DOM_REALM_LEAK` is quieter by default.
  - Outside realm mode, the page's `Request` is Node's `Request`.
  - A batch of Chromium 158 changes that can change snapshots: computed alignment values, number and color serialization, HTML processing instructions, DOMParser XML errors, `isTrusted` and `on*` placement, and `Selection.toString()`.
- **CDP emulation is not a breaking change.** It landed and was removed after the tag (`b69af13`, `f283983` reverted by `efefd4f`), so it was never published. Net diff against the tag: no CDP change.
- **No change to `package.json` files** (peers, engines, exports), `pnpm-lock.yaml` or the workspace config since the tag.
- **CI, WPT and CodSpeed pass on HEAD `99480e2d`.** Every failure on main since the tag is fixed. One item is unverified: monitor's latest Compatibility run shows 6 antd failures, and no board task tracks them.

## 1. Changes since v0.0.12, by package and kind

Counts left out of the lists below:

- 15 WPT-expectation-only commits (`ede6ffea`..`e73f7841`, t762).
- 2 WPT-manifest commits (`13e3946b`, `1e619099`).
- 1 CI commit (`674dc5dc`).
- 1 bench commit (`de9e465f`).
- 2 scripts-only commits (`3a2bc1e8`, `1c77a73c`).
- 4 agent-docs commits (`8be9d884`, `69658a37`, `df33a7f9`, `767e2004`).
- 3 test-only commits (`f449ec85`, `3102aa2a`, `e85948ff`).
- 2 CDP commits that were reverted in the same range (`b69af13f`, `f2839837`, with `efefd4f8`). Their net effect is zero.

`vitest-environment-native-dom` and `@native-dom/jest-environment` have no source changes. They only take the version bump.

### @native-dom/vitest (and the `vitest-environment-native-dom` alias)

**Breaking or behavior change**

- `93abc14` `nativeDom()` sets `environment: "native-dom"` when the config names none. It also sets it on inline projects that extend the root (`extends` unset or `true`). Through the existing pool default, those projects then get `realmPool()` (verified in `packages/vitest/src/config.ts` `addDefaultEnvironment`/`addDefaultPool`). If any inline project names an environment, or the project list has file, glob, function or promise entries, the root stays unset.
- `cccdd76` `NATIVE_DOM_REALM_LEAK` prints only when a worker keeps at least 2 retained realms and they grew its live heap by 192 MiB, or by 96 MiB when `realmPool()` replaces the fork for memory. `NATIVE_DOM_VITEST_LEAKS=1` restores every report.
- `5c1d89d` Under `realmPool()`, leak reports go to the main process, and the pool prints one summary at the end of the run (up to 10 files). Related: `d027b50`, `4566ea5`, `306cbc3`. vmThreads and vmForks keep per-worker warnings, at most 3 per worker.
- `f505817` Outside realm mode, the page keeps Node's `Request`, and undici loads only on the first `Request` or `fetch`. Two known gaps were recorded in `99480e2` (t804 F1/F2):
  - A `Request` a file assigns isn't restored at teardown under `isolate: false`.
  - `new Request('/api')` throws on a non-http(s) page URL.
- `6414c59` `@vitest-environment-options` docblocks are now applied. Before, a file's `{"layout": true}` did nothing. A docblock in the config's shape (`{"nativeDom": {...}}`) now throws.
- `f5f9fb8` Browser-mode resolution adds the `browser` export condition. Packages that list `browser` before `node` now get their browser build.
- `89cbbd1` adds the `NATIVE_DOM_REALM_DOCBLOCK` warning. `1dc0248` adds the `NATIVE_DOM_REALM_NODE` warning, for realm mode on Node 24 before 24.22.0.

**Features**

- `93abc14` `suppressRealmWarnings` option for `nativeDom()`, `nativeDomBrowser()` and `realmPool()`. It turns off `NATIVE_DOM_REALM_LEAK`, `_LEFTOVER`, `_ENVIRONMENT` and `_DOCBLOCK`. These are exported as new types: `NativeDomOptions`, `NativeDomBrowserOptions` and `RealmPoolOptions`.
- `6414c59` `nativeDom.platform` environment option: `"MacIntel"`, `"Linux x86_64"` or `"Win32"`.
- `8c62aee` Browser mode loads the style sheets Vite serves: `?url` CSS, `publicDir`, `/@fs/`.
- `1741019` Browser mode hovers what moves under a resting mouse, as Chromium does.

**Fixes**

- require(esm) in realms:
  - `b9f0098` returns Node's `__esModule` facade (11 antd files failed at load).
  - `fd8b9a8` keeps a module's own `"module.exports"` namespace.
  - `044e8a6` checks exports with `in`.
- `89cbbd1` Node APIs accept a realm's errors (`process.emitWarning`, EventEmitter `"error"`).
- `698bddd` `AbortSignal.any` composites are released at realm teardown.
- Realm memory hints:
  - `deec412` hints are left out under a user's `vmMemoryLimit`.
  - `10947b6` hints are kept under a falsy `vmMemoryLimit`.
- realm-gc tuning:
  - `11178ec` a managed fork's marking-only collection report doesn't count as fruitless.
  - `c6f3d49` and `b206c2f` count a large first teardown as the GC baseline and the marking baseline.
  - `d668b0a` backs off collections that free no realm past 256 MB external memory.
  - `455d742` stops the teardown collection at 256 MB of used heap.
- Browser-mode input:
  - `64a7d0f` focus on right, middle and other mouse presses.
  - `12b7f81` caret on a right press into a text control.
  - `49e82de` a press keeps its text selection only where Chromium does.
  - `e23f4a0` the page selection moves into a control that keeps its own.
  - `97fba81` the layout is the hover baseline when the mouse moves.

**Performance**

- `4d0e507` the realm environment is resolved once per project.
- `9bd788e` worker-constant realm setup is shared across realms.
- `f505817` undici stays unloaded on the first `AbortController` read: radix-ui own cost -11%, tldraw-ui -10% (t801).

**Docs:** `162aa61`, `1904e4a`, `7514ab2`, `99480e2`, `202a85b`, `1cef0d0`, `ec8036b`.

### @native-dom/runtime

**Breaking or behavior change** (Chromium 158 alignment; snapshots and assertions can change)

- `5c20a96` Events the runtime fires are trusted (`isTrusted: true`): iframe, img, script, link and style load/error, XHR and FileReader progress, `details` toggle, form reset, `readystatechange`, `selectionchange`, media events, and `postMessage`.
- `98f4d03` `on*` handlers live only on the interfaces Chromium uses. `EventTarget.prototype` and Text nodes no longer have `onclick`, and elements lose the body/Window-only handlers (`onhashchange`, `onmessage` and so on).
- `5398ee5`, `56f6ece` `getSelection().toString()` returns rendered text, like Chromium's TextIterator. `Range.toString()` is unchanged.
- `12afe3e` DOMParser on malformed XML returns Chromium's error document (an XHTML `<parsererror>` with a message). The new xml-rs-port parser rejects input the old one accepted. `d2f1afc` adds xml-rs's parser limits.
- `4393853` (native-core and runtime) HTML `<?target data?>` parses as a ProcessingInstruction, not a bogus comment. `0de62cf` adds processing instruction attributes.
- Location, History and frames:
  - `3467229` `pushState` throws `SecurityError` for cross-origin URLs.
  - `a364f96` `location.protocol` changes to non-HTTP(S) schemes are ignored.
  - `afbaf17` Location and History edge cases follow Chromium.
  - `ac583a7` frame origins, `about:srcdoc` and the initial `about:blank` follow Chromium.
  - `b39a1d1` initial `about:blank` ends on `src`, and a stale `srcdoc` frame is rebuilt.
- `c7b809a` `on*` content attributes are read only from elements. `269aea4` they run after a page wraps the accessor. `6ef1705` `MessageEvent` rejects a source or port of the wrong type.

**Features**

- `2b93c39` `Highlight`, `HighlightRegistry` and `CSS.highlights` (no rendering). `df1cca8` clears them on window reset.
- `dac9be8` With layout on: `Range.getBoundingClientRect()` and `getClientRects()`, `document.caretPositionFromPoint()` and `caretRangeFromPoint()`.
- `0a374ab` `navigator.vibrate` (Chromium profile; returns `true`).

**Fixes**

- Selection and text controls:
  - `daf4918` focusing a text control moves the document's own Selection, kept in a WeakMap. Before, it threw when a page replaced `document.getSelection` (Mattermost).
  - `628d3d3` `getSelection()` reports a focused text control's selection.
  - `65fce80` a text control's selection is kept while the control stays.
  - `629917d` a password's selected text is masked with one bullet per character.
  - `c8a972f` an nbsp-only non-editable widget counts as content.
- Style sheets:
  - `d55fd21` animated link sheets stay in the cascade, and `blob:` sheets load.
  - `7143634` a `blob:` sheet load restarts when its link is reinserted.
  - `66114fb` a `data:` link that isn't text/css loads as an empty sheet.
  - `0025e8a` an `@import` cycle is skipped.
  - `d9820b8` a `srcdoc` frame gets the page's served files before parsing.
- TextTrackList:
  - `7aff81d` event handlers are kept.
  - `305b3b7` index definitions and deletes are rejected.
  - `5d8f8c9` it can be constructed from an array of tracks again.
- `6815c7a` Running animations are sampled at the current time on layout reads.

**Performance:** `9bd788e` (see Vitest).

### @native-dom/native-core (and its platform packages)

**Behavior change** (getComputedStyle and serialization)

- `4f3047e` Matches Chromium in three places:
  - numbers serialize as `%.6g` (for example `88.2812%` and `1.5e-05%`);
  - hsl() and hwb() convert in f64;
  - `flex-start` and `flex-end` compute and serialize as `flow-start` and `flow-end` in the six alignment longhands and the `place-*` shorthands.

  `f207645` fixes the layout of `flow-start`/`flow-end`, which `4f3047e` broke and which was never released. They now lay out as `flex-start`/`flex-end`.
- `f8922f5` Color-function components use Chromium's format.
- `6f277b5` Paged-media properties are kept: `break-*`, `page-break-*`, `page`, `size`, `widows`, `orphans`, `print-color-adjust`.
- `0924df3` `content: "x" / "alt"` alternative text is parsed.
- `2504f2c` `@import` URLs are reported as written.

**Performance**

- `948b665` Relayout moves unchanged subtrees' boxes instead of rebuilding them.
- `b1b539c` fixes a regression from `948b665` that was never released: a reused inline root kept no line boxes.

**Internal**

- html5ever 0.40.1 and dtoa-short 0.3.5 are vendored as `[patch.crates-io]` path crates (`4393853`, `4f3047e`), and `NOTICE` was updated.
- `THIRD-PARTY-NOTICES.txt` is still current: 125 crates (see section 3).

## 2. User-visible changes a release note must call out

| Item | SHA | Finding |
| --- | --- | --- |
| `nativeDom()` default environment | `93abc14` | Verified. Sets `environment: "native-dom"` when the config names none, on the root and on extending inline projects (`extends` unset or `true`). Those then get `realmPool()` unless a pool is set. Behavior change for configs that had the plugin and no environment: they ran on Vitest's `node` before. Files that pick happy-dom or jsdom by docblock now run in a realm and get `NATIVE_DOM_REALM_ENVIRONMENT`. |
| `suppressRealmWarnings` | `93abc14` | New option on `nativeDom()`, `nativeDomBrowser()` and `realmPool()`. Before, all three took no options. Any other key throws `TypeError`. |
| Conditional `NATIVE_DOM_REALM_LEAK` | `cccdd76` (with `5c1d89d`) | Prints only past the 192 MiB rule (96 MiB when a fork is replaced for memory). `NATIVE_DOM_VITEST_LEAKS=1` prints every report. |
| CDP emulation removal | `efefd4f` reverts `b69af13` and `f283983` | Both commits came after the tag (`git merge-base --is-ancestor` is false). No `Emulation.` reference exists at `native-core-v0.0.12` or on main. `cdp()` behaves as in 0.0.12 (`NeedsBrowserError`). Never released, so **not breaking**. Leave it out of the notes. |
| `navigator.vibrate` | `0a374ab` | New, Chromium profile only. |
| require(esm) facade in realms | `b9f0098`, `fd8b9a8`, `044e8a6` | Fix: `require()` of an ES module with a default export returns Node's `__esModule` facade. Fixed 11 antd files that failed at load under `realmPool()`. |
| undici lazy loading | `f505817` | Performance gain plus a behavior change: outside realm mode, `window.Request` is Node's. Two known gaps (F1, F2) are documented in `99480e2`. |
| Selection fix | `daf4918` | Focus uses the document's own Selection, kept in a WeakMap, even when `document.getSelection` is mocked. |
| flow-start/flow-end | `4f3047e`, `f207645` | `getComputedStyle` returns `flow-start`/`flow-end` where it returned `flex-start`/`flex-end`, as Chromium 158 does. Layout treats them as `flex-*`. Snapshot change. |
| docs/options.md | `93abc14`, `6414c59`, `cccdd76` | New: `platform` environment option, docblock options, `nativeDom()`'s environment default, `suppressRealmWarnings`, `NATIVE_DOM_VITEST_LEAKS`. Also `nativeDomBrowser()` takes `suppressRealmWarnings`. |
| Peer ranges, engines, exports maps | none | No `package.json` changed since the tag. The new public types `NativeDomOptions`, `NativeDomBrowserOptions` and `RealmPoolOptions` are exported from the existing entry points. |

Other changes that can move snapshots or assertions:

- `5c20a96` `isTrusted`.
- `98f4d03` `on*` placement.
- `5398ee5`, `56f6ece` `Selection.toString()`.
- `12afe3e` DOMParser XML errors.
- `4393853` HTML processing instructions.
- `4f3047e` numbers and hsl().
- `6f277b5` paged-media properties.
- `f5f9fb8` the browser condition in browser mode.

## 3. Release readiness

### CI and WPT on origin/main HEAD `99480e2d`

- CI [49925577000](https://github.com/Dunqing/native-dom/actions/runs/49925577000): success. 5 jobs passed and 2 were skipped (the native-core jobs; HEAD is docs-only).
- WPT [49925577003](https://github.com/Dunqing/native-dom/actions/runs/49925577003): success, 11 jobs. 112332/127134 subtests pass, 0 unexpected.
- CodSpeed: success.
- The native-core release and package jobs last ran green on `daf4918f` ([49867089583](https://github.com/Dunqing/native-dom/actions/runs/49867089583)). That push included `b1b539c0`, the last native change. No native-core file changed after it.

### Failures on main since the tag (236 runs; 116 cancelled by newer pushes)

| Run | Commit | Failure | Fixed? |
| --- | --- | --- | --- |
| WPT [49751700519](https://github.com/Dunqing/native-dom/actions/runs/49751700519), [49756257493](https://github.com/Dunqing/native-dom/actions/runs/49756257493) | `69658a37`, `64a7d0f6` | `dom/nodes/processing-instruction-attributes.html` lost 26 xml-parser subtests after `12afe3e`. | Yes. `0de62cf0` WPT passed, and every later completed WPT run passed. |
| CI [49855406490](https://github.com/Dunqing/native-dom/actions/runs/49855406490) | `df33a7f9` (docs-only) | Workspace (Node 26): `history.test.ts` "microtask checkpoint after each popstate and hashchange listener" (flaky). | Yes. `e85948ff` waits for the traversal's hashchange task, and CI is green from `efefd4f8` on. |
| Setup budget [49810520791](https://github.com/Dunqing/native-dom/actions/runs/49810520791) (nightly) | `269aea4a` | `load/browser` +10.4%, `load/node` +10.8%. | Probably. `de9e465f` fixed the harness: a GC moved into the timed window. A dispatch on `wip/perf-2-t820` passed ([49847638661](https://github.com/Dunqing/native-dom/actions/runs/49847638661)). No scheduled run on main has passed since. The next nightly run is the confirmation. |

### monitor-native-dom

- **There was no 20:00 UTC Benchmark run.** `gh api` lists no monitor run between 17:19 and 23:06 UTC on 2026-12-16. A Benchmark run dispatched at 23:06 UTC ([49928003856](https://github.com/Dunqing/monitor-native-dom/actions/runs/49928003856)) was still queued at 23:21 UTC.
- **Latest full Benchmark: #25** ([49798602694](https://github.com/Dunqing/monitor-native-dom/actions/runs/49798602694), 12:39 UTC). It built native-dom `4f3047e0`, commit 38 of 115, so it doesn't represent HEAD.
  - Against #24 (`64a7d0f6`): antd, mattermost and element-web didn't report in #25 (7 failed jobs: antd, mattermost x2, element-web part 1, and the base-ui-solid, vuetify and bits-ui browser measures).
  - n8n went from 27298 to 27255 passed. happy-dom and jsdom moved the same way ("tests changed"), so this is not a native-dom regression.
  - nuxt-ui reported again: 3338.
  - Fixes since #25:
    - t812: element-web and mattermost were Chromium matches.
    - t827: antd load failures fixed by `b9f0098`.
- **Latest Compatibility: [49857531922](https://github.com/Dunqing/monitor-native-dom/actions/runs/49857531922)** (scheduled 17:19 UTC). It built native-dom `df33a7f9` (the SHA appears in the job log). It failed on:
  - **mattermost, 7 tests** (`Utils.getSuggestionBoxAlgn`). `daf4918` fixes these: its message names exactly this test.
  - **antd, 6 tests** in `components/tree/__tests__/checkable-align-debug.test.tsx`, a layout geometry test. No board task or commit names it. `b1b539c` (line boxes of reused inline roots after `948b665`'s box reuse) is a plausible fix, but this is **unverified**.
  - Compatibility run #49730809327 at 05:58 UTC passed.

### `pnpm release:unified:check`

I read `scripts/release-unified.mjs`. `pnpm release` runs bumpp (commit and tag) plus `git push` of the branch and `packages-v` tag, so it was not run. The check script, `release:unified:check`, runs:

- `release:native-core:sync` (`napi version --npm-dir npm` and `cargo check`);
- `notices:check`;
- `release:packages:check` (check, typecheck, test, build, pack:js:check, test:consumer, release:packages:pack);
- `pnpm --filter @native-dom/native-core pack --dry-run`.

These only write local files (builds, temp installs, platform package versions, already in sync). They make no git writes and no network writes; test:consumer installs from local tarballs into a temp dir. So I ran it on `99480e2d`, on Node 22.23.5, Linux, with a debug binding for tests.

**Result: passed (exit 0) in 9 min 28 s.** Log: `/tmp/claude-0/s/635294300216/scratchpad/release-check.log`.

- Version sync and `cargo check` passed. `notices:check` reported "current (125 crates)".
- `check` and `typecheck`: 0 errors and 50 lint warnings.
- Tests all passed:
  - native-core `cargo test`: 431 passed, 1 ignored.
  - The Vitest runs across the packages: 187/187 (oxlint plugin), 1365/1365, 31/31, 199 passed with 2 skipped, and 84/84. Their output is interleaved, so I haven't matched each count to its package.
- build, pack:js:check, the consumer smoke ("native-dom consumer smoke passed"), `release:packages:pack` and the native-core `pack --dry-run` all passed.
- No tracked file changed.

The check doesn't cover the eight-platform binding builds, which run only in `Release: native core` after the tag push.

### THIRD-PARTY-NOTICES.txt

`pnpm --filter @native-dom/native-core notices:check` (part of the release check): "THIRD-PARTY-NOTICES.txt is current (125 crates)". The vendored path crates html5ever and dtoa-short didn't make it stale.

## 4. Open items that could block a release

Board: `coord/perf-2` at `87ed4973`.

- **No item on the board is marked as a release blocker.**
- **0.0.13 on the board:** the only mentions are the 05:08 UTC decision that t697 and t698 go into 0.0.13. Both have landed:
  - t697 is `11178ec`.
  - t698 closed with no runtime change.
- **t245** (release verification, 2026-12-03) is archived and blocked by the old "release paused" decision. It was for the release before 0.0.12 and is not current.
- **Running:** t830, a WPT runner fix (`--long-timeout` TDZ, load before microtasks). Bench-only; not a release blocker.
- **Blocked, all on hold by the user:** t563, t566, t654, t655, t659 (Vitest and Node upstream issues and PRs). Not release blockers.
- **Reviews:** several per-fix reviews were cancelled and replaced by batch reviews t791 to t800, t806, t815, t817, t819, t821, t823 and t828, all landed. Cancelled with nothing to review: t809, t811, t813. t826's revert (`efefd4f`) had no review.
- **Known gaps added since the tag:**
  - t762: **35** WPT bugs (174 subtests), recorded in `manifest.json` as realGaps with no fix tasks. None matches a real suite.
  - t804: **2** low-severity gaps (F1 `Request` not restored under `isolate: false`; F2 relative `Request` URLs on non-http(s) pages), documented in `99480e2`. The board records the user's "Go" for this.
- **Unverified:** the antd tree `checkable-align-debug` failures above. The queued monitor Benchmark (23:06 UTC) or the next Compatibility run on `99480e2d` should settle it before tagging.

## 5. Recommended version: 0.0.13

Reasons:

- The project has released 0.0.x patch steps throughout, and every published package shares one version.
- Under semver, every 0.0.x bump may break, and `^0.0.12` doesn't match 0.0.13. So the `nativeDom()` default-environment change and the Chromium alignment changes fit a 0.0.13 with upgrade notes.
- No manifest, peer, engines or exports change calls for a different scheme.
- Nothing in it was a published API removal (CDP never shipped).

### Draft release notes (format of the `packages-v0.0.12` release)

```markdown
All published packages move to 0.0.13: `@native-dom/native-core` and its platform packages, `@native-dom/runtime`, `@native-dom/vitest`, `vitest-environment-native-dom` and `@native-dom/jest-environment`. No peer, engine or export changes since 0.0.12.

### Upgrade notes

- **`nativeDom()` sets `environment: "native-dom"` when the config names none.** Adding the plugin is now the whole setup. Inline projects that extend the root get it too, and with it `realmPool()`. A config that had the plugin and no environment used to run on Vitest's `node`. If an inline project names an environment, the root stays unset (`93abc14`).
- **`NATIVE_DOM_REALM_LEAK` prints only when retained realms cost memory:** 2 or more kept realms that grew the worker's heap by 192 MiB (96 MiB when `realmPool()` replaces the fork for memory). Under `realmPool()` it prints one summary at the end of the run. Set `NATIVE_DOM_VITEST_LEAKS=1` for every report (`cccdd76`, `5c1d89d`).
- **Outside realm mode, `Request` is Node's**, and undici loads on the first `Request` or `fetch`. Under `isolate: false`, a `Request` a file assigns reaches the next file, as `Headers` and `Response` already did. On a non-http(s) page URL, `new Request('/api')` throws (`f505817`, `99480e2`).
- **`@vitest-environment-options` docblocks now apply.** A docblock in the config's shape (`{"nativeDom": {...}}`) throws (`6414c59`).
- **Snapshots may change** where native-dom now matches Chromium 158:
  - `getComputedStyle` writes numbers as `%.6g` and reports `flex-start`/`flex-end` as `flow-start`/`flow-end` in alignment properties (`4f3047e`, `f207645`);
  - color functions use Chromium's format (`f8922f5`);
  - paged-media properties are kept (`6f277b5`);
  - HTML `<?target data?>` parses as a processing instruction (`4393853`);
  - DOMParser returns Chromium's error document for malformed XML (`12afe3e`);
  - `getSelection().toString()` returns rendered text (`5398ee5`, `56f6ece`).
- **Events the runtime fires are trusted**: load and error, progress, toggle, reset, `selectionchange`, media events and `postMessage` (`5c20a96`). **`on*` handlers sit on Chromium's interfaces**: Text nodes and plain `EventTarget`s no longer have `onclick` (`98f4d03`).
- **Browser mode resolves with the `browser` condition** beside `node`, so packages that list `browser` first load their browser build (`f5f9fb8`).

### Features

- Vitest: `suppressRealmWarnings` on `nativeDom()`, `nativeDomBrowser()` and `realmPool()` turns off the realm warnings (`93abc14`).
- Vitest: a `platform` environment option (`"MacIntel"`, `"Linux x86_64"`, `"Win32"`) fixes `navigator.platform` and `userAgent` (`6414c59`).
- Vitest: new warnings. `NATIVE_DOM_REALM_DOCBLOCK` names files that select native-dom only by docblock (`89cbbd1`). `NATIVE_DOM_REALM_NODE` warns about realm mode on Node 24 before 24.22.0 (`1dc0248`).
- Browser mode: loads the style sheets Vite serves (`8c62aee`); hovers what moves under a resting mouse (`1741019`).
- Runtime: `Highlight` and `CSS.highlights` (`2b93c39`). With layout, range geometry and `caretPositionFromPoint()` (`dac9be8`). `navigator.vibrate` (`0a374ab`).

### Fixes

- Vitest: in realms, `require()` of an ES module returns Node's `__esModule` facade (`b9f0098`, `fd8b9a8`, `044e8a6`).
- Vitest: Node APIs accept a realm's errors (`89cbbd1`).
- Vitest: `AbortSignal.any` composites are released at realm teardown (`698bddd`).
- Vitest: in-flight work (such as an unawaited dynamic import) finishes before project-pool teardown restores globals. Fixes an intermittent unhandled ReferenceError in nuxt-ui (`04343e1`).
- Vitest: `nativeDom()` gives `node` back to a sibling project whose pool another plugin sets, for example `@cloudflare/vitest-plugin` (`6c477a6`).
- Runtime: focusing a text control uses the document's own Selection when a page mocks `getSelection` (`daf4918`).
- Runtime: Location, History and frame origins follow Chromium (`3467229`, `a364f96`, `afbaf17`, `ac583a7`, `b39a1d1`).
- Runtime: style sheet fixes for `blob:` and `data:` sheets, `@import` cycles and `@import` URLs (`d55fd21`, `7143634`, `66114fb`, `0025e8a`, `2504f2c`).
- Runtime: animations are sampled at the current time on layout reads (`6815c7a`).
- Browser mode: right and middle presses focus and move the caret, and press selection follows Chromium (`64a7d0f`, `12b7f81`, `49e82de`, `e23f4a0`).

### Performance

- Undici stays unloaded on a page's first `AbortController` read: about 10% less own cost on radix-ui and tldraw-ui (`f505817`).
- Realm setup: the environment is resolved once per project (`4d0e507`), and worker-constant setup is shared across realms (`9bd788e`).
- Layout: relayout moves unchanged subtrees' boxes instead of rebuilding them (`948b665`).

### Native bindings

- html5ever and dtoa-short are vendored for Chromium's processing instructions and number format. `THIRD-PARTY-NOTICES.txt` is current (`4393853`, `4f3047e`).
```
