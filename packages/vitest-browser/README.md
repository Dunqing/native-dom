# @native-dom/vitest-browser

Runs Vitest browser-mode tests in Node on `native-dom`, without starting a browser.

It supports Vitest 5, the latest major, with `@vitest/browser-playwright` as the project's provider.

Moving a browser-mode suite, or keeping some tests on a real browser? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#from-vitest-browser-mode).

`vitest/browser` (`page`, `userEvent`, locators, `expect.element`, `commands`) resolves to Vitest's own client code running in the test worker, on top of an in-process provider that acts on native-dom's DOM the way Playwright drives Chromium:

- Layout is always on, so it needs a native-dom binding built with the `layout` feature (the published one includes it from 0.0.11); the plugin throws on a binding without it.
- Actions wait for Playwright's actionability checks on the located element, up to the action timeout (the `timeout` option, else `providerOptions.actionTimeout`, 5000 ms by default): clicks and hovers until it is visible, enabled (clicks) and is the element hit at the action point, `fill()` and `clear()` until it is visible, enabled and editable, `selectOptions()` until it is visible and enabled. An action that times out fails without acting, as in Chromium; `force: true` skips the checks.
- Clicks and hovers happen at the element's center (or the `position` you pass), on the element hit there, with `clientX`/`clientY` and the held modifier keys set.
- Pointer input follows Chromium's order: `pointerout`, `pointerleave` (inner to outer), `pointerover`, `pointerenter` (outer to inner), then the mouse equivalents, then the move events; a press focuses the nearest click-focusable ancestor; `click` is a `PointerEvent` on the nearest common ancestor of the press and the release; `dblClick()` and `tripleClick()` send Chromium's click counts in `detail`; a disabled form control gets the pointer events but no mouse events or clicks.
- The keyboard handles Chromium's editing shortcuts: `ControlOrMeta+V`, `+X` and `+C` paste, cut and copy through the clipboard (so `userEvent.paste()` works), and `Control+Backspace`/`Delete` delete a word.
- Each test file starts at `test.browser.viewport` (Vitest's default is 414×896), the size Vitest gives the tester iframe in Chromium; `page.viewport()` resizes the window and re-evaluates media queries.
- `setTimeout()` and `setInterval()` return integer ids, as in Chromium, not the Node `Timeout` objects `@native-dom/vitest` returns. As before, the window's `fetch()` then runs without undici's timeouts or kept-alive connections.
- CSS that a test imports is processed, as a browser loads it.

Screenshots, `toMatchScreenshot()`, drag and drop and CDP need a real browser and throw `NeedsBrowserError`.

## Usage

Add the plugin to the browser project. It turns `test.browser` off for that project and keeps its other browser options (locators, provider options):

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest-browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    include: ["src/**/*.browser.test.ts"],
    browser: { enabled: true, provider: playwright(), instances: [{ browser: "chromium" }] }
  }
});
```

It doesn't add `nativeDom()` from `@native-dom/vitest/config`: on Vuetify's browser-mode suite its larger young generation added about a quarter to peak memory and didn't change wall time.

With `test.projects`, put the plugin in the browser project's own `plugins`: Vitest doesn't give projects the root config's plugins.

The plugin sets:

- `test.environment`: `@native-dom/vitest`, with `environmentOptions.nativeDom.layout: true` (layout stays on even if the project sets it off).
- `test.pool`: `"threads"`, unless the project sets one. In browser-mode suites it was as fast as `forks` or faster, with less memory and the same pass counts.
- `test.css`: `{ include: /.+/ }`, unless the project sets it.
- A setup file of its own, before the project's.
- `test.server.deps.inline`: `@vitest/browser*`, `vitest-browser-*` and this package, so their imports of `vitest/browser` reach the in-process version. Add any other dependency that imports `vitest/browser`.
- `test.deps.optimizer.client.enabled`: `true`, unless the project sets it. In the browser, Vite pre-bundles dependencies; in Node, Vitest's client optimizer bundles the ones `optimizeDeps.include` lists the same way (it doesn't discover others). The plugin keeps `vitest`, `vitest/browser` and the packages it inlines out of that bundle.

The keyboard actions, `selectOptions()` and `upload()` run through `@testing-library/user-event`, which the package loads on the first such action of a test file, not with its setup file. Clicks and hovers don't use it.

Where user-event and Chromium differ, the package performs Chromium's default action itself: in text inputs and textareas, the arrow keys, Home and End move the caret (Shift extends the selection; ArrowUp and ArrowDown go to the start and end of an input, and between the hard lines of a textarea), and Ctrl or Meta with V, X, C, Backspace and Delete paste, cut, copy and delete a word.

## Custom commands

A project's `test.browser.commands` run in Vitest's main process, as in Chromium mode: once per run, not in each worker, so state they keep (a server they start, a counter) is shared by every test file. Each gets a context with `testPath`, `sessionId` (one per worker), `project` and `triggerCommand`; arguments and results cross as JSON, as through Vitest's browser RPC (`undefined` is kept, an `Error` becomes a plain object), and a command's error rejects the call with its name and message. There is no browser provider behind them: `context.provider.name` is `"native-dom"`, and `context.page`, `frame`, `iframe` and `context` throw `NeedsBrowserError`.

A command that acts on the page through Playwright needs an in-process version instead, which replaces the project's command of the same name. Register it from a setup file:

```ts
// test/native-dom-commands.ts, listed in test.setupFiles
import {
  clickAtPoint,
  registerCommands,
  resolveSelector
} from "@native-dom/vitest-browser/commands";

registerCommands({
  async clickCenter(selector: string) {
    const rect = resolveSelector(selector).getBoundingClientRect();
    await clickAtPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  }
});
```

`commands.clickCenter(...)` from `vitest/browser` then calls it. A command that is neither registered nor in `test.browser.commands` throws `NeedsBrowserError`. `@native-dom/vitest-browser/commands` also exports `pointAt()` (where Playwright would act on an element, and the element hit there), `hitsElement()`, `realSetTimeout` (captured before tests install fake timers) and `nativeWindowApi()` (window size and device settings).

## Reused workers

`isolate: false` with `pool: "threads"` and the per-file reset from `@native-dom/vitest/reset` works here too; it is optional. List the reset first among the project's `test.setupFiles` (see `@native-dom/vitest`'s README, "Reused workers"). It cut the wall time of the Vuetify and bits-ui browser-mode suites by about a third, but only Vuetify passed the same tests as with isolation: libraries that register test hooks when a module loads (`vitest-browser-svelte`'s cleanup, Testing Library adapters) do so for the first file of each worker only, and need them registered again in a setup file. Compare pass counts over a few runs before relying on it.
