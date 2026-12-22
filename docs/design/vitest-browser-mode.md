# Vitest browser mode

`@native-dom/vitest/browser` runs Vitest browser-mode test files in Node, on native-dom, without starting a browser. This doc explains how. How to use it is in the package [README](../../packages/vitest/README.md#browser-mode) and the [migration guide](../migration.md#from-vitest-browser-mode).

Paths below are relative to `packages/vitest/src`. Vitest references are to Vitest 5, the only major the package supports (`SUPPORTED_VITEST_MAJOR` in `browser/vitest-internals.ts`).

## A real run, and what replaces each part

In Chromium mode, Vitest's main process runs Vite and the browser provider. The provider (`@vitest/browser-playwright`) launches Chromium and opens Vitest's orchestrator page. The orchestrator runs each test file in a tester iframe sized to `browser.viewport`. The tester page sets `window.__vitest_browser_runner__`, then runs Vitest's runner and the test file, loading modules from Vite over HTTP. The tester talks to the main process over a WebSocket RPC: it reports results there, and it sends each action (`__vitest_click`, `__vitest_fill`, ...) there for the provider to run through Playwright.

With `nativeDomBrowser()`, the project is an ordinary Node project, and each part has a stand-in:

| Chromium mode                                       | native-dom                                                                                                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider launches Chromium                          | No browser. `browser.enabled` is off, so Vitest runs the project in a Node pool.                                                                                                              |
| Orchestrator page, one tester iframe per file       | [`realmPool()`](realm-mode.md#managed-forks) gives each file a fresh realm in a reused fork. `browser/setup.ts` sizes the window to `browser.viewport`, as the orchestrator sizes the iframe. |
| Tester page                                         | A native-dom window with layout on. Its `window.parent` is created on demand ([Focus in Vitest browser mode](environments.md#focus-in-vitest-browser-mode)).                                  |
| Modules served by Vite over HTTP                    | Vitest's module runner fetches them from the main process over the worker's RPC. `browser/fetch-ahead.ts` starts the test file's fetches early.                                               |
| `__vitest_browser_runner__`, set by the tester page | A fake set by `installRunnerState()` (`browser/vitest-internals.ts`), from the worker's config.                                                                                               |
| Actions sent over WebSocket to Playwright           | `dispatchCommand()` (`browser/commands.ts`) runs them in the worker, against native-dom's DOM.                                                                                                |
| Project commands run next to the provider           | They still run in the main process, reached over a local socket (`browser/commands/main.ts`).                                                                                                 |
| Results reported over WebSocket                     | Vitest's normal worker RPC.                                                                                                                                                                   |

What stays is Vitest's own client code: `page`, `userEvent`, the locators, `expect.element` and `utils` come from `@vitest/browser`'s files, and the locator classes from `@vitest/browser-playwright`'s. Only the provider behind them is replaced.

## What `nativeDomBrowser()` changes

`nativeDomBrowser()` (`browser/index.ts`) edits the project's config. Its `config` hook:

- sets `test.browser.enabled` to `false` and keeps the rest of `test.browser`, since the client reads `locators`, `providerOptions`, `viewport` and `commands` from it;
- sets browser mode's timeouts, 15 s per test and 30 s per hook, unless the project sets them, since Vitest picks them from `browser.enabled`;
- replaces any environment but native-dom's with the package's own `dist/index.js`, resolved relative to the plugin (Chromium mode ignores `environment`, so a browser project often inherits jsdom or happy-dom), and turns layout on;
- takes the browser profile from `test.browser.instances` unless `environmentOptions.nativeDom.browser` is set ([Browser profiles](browser-profiles.md));
- adds the internal options under `environmentOptions["@native-dom/vitest/browser"]`: integer timer ids, image loading, inline classic scripts and the tester frame;
- selects `realmPool()` unless the project sets a pool;
- sets `test.css` to include every file, since layout and hit testing need the CSS a test imports;
- puts `fetch-ahead.ts` and `setup.ts` before the project's setup files;
- inlines the modules that import `vitest/browser`, so they get the in-process version. The package's own modules in `dist/browser/` are among them: they run through Vite, not Node;
- turns on Vitest's client dependency optimizer unless the project sets it.

Its other hooks:

- `configureVitest` keeps the project's environment over a file's `@vitest-environment` docblock (`keepProjectEnvironment()`), as Chromium mode ignores it. It also serves the project's `test.browser.commands` and Vitest's file commands from the main process.
- `configEnvironment` adds the `browser` resolve condition for the client environment (`clientConditions()`), keeps the modules it inlines out of the optimizer, and merges the project's `optimizeDeps` lists into the client optimizer's.
- `configResolved` adds the package's files and Vitest's browser client files to `server.fs.allow`, and passes what Vite serves to the environment for `<link>` and `@import` ([Style sheets](resources.md)).
- `resolveId` resolves `vitest/browser` and `@vitest/browser/context` to `browser/context.ts`, Vitest's `dist/` paths to the installed files, `@vitest/browser/locators` to `browser/locators.ts`, and `vitest/internal/browser`, when `@vitest/browser` imports it, to `browser/internal-browser.ts`.

Browser mode is turned off rather than given a custom provider, because a provider gets a page URL to open (`openPage(sessionId, url)`). Serving it means loading the orchestrator and tester pages, their module graphs and the WebSocket RPC, which is a browser's job. With browser mode off, the project runs in Vitest's Node pools, which already load modules, isolate files and report results. The cost is that the plugin must put back what Vitest would set for browser mode: the timeouts, the `browser` condition, ignoring the docblock and how `vi.mock` factories evaluate (`readFactoryExportsAtImport()`).

## One test file

1. Vitest's main process has the edited config. The realm pool sends the file to a fork, which makes a fresh realm for it ([Realm mode](realm-mode.md)).
2. The environment (`node/environment.ts`) creates the window with layout on and the browser-mode options, and installs its members on the realm's global.
3. `fetch-ahead.ts` runs first. It starts fetching the remaining setup files and the test file while the setup files run (`fetchEntriesAhead()`, `refreshWarmModulesAfterEntry()`).
4. `setup.ts` imports `context.ts`, whose first import, `runner-state.ts`, fakes the runner state (`installRunnerState()`) and records the runner's deadline (`followRunnerDeadline()`). Vitest's client modules can then load. `setup.ts` installs the Playwright locators and `expect.element`, adds the tester page's `<style>` (body fills the viewport), sizes the window to `browser.viewport` (414×896 by default) and resets the keyboard and pointer for the new document.
5. The test file imports `vitest/browser`, which resolves to `context.ts`. It re-exports Vitest's `page`, `userEvent`, `cdp` and `locators`, with `page.viewport()` and `page.screenshot()` replaced and element actions wrapped (see below).
6. Tests run. Before each, `setup.ts` resets the keyboard, the caret and the pointer (`resetUser()`).
7. At the end, the environment closes the window and the realm is disposed ([Realm teardown](realm-mode.md#realm-teardown)). The command socket to the main process closes once idle.

## One action

`await page.getByRole("button", { name: "Save" }).click()`:

1. `page.getByRole()` is Vitest's. It builds a locator whose selector is Playwright's `internal:role=button[name="Save"i]`, in the class `installLocators()` (`browser/commands/locate.ts`) derives from `@vitest/browser`'s `Locator`.
2. `click()` is Vitest's too. It calls `triggerCommand("__vitest_click", [selector, options])` on the runner state. In Chromium mode that goes over the WebSocket to Playwright. Here the fake runner state passes it to `dispatchCommand()`, which looks it up in the command table (`builtins` in `browser/commands.ts`).
3. `clickAction()` (`browser/commands/click.ts`) takes a place in the input queue (`inputAction()`, `browser/commands/support.ts`), so actions sent together don't interleave.
4. `actInTurn()` and `actionable()` (`browser/commands/actionability.ts`) wait up to the action timeout. They resolve the selector with Vitest's selector engine, check that the element is visible and enabled, scroll it into view, and take the action point: the middle of its first box in the viewport. They then check that the element, or its enclosing button or link, is hit there.
5. In the action's input turn, the point is taken and checked again, since earlier input may have moved the element. The tester gets focus if nothing has it (`focusTester()`).
6. `clickTarget()` moves the mouse there, then presses and releases (`moveToAsync()`, `press()`, `release()` in `browser/input/pointer.ts`), with a microtask checkpoint between press and release. Pointer, mouse and click events follow Chromium's order.
7. Each event goes through `dispatchInput()`, which calls the runtime's user-event hook (`Symbol.for("nativeDom.userEvent")`). The hook dispatches it as trusted, as Chromium does for Playwright's input.
8. `dispatchCommand()` ends with one real macrotask (`providerLatency()`). It stands in for the RPC round trip, during which the page's pending microtasks and tasks settle in Chromium mode.

`userEvent.click(element)` takes a shortcut: `context.ts` names the element by a token that `resolveSelector()` maps back to it, instead of having Playwright generate a selector for it. If the element is detached, the action waits for the generated selector, as in Chromium mode.

## Diagram

```mermaid
flowchart LR
  subgraph main["Vitest main process"]
    vite["Vite and module server"]
    cmds["Project commands<br/>(commands/main.ts)"]
  end
  subgraph fork["Fork: one realm per test file"]
    test["Test file"] --> client["Vitest's client<br/>(page, userEvent, expect.element)"]
    client -- "triggerCommand" --> state["Fake runner state<br/>(runner-state.ts)"]
    state --> dispatch["dispatchCommand<br/>(commands.ts)"]
    dispatch --> input["input/pointer.ts,<br/>keyboard.ts"]
    input -- "trusted events" --> dom["native-dom window<br/>(layout on)"]
  end
  fork -- "module fetches (worker RPC)" --> vite
  dispatch -- "local socket" --> cmds
```

## Which `vitest/browser` APIs work

From `browser/context.ts`, `browser/commands.ts` and `browser/commands/`:

- **Vitest's own code, unchanged.** `page.getBy*()`, `page.elementLocator()`, `locators` (including `locators.extend()`), `expect.element` and its matchers, and `userEvent`'s methods all come from `@vitest/browser`. The commands they send are handled in the worker: `click`, `dblClick`, `tripleClick`, `hover` (and `unhover`), `fill`, `clear`, `selectOptions`, `upload`, `dragAndDrop`, `wheel`, `type`, `tab`, `keyboard` and `cleanup`. Clipboard actions go through the keyboard's `ControlOrMeta` shortcuts.
- **`commands`.** A proxy that calls `dispatchCommand()`: the built-in commands, then those registered with `registerCommands()`, then the project's `test.browser.commands` in the main process. Vitest's `readFile`, `writeFile` and `removeFile` run in the main process with Vitest's checks (`browser/commands/files.ts`).
- **Replaced.** `page.viewport()` resizes native-dom's window and fires `resize`. `utils.getElementError()` builds its message when it is first read. Element actions given an element skip selector generation (above). `server` is a plain object.
- **Differs.**
  - `server.browser` is always `"chromium"` and `server.provider` `"playwright"`, also under the Firefox profile.
  - `cdp()` returns an in-process session that runs only `Input.dispatchMouseEvent`, `Input.dispatchTouchEvent` and `HeapProfiler.collectGarbage` (`browser/commands/cdp-send.ts`), and emits no events.
  - The trace commands (`__vitest_markTrace`, `__vitest_groupTraceStart`, `__vitest_groupTraceEnd`, `__vitest_recordBrowserTrace`) do nothing, and the trace view is off.
  - In a project command's context, `provider.name` is `"native-dom"`, and `page`, `frame`, `iframe` and `context` throw an `Error`.
  - Input and timing details are under [Behavior details](#behavior-details).
- **Throws `NeedsBrowserError`.**
  - `page.screenshot()` and a locator's `screenshot()`, which calls it.
  - `toMatchScreenshot()` (`__vitest_screenshotMatcher`).
  - `cdp().send()` with any other method.
  - `clickAtPoint()` outside the viewport.
  - A command that is neither built in, registered nor in `test.browser.commands`.
  - `cdp()` input and `userEvent.dragAndDrop()` without layout, which the plugin doesn't allow.

## Behavior details

- **Layout and input.** Layout is always on, and the package keeps Chromium's input semantics: pointer boundary-event order, clicks at the element hit at the action point, and clipboard paste through `ControlOrMeta+V`. Actions wait for Playwright's actionability checks and fail when the action times out, as in Chromium.
- **Where actions aim.** Pointer actions aim where Playwright does in Chromium: the middle of the first content box clipped to the viewport (a wrapped link's first line, or the checkbox for a `<label>` around a checkbox). The hit is checked against the enclosing button or link, and retries scroll with Playwright's alignments (none, `end`, `center`, `start`). The viewport is scrolled up front as Chromium's `scrollIntoViewIfNeeded` does (a partly visible box to the nearer edge, a hidden one centered). Scroll containers inside it scroll only after a hit test misses, so the common action walks no ancestors. A target that a nested scroller clips but whose middle is still visible is clicked without scrolling that scroller, where Chromium would scroll it.
- **No stable wait.** Playwright waits for the same box on two animation frames before a pointer action, so an action on an element in a transition lands after it. Here it lands mid-transition. Adding the wait would cost about a frame per action while anything animates, and it would need measuring first. Without it, a press or release goes to its target while that target is connected, where Chromium hit-tests each input event. Otherwise the release of a click on a popup that floating-ui is still positioning would land where the popup moved from. So a layout shift on mousedown doesn't move the release here, as it does in Chromium.
- **Input order.** Clicks, hovers and keyboard actions go through one input queue (`inputAction` and `inputTurn` in `commands/support.ts`, `test/browser-fixture/input-order.test.ts`). Chromium dispatches input from one queue, and Playwright sends an action's move, press and release together, so the events of actions sent at once (under `Promise.all`) never interleave. Of two that can act at once, the one sent first acts first, although the in-process lookup of an element handle finishes before a locator's. An action sent earlier that still waits for its target after a task lets later ones act, as Playwright's would. The order holds in Chromium for actions that take the same round trips: a forced click skips Playwright's stability checks and can overtake one sent before it. A pointer action takes its action point and checks the hit again in its turn (`actInTurn` in `commands/actionability.ts`), since input that ran while it waited may have moved, covered or replaced its element. When that check fails, it waits again within the same timeout, as Playwright's hit check retries it. A forced action that Chromium would send to its stale point goes to its element's new point instead. Each action starts only after the page's timers that are already due have run, before it looks for its target: an action reaches Chromium as an RPC, and the page's event loop runs them meanwhile. The in-process provider would otherwise reach the next action within the test's microtasks, as in bits-ui's pin input, whose 10 ms selection-sync timer then ran between an ArrowLeft and its `selectionchange`. bits-ui's "DropdownMenu dismisses a native outside click sent right after the opening click" needs the order. Drags, wheel, `fill()`, `selectOptions()`, `upload()` and `cdp()` input don't use the queue yet, so they can still interleave with another action sent at the same time.
- **Mouse events.** Mouse input follows what Chromium 158 does with Playwright's mouse (`input/pointer.ts`, `test/browser-fixture/pointer-events.test.ts`):
  - A press or release whose target an earlier handler removed or replaced hit-tests its point again.
  - A mouse event goes to its pointer event's target or, once a handler removed it, the nearest connected ancestor.
  - There is no click without the pointerdown target.
  - A cancelled pointerdown holds back `mousemove` and `mouseup`.
  - Pressure is 0.5 while a button is down, button is -1 on moves and boundary events, and mouse events, `click` and `contextmenu` use whole pixels.
  - A press on a button, link or select keeps the page's selection.
  - Mouse events' `offsetX`/`offsetY` are computed from the whole-pixel position. Chromium rounds the fractional one, so they can differ by one.
  - A move's events (`hover()`, and the move before a click, a drag's press and release, or `cdp()`'s `mouseMoved`) each run with the page's microtasks settled before the next one (`moveToAsync`), as Chromium dispatches each from an empty stack. bits-ui's tooltip closes from a `pointerleave` microtask, and the next trigger's `pointerover` must see that. Presses, releases and a touch tap's mouse events still dispatch together. A click's press and release, and a multi-click's clicks, have only a microtask checkpoint between them, no task: in Chromium a timer, message or animation frame that `pointerdown` queues runs after the `click`. bits-ui's link preview closes from such a timer.
- **Trusted events.** The provider's actions and `cdp()` input dispatch trusted events (`isTrusted` true), as Chromium does for Playwright's and CDP's input: pointer, mouse, touch, wheel, drag, key and text-input events, and the click and the input and change events of a key's default action. They go through the runtime's user-event hook (`Symbol.for("nativeDom.userEvent")`), which marks an event trusted before dispatching it. A key's click (Enter on a button, link or summary, Space on a button, an arrow key's radio, the submitter of an implicit submission) goes through the user-input hook instead, which runs `click()`'s steps with a trusted event, so a listener that calls `click()` again fires nothing more, as in Chromium. Page code can't reach it, so its `new Event()`, `dispatchEvent()` and `click()` stay untrusted, also inside an action's listeners. The input and change events of `selectOptions()`, `upload()` and `fill()` of a date, color or range input stay untrusted, because Playwright fires them from its injected script (checked in Chromium 158). The actions still report focus-visible input, close requests and light dismiss through the user-input hook, which runs the same steps as for a trusted event. The user decided this (2026-12-15) after bits-ui's popover test "shadow outside callback preserves trusted event properties" failed: libraries read `isTrusted` to tell the user's input from their own, and the actions stood for the user's input but were untrusted, unlike in Chromium.
- **Pointer capture.** Capture state lives in the runtime (`events/pointer-capture.ts`): one target per pointer id and document. `setPointerCapture()` makes it pending, and the input layer processes it before each event of the mouse pointer through the user-input hook, firing `gotpointercapture` and `lostpointercapture` and sending the pointer and mouse events (and the click) to the capture target. Without input, capture is only that state, so jsdom-style suites that fire synthetic pointer events see `hasPointerCapture()` as before. native-dom doesn't throw for pointer ids that aren't active. Touch pointers keep `touch.ts`'s implicit capture, which doesn't consult this state yet.
- **Locator names in actions.** In Chromium mode, actions such as clicks and hovers resolve their locator in Playwright, while `expect.element` and the locator methods use Vitest's in-page engine (ivya). The two compute names from `::before` and `::after` content differently. Playwright reads alternative text: `content: "\ea50" / ""` adds nothing to the name. ivya only strips the outer quotes of the whole value, so the heading's name ends in `\ea50" / "`. native-dom resolves actions with ivya too, so `getByRole("heading", { name: "Beta", exact: true }).click()` timed out where Chromium mode passes (9 Trilium ckeditor5 tests). Actions therefore resolve with each pseudo-element's content rewritten to Playwright 1.66's result (`commands/pseudo-content.ts`, `test/browser-fixture/pseudo-names.test.ts`), and `expect.element` keeps ivya's rule, as in Chromium mode. An element's own `content` value, which Playwright also reads, isn't covered, because ivya never reads it.
- **Drag and drop.** `userEvent.dragAndDrop` runs Playwright's `dragTo` (press on the source, move to the target, release), with HTML drag and drop from a draggable source in Chromium's order (`input/drag.ts`). The `DataTransfer` has no protected or read-only modes.
- **No user-event.** Browser mode doesn't use `@testing-library/user-event`. Keys go through `input/keyboard.ts`, clicks and hovers through `input/pointer.ts`, and the clipboard shortcuts, `selectOptions()` and `upload()` through the command table and the runtime's editing ([Editing](editing.md)). A project doesn't install it, and its second `@testing-library/dom` and aria-query aren't loaded (dd262e7).
- **`cdp()`.** It returns an in-process session for the CDP methods tests use to drive input and memory. `Input.dispatchMouseEvent` and `Input.dispatchTouchEvent` go through `pointer.ts` and `touch.ts` at the element hit at the point, and `HeapProfiler.collectGarbage` runs a full collection (Node's `gc()`, taken through `--expose-gc` set for the moment it takes). Any other method throws `NeedsBrowserError`, since there is no CDP connection to forward it to. Touch follows Chromium's gesture handling (touch slop, the browser's `pointercancel` when touch-action lets it pan, the tap's mouse events and click), but every touch event is cancelable, because the package can't see whether a page's listeners are passive.
- **Timers and images.** Timers return integer ids, as in Chromium. This is an internal mode only browser mode selects ([Timer handles](environments.md#timer-handles)), because browser-mode tests are written against a browser and some count only `typeof id === "number"` handles as cleared (0159195). The window's `fetch()` then uses a timer-free undici Agent, so browser mode has no fetch timeouts. Images load ([Image loading](image-loading.md)).
- **Timeouts.** Vitest picks its browser-mode defaults from `browser.enabled`, which the plugin turns off, so the plugin applies them: 15 s per test and 30 s per hook unless the project sets them. An action without a timeout of its own (and no `providerOptions.actionTimeout`) gets what is left of the test's, read from the deadline Vitest's runner sets, not a 5 s provider default. A click on a button enabled after 6.5 s in a 20 s test passes, as in Chromium.
- **File access.** The plugin adds its own files and Vitest's browser client files to `server.fs.allow`, as `nativeDom()` adds its setup files. Vite serves them through the module runner, and an install outside the workspace root (pnpm's global virtual store) would fail every file.
- **Dependencies.** Testing Library is not inlined. Only packages that import `vitest/browser` are inlined, plus dependencies Node would load a second copy for (above). Vitest's client dependency optimizer is on unless the project sets it (`test.deps.optimizer.client.enabled`). A browser loads the dependencies Vite pre-bundles, and in Node the optimizer bundles those `optimizeDeps.include` lists the same way. The plugin keeps `vitest`, `vitest/browser` and the packages it inlines out of the bundle.
- **Project commands.** Projects' own `test.browser.commands` run in Vitest's main process over a local socket, as Chromium mode runs them next to the provider. That keeps one copy of their state per run instead of per worker (base-ui-solid's `renderOnServer` started a Vite SSR server in each worker that used it). Commands that act on the page need in-process versions registered with `registerCommands()`, which take precedence. Vitest's built-in `readFile`, `writeFile` and `removeFile` run there too, with Vitest's semantics (the project's root, the `server.fs` check, `api.allowWrite`). The command socket closes once idle, so it doesn't hold a module, and in realm mode a file's realm, for the rest of the worker.
- **Lazy modules.** Each file fetches every module its setup imports from the main process, so code that only some tests reach, such as the keyboard, loads on first use ([Browser-mode modules](performance.md#browser-mode-modules)).
- **Focus and scripts.** The tester starts unfocused and gets a parent on demand. The plugin enables inline classic scripts created by the test document. See [Focus in Vitest browser mode](environments.md#focus-in-vitest-browser-mode) and [Dynamically inserted scripts](environments.md#dynamically-inserted-scripts).
- **Profiles.** The browser profile comes from the browser-mode instance the plugin replaces ([Browser profiles](browser-profiles.md)).

## Private parts of Vitest it uses

Vitest has no public API for running its browser client outside a browser. The header of `browser/vitest-internals.ts` lists the private parts the package uses, and the code for each is in that file. When one changes in a Vitest release:

- **Runner globals** (`__vitest_browser_runner__`, `__vitest_worker__` on the window). A field the client reads that the fake lacks breaks `page`, actions or `expect.element`, at import or at the first call.
- **Client modules outside the exports** (`@vitest/browser/dist/context.js`, `expect-element.js`, `locators.js`, `@vitest/browser-playwright/dist/locators.js`). A renamed or moved file fails to resolve, and every test file fails to load.
- **`vitest/internal/browser`.** The stand-in re-exports it. A removed export fails the import; a changed `stringify` changes only what the stand-in skips.
- **The worker's current test file.** Project commands get no `testPath`.
- **The runner's `_deadline`.** Actions without a timeout fall back to `providerOptions.actionTimeout` or 30 s instead of the test's remaining time.
- **The worker RPC and the fs module cache format.** Fetching ahead and the warm-modules refresh stop matching the runner's requests. Modules still load, in Vitest's order.
- **`providedOptions`.** The realm pool can't tell the user's worker settings from Vitest's defaults.
- **The module mocker's `resolveFunctionMock()`.** A `vi.mock` factory's throwing getter no longer rejects the import, as it does in Chromium mode. The wrapper does nothing when the method is gone.
- **A specification's `_docblock`.** Files with a `@vitest-environment` comment run in that environment.

Some private uses are outside that file and missing from the header:

- **The `__vitest_*` command names and their arguments** (`builtins` in `browser/commands.ts`). A renamed command throws `NeedsBrowserError` for every action that sends it.
- **The worker state's `ctx.files`**, read by `refreshWarmModulesAfterEntry()`. Without it the warm-modules refresh doesn't run.
- **`__vitest_vm_context__.externalModulesExecutor`** in a realm (`node/realm.ts`, `installRequireEsmFacade()`). Without it the `require(esm)` facade isn't installed.
- **The `__vitest__` Vite environment** (`node/realm-pool.ts`, `resolveEnvironmentId()`). Without it each file resolves its environment again.
- **`Vitest.reporters`** (`node/realm-pool.ts`, `otherDomFiles()`). Without it there is no warning for files that select happy-dom or jsdom.

`checkVitestVersions()` refuses any Vitest major but the supported one, so a new major fails with a message naming the package rather than in one of these ways.

## What Vitest could make public

A draft proposal for Vitest is on `wip/perf-2-t922` (`research/t922/browser-client-api-proposal.md`). It is not posted. It asks for one experimental entry, for example `createTester()` in `@vitest/browser/tester`, that returns `page`, `userEvent`, `cdp`, `locators`, `utils`, `commands` and `server`. The caller passes the provider whose locators it uses, a `triggerCommand(name, args, context)` callback and, optionally, a CDP session. Vitest would build the runner state from the worker's config and runner, install `expect.element`, and treat the iframe scale as 1.

That would remove the `dist/` paths, the fake runner state, the `_deadline` accessor, the `locators.ts` stand-in and `currentTestPath()`. The rest stays: the faster `stringify` in `internal-browser.ts`, the `page.viewport()` and `page.screenshot()` replacements, the RPC wrapper, `providedOptions`, and the version check until the entry is stable. The mocker wrapper and `_docblock` would go only with a later step the draft leaves out: a provider that runs the tester in the Node pool with `browser.enabled` on.
