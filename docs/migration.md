# Migrating to native-dom

Compare new failures with [Chromium 158](compatibility.md). If Chromium behaves like native-dom, the test may depend on a quirk of the old environment.

[From jsdom](#from-jsdom) · [From happy-dom](#from-happy-dom) · [From Vitest browser mode](#from-vitest-browser-mode) · [Notes per library](#notes-per-library) · [Options](options.md) · [Guide for coding agents](agents.md)

## Migrate a suite

Record a baseline run, switch the environment, compare the runs test by test, then classify each new failure against Chromium and fix the test or report the gap. [Migrate an existing suite](agents.md#migrate-an-existing-suite) gives the commands and a script that compares the runs. Keep the project's pool. [Compare pools](agents.md#compare-vitest-worker-pools) only when speed or memory matters.

## Classify a failure

Each row gives the kind of failure: Chromium behavior (fix the test), Browser ([unsupported by design](compatibility.md#unsupported-by-design), not a bug to report), Setting, Config, a deliberate Deviation from Chromium, or Vitest (a Vitest bug). For a thrown `NotSupportedError` or `NeedsBrowserError`, see [Errors for unsupported APIs](#errors-for-unsupported-apis). When no row fits, [check the test in Chromium](agents.md#classify-each-failure).

| The failure shows                                                                                                                             | Kind      | Section                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `getComputedStyle()` reads `""`, or `isVisible()` is false, for a component mounted without attaching it                                      | Chromium  | [detached computed style](#detached-computed-style)                                                                                   |
| `toHaveStyle()` expected `calc()`, `rem`, `var()` or a color name, and received a computed value (`px`, `rgb()`)                              | Chromium  | [resolved computed style](#resolved-computed-style)                                                                                   |
| A snapshot differs only in inline styles: shorthands, `0px`, `rgb()`, simplified `calc()`, `overflow-wrap`                                    | Chromium  | [CSS serialization](#chromium-css-serialization-in-snapshots)                                                                         |
| A snapshot differs only in `&lt;` and `&gt;` inside attribute values                                                                          | Chromium  | [attribute escaping](#attribute-escaping-in-snapshots)                                                                                |
| A test needs real sizes, positions, `elementFromPoint()` or scrolling, and reads zeros or `null`                                              | Setting   | [layout is off by default](#layout-is-off-by-default): turn layout on for those files                                                 |
| With layout on: `scrollTop` stays 0, an event at `(0, 0)` misses, a geometry mock meets real sizes                                            | Chromium  | [tests calibrated to zero geometry](#tests-calibrated-to-zero-geometry)                                                               |
| A scroll lock adds no padding; `documentElement.clientWidth` isn't 0                                                                          | Chromium  | [the viewport has a width](#the-viewport-has-a-width)                                                                                 |
| A test assigns `innerWidth` to reach a breakpoint, and media queries don't change                                                             | Chromium  | [assigning innerWidth](#assigning-innerwidth-doesnt-resize)                                                                           |
| A library takes its real-browser path: MUI's "anchorEl prop provided to the component is invalid", browser-only tests run                     | Chromium  | [libraries that take native-dom for a browser](#libraries-that-take-native-dom-for-a-browser)                                         |
| A React state update outside `act()` from a `ResizeObserver`; an `IntersectionObserver` target never intersects                               | Chromium  | [observers deliver](#resizeobserver-and-intersectionobserver-deliver)                                                                 |
| A test of a component that uses `ResizeObserver` fails in some runs only                                                                      | Chromium  | [observers deliver](#resizeobserver-and-intersectionobserver-deliver): wait for the first observation                                 |
| `TypeError: Cannot set property width of #<VisualViewport> which has only a getter`, or another getter-only member                            | Chromium  | [assigning read-only members](#assigning-read-only-members-in-tests)                                                                  |
| `NoModificationAllowedError` from `Object.assign(getComputedStyle(el), …)`                                                                    | Chromium  | [computed style is read-only](#computed-style-is-read-only)                                                                           |
| `fireEvent.change(el)` after `el.value = v` doesn't call a React `onChange` on an `<input>` or `<textarea>`                                   | Chromium  | [React change events](#react-change-events-after-a-value-assignment)                                                                  |
| A `<textarea>` value reads `\n` where the test set `\r\n`                                                                                     | Chromium  | [textarea line breaks](#textarea-values-normalize-line-breaks)                                                                        |
| A focus handler that calls `select()` runs twice; `select()` moved `document.activeElement`                                                   | Chromium  | [select() focuses](#select-focuses-the-control)                                                                                       |
| An expected `arialabel` attribute is `aria-label`                                                                                             | Chromium  | [ARIA reflection](#aria-reflection)                                                                                                   |
| Code takes its Web Animations path; a test expected `element.animate` to be `undefined`                                                       | Chromium  | [Element.animate exists](#elementanimate-exists)                                                                                      |
| A copy helper or editor calls `document.execCommand()` and gets a different result                                                            | Chromium  | [document.execCommand exists](#documentexeccommand-exists)                                                                            |
| A copy helper calls `navigator.clipboard.write()`, so a spy on `writeText()` never fires                                                      | Chromium  | [ClipboardItem exists](#clipboarditem-exists)                                                                                         |
| `IndexSizeError` from `input.size = 0`, or a `TypeError` from a setter such as `video.srcObject = {}`                                         | Chromium  | [setters that reject a value](#setters-that-reject-a-value-throw)                                                                     |
| `window.event` is defined (from happy-dom)                                                                                                    | Chromium  | [window.event](#windowevent)                                                                                                          |
| `TypeError: Cannot redefine property: location`, or `vi.stubGlobal("location", …)`, `vi.spyOn(location, …)` or `delete window.location` fails | Chromium  | [location can't be replaced](#windowlocation-cant-be-replaced); Jest: [under Jest](#location-cant-be-replaced-under-jest-or-register) |
| `validationMessage` text differs                                                                                                              | Chromium  | [validation messages](#validation-messages)                                                                                           |
| `:invalid`, `:in-range` or `:disabled` match differently; a selector the old environment rejected is accepted                                 | Chromium  | [form pseudo-classes](#form-pseudo-classes-and-constraints)                                                                           |
| A Vue `<Transition>` hasn't finished after a test awaits two animation frames                                                                 | Chromium  | [two animation frames](#tests-that-wait-two-animation-frames-for-a-transition)                                                        |
| `event.timeStamp` doesn't follow fake timers                                                                                                  | Chromium  | [event timeStamp](#event-timestamp-under-fake-timers)                                                                                 |
| An error thrown in a listener, timer or frame callback fails the run                                                                          | Chromium  | [uncaught errors](#uncaught-errors-fail-the-test)                                                                                     |
| `document.activeElement` didn't change after `focus()` on a hidden element                                                                    | Chromium  | [focus on hidden elements](#focus-on-hidden-elements)                                                                                 |
| A test expects a numeric timer id (`typeof id === "number"`, a map keyed by it)                                                               | Deviation | [timer handles](#timer-handles-are-node-timeout-objects): native-dom returns Node's `Timeout`, as Vitest's jsdom environment does     |
| A `getBoundingClientRect` mock built with `{ ...rect }` returns `undefined` fields                                                            | Chromium  | [DOMRect in mocks](#domrect-in-mocks)                                                                                                 |
| `window.happyDOM` is undefined; a library takes its non-happy-dom path                                                                        | Chromium  | [no window.happyDOM](#no-windowhappydom)                                                                                              |
| Accessible names lose a space (`Open3`), or role queries find other elements than under happy-dom                                             | Chromium  | [Chromium behavior happy-dom lacks](#chromium-behavior-happy-dom-lacks): load the app's CSS before changing the assertion             |
| `DOMParser` returns a `parsererror` document for XML happy-dom accepted, such as `xlink:href` without `xmlns:xlink`                           | Chromium  | [Chromium behavior happy-dom lacks](#chromium-behavior-happy-dom-lacks)                                                               |
| Browser mode: an action throws `TimeoutError`                                                                                                 | Chromium  | [actions that time out](#actions-that-time-out)                                                                                       |
| Browser mode: a test passes only at another viewport size                                                                                     | Chromium  | [the viewport is `browser.viewport`](#the-viewport-is-browserviewport)                                                                |
| A global that a `<script src>` should define is missing, or a script's `load` never fires                                                     | Browser   | [external scripts aren't loaded](#external-scripts-arent-loaded): evaluate the script's source in the test                            |
| A test waits indefinitely for an image's `load` or `error` event in plain Vitest or Jest                                                      | Browser   | [Image loading](design/image-loading.md) requires [browser mode](#use-the-browser-api-in-both-projects).                              |
| `Failed to start forks worker` and the file's tests are missing from the totals, after a switch from happy-dom                                | Config    | [happy-dom docblock options](#no-windowhappydom)                                                                                      |
| `Cannot find module` on a vm pool for a path one directory off, as from khroma's `.//index.js`                                                | Vitest    | [double-slash imports](compatibility.md#known-gaps): inline the package                                                               |
| `NeedsBrowserError: [native-dom] … needs a real browser`                                                                                      | Browser   | [needs a real browser](#tests-that-need-a-real-browser)                                                                               |
| `NotSupportedError` from `location.reload()` or a `javascript:` URL; a test expects the next page after a navigation                          | Browser   | [Navigation](#navigation); put `reload()` behind a function the test can mock                                                         |
| `TypeError: … is not an option; did you mean …?`                                                                                              | Config    | [Options](#options) and [`docs/options.md`](options.md)                                                                               |

## From jsdom

### Detached computed style

`getComputedStyle()` of an element outside a document returns an empty style, as in Chromium and happy-dom, so tests that mount without attaching and then read computed styles, CSS variables or `isVisible()` get `""`. Attach what you check, or read `element.style.getPropertyValue(…)` when the inline value is what the test means:

```ts
const wrapper = mount(Component, { attachTo: document.body });
// …
wrapper.unmount();
```

### Resolved computed style

`getComputedStyle()` returns computed values, as Chromium does: `rem`, `calc()` and `var()` are resolved and colors read `rgb()`. Compare with what Chromium computes (`toHaveStyle({ color: "rgb(255, 0, 0)" })`), or check `element.style.width` when the test is about what the component wrote.

### Chromium CSS serialization in snapshots

Inline styles and CSSOM text serialize as Chromium does, so old snapshots change:

- Longhands fold into shorthands: `flex: 1 1 0px`, `gap: 0px 16px`, `outline: none`.
- Zero lengths get units (`translate(0px, -200%)`, `rect(0px, 0px, 0px, 0px)`), and `translateX(-0%)` reads `translateX(0%)`.
- Colors read `rgb()`, and `word-wrap` reads `overflow-wrap`.
- `calc()` simplifies (`calc((100% - 18px) / 2 - 2px)` reads `calc(50% - 11px)`) and numbers keep 6 significant digits (`33.3333%`).
- `animation: none` serializes every component (`auto ease 0s 1 normal none running none`).
- An invalid value is dropped, so the element may have no `style` attribute, and setting a property to `""` doesn't add one.

Update the snapshots once (`vitest -u`) and check that each change is one of these.

### Attribute escaping in snapshots

`outerHTML` and `innerHTML` escape `<` and `>` in attribute values as `&lt;` and `&gt;`, as current Chromium does. Update the snapshots.

### Layout is off by default

Without layout, geometry is jsdom's: boxes are zero-sized, `elementFromPoint()` finds nothing and scroll offsets are stored numbers. Turn layout on when a test needs real geometry (positioning, virtual lists, scroll containers, overflow):

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } }
  }
});
```

Geometry then follows Chromium. `NATIVE_DOM_LAYOUT=1` or `0` overrides the option for every window.

### Tests calibrated to zero geometry

With layout on, tests that relied on zero geometry fail as in Chromium: the body's 8 px margin puts an event at `(0, 0)` outside your content, `scrollTop` is clamped to the real scroll range even when `scrollHeight` is mocked, and a size mock on one element meets real sizes everywhere else. Keep layout off for those files in a [separate project](#split-by-file-name), or remove the mocks.

Vitest's `BaseSequencer` orders files by project name before duration, so files of a layout project named after the main one (`client-layout` after `client`) start last, slow ones included. In Trilium, the layout project took 30.8-33.2 s named `client-layout` and 22.4 s named `a-layout`. Give the slower project a name that sorts first.

### The viewport has a width

`innerWidth` and `documentElement.clientWidth` are the viewport width (1024 by default), with or without layout. jsdom's `clientWidth` is 0. A scrollbar measured as their difference is 0, as in Chromium without a scrollbar, so scroll locks add no gutter. Tests that expect one need a mock of `innerWidth`.

### Assigning innerWidth doesn't resize

`innerWidth` and `innerHeight` are [Replaceable], as in Chromium, so `window.innerWidth = 500` changes the property only: the viewport, media queries and `vw` stay, and no `resize` fires. Resize with `window.resizeTo(width, height)`, the `width` and `height` window options, or `page.viewport()` in browser mode.

### Libraries that take native-dom for a browser

The user agent is Chrome's for the host OS (`Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36` on Linux), with Chrome's `navigator.platform` and `vendor`. Libraries that check for jsdom or happy-dom, or sniff for Chrome, take their browser path, which often expects a laid-out page. Turn [layout on](#layout-is-off-by-default) for those suites. The [`platform` option](options.md#native-domvitest-and-vitest-environment-native-dom) pins the OS, for tests of Ctrl and ⌘ shortcuts that must pass on a Mac and on Linux CI.

### Assigning navigator properties

`navigator.clipboard`, `navigator.userAgent` and the other `navigator` attributes are writable here, so `navigator.clipboard = stub` works. This is a leniency: in Chromium they are getters, and the assignment throws in strict code. For code that also runs in a browser, use `Object.defineProperty(navigator, "clipboard", { value: stub, configurable: true })`. Until one is assigned, `navigator` has no own properties, as in Chromium.

### Assigning read-only members in tests

The Vitest and Jest environments let a test assign `document.fonts`, `document.fullscreenElement` and an `InputEvent`'s `dataTransfer`, and make `CanvasRenderingContext2D` constructible so canvas mocks load. Other read-only members throw a `TypeError` in strict code, as in Chromium 158.

`visualViewport` is one of these. jsdom 31 and happy-dom 21 have none, so a suite that assigned `visualViewport.width` there assigned it on a stub of its own; native-dom has Chromium's object, whose `width` is a getter. Define the value instead (`Object.defineProperty(visualViewport, "width", { value: 500, configurable: true })`), or resize with `window.resizeTo(500, 400)`, which changes `visualViewport.width` and `innerWidth`.

### ResizeObserver and IntersectionObserver deliver

Both exist and deliver an initial observation, as in Chromium. React tests can then see state updates outside `act()`, and without layout every box measures 0×0 and no target intersects. Turn layout on, wrap the work in `act()`/`waitFor`, or, for a suite written against their absence, `delete globalThis.ResizeObserver` in a setup file.

A `ResizeObserver` delivers its first observation at a later rendering step, also for a 0×0 or detached target, as in Chromium 158, so a test can see it arrive between two assertions: one migrated suite failed 5 of 41 runs. Wait for the state the observation causes (`waitFor`, `findBy*`).

### ARIA reflection

Elements reflect ARIA attributes as properties (`ariaLabel`, `ariaExpanded`), so frameworks that prefer DOM properties (Vue) write `aria-label` where under jsdom they wrote `arialabel`. Read the `aria-*` attribute in the test.

### Element.animate exists

The Web Animations API exists, as in Chromium, so code that checks for it takes its animated path and tests that expect it `undefined` fail.

### document.execCommand exists

`document.execCommand()` edits as Chromium 158 does ([Editing](design/editing.md)), so code that checks for it takes a different path than under jsdom. Unsupported commands (`paste`, `removeFormat`, …) return `false`. `copy` writes the selection to the window's own clipboard, which a mock assigned to `navigator.clipboard` doesn't see: read it with `await navigator.clipboard.readText()`, or mock `document.execCommand`.

### ClipboardItem exists

`ClipboardItem` and `navigator.clipboard.write()` exist, as in Chromium, so copy helpers that check for `ClipboardItem` call `write()` and a spy on `writeText()` (such as user-event's clipboard stub) never fires. Spy on the call Chromium makes, or `delete globalThis.ClipboardItem` in a setup file.

### window.event

`window.event` holds the event being dispatched, as in Chromium and jsdom (happy-dom has none).

### window.location can't be replaced

`window.location` and its members are unforgeable, as in Chromium: `delete window.location`, `Object.defineProperty(window, "location", …)`, `vi.stubGlobal("location", …)` and `vi.spyOn(location, "reload")` throw. Vitest's jsdom environment allows them only because it copies the window onto the global. Use `history.replaceState` (same origin), start at another URL with `environmentOptions.nativeDom.url`, or put the code that reads `location` behind a function the test can mock. Assigning `location.href` changes only the URL ([Navigation](#navigation)).

### location can't be replaced under Jest or register

`@native-dom/jest-environment` and `@native-dom/runtime/register` make `location` non-configurable too, so `Object.defineProperty`, `jest.replaceProperty` and `jest.spyOn` on `window.location` or its members throw, as under jest-environment-jsdom, and `delete window.location` leaves it. Spy on your own wrapper. Start at another URL with `testEnvironmentOptions.nativeDom.url` (or `register({ url })`), and change it with `history.replaceState(null, "", "/next?q=1")` or `location.hash`. Under Jest the global is the window, so `window`, `document` and `top` can't be replaced either.

### Validation messages

`validationMessage` is Chromium's text ("Please fill out this field."). Check `validity` flags instead of text where you can.

### Form pseudo-classes and constraints

Selectors accept the form pseudo-classes (`:required`, `:valid`, `:invalid`, `:in-range`, `:placeholder-shown`, `:default`, …) and match them from `validity`, which covers `pattern`, `step`, date `min`/`max`, a value the type rejects and, after a user edit, `minlength`/`maxlength`. A test that expected these selectors to throw, or an input to stay valid, fails as in Chromium. A form is `:invalid` for an invalid control associated through its `form` attribute, and a pattern mismatch's `validationMessage` doesn't append the `title`. `:user-invalid`, `:user-valid`, `:autofill`, `:-webkit-autofill` and `:fullscreen` never match.

`:disabled` and `:enabled` match only form controls and form-associated custom elements (`static formAssociated = true`), as in Chromium, not a `<div disabled>` or a custom element with a `disabled` property. Select those with `[disabled]` or `[aria-disabled="true"]`.

### Setters that reject a value throw

A value Chromium rejects throws here too: `input.size = 0` throws an `IndexSizeError`, and `video.srcObject = {}` a `TypeError`. Expect the error.

### Computed style is read-only

Assigning a property of a `getComputedStyle()` result, including through `Object.assign(getComputedStyle(el), { color: "red" })`, throws `NoModificationAllowedError`, as in Chromium 158 and jsdom 31. Set the style on the element (`el.style.color = "red"`), or mock `getComputedStyle` to return the values the test needs.

### React change events after a value assignment

`el.value = "b"` followed by `fireEvent.change(el)` calls no React `onChange` for an `<input>` or `<textarea>`, in Chromium 158, jsdom 31.3 and happy-dom 21.0.4 alike (React 19.3.1, Testing Library 16.3.3). React tracks values set through the `value` property, sees no change and drops the event. Pass the value with the event, `fireEvent.change(el, { target: { value: "b" } })`, or type it with `@testing-library/user-event`. A `<select>` isn't tracked, so its `onChange` runs either way.

### textarea values normalize line breaks

`textarea.value = "a\r\nb"` reads back `"a\nb"`: the value converts CRLF and CR to LF, as in Chromium 158 and jsdom 31. happy-dom 21 keeps `\r\n`. Expect `\n`.

### select() focuses the control

`input.select()` and `textarea.select()` focus the control, as in Chromium 158. jsdom 31 and happy-dom 21 leave focus where it was. A focus handler that calls `select()` therefore runs twice after a synthetic `fireEvent.focus(el)`: `select()` focuses the control, which fires a real `focus` event. Focus the control with `el.focus()` or user-event, and the handler runs once.

### Tests that wait two animation frames for a transition

Microtasks run after each `requestAnimationFrame` callback, as in Chromium, so a two-frame helper (`await rAF()` twice) resumes before Vue's `<Transition>` finishes its enter or leave. happy-dom fails these too. Wait for the outcome (`await vi.waitFor(...)`, or `flushPromises()` plus another frame), or stub the transition.

### Event timeStamp under fake timers

`Event.timeStamp` comes from the real clock, as in Chromium, so fake timers don't move it. Fake `performance.now()` and compare with that, or don't depend on the stamp.

### Uncaught errors fail the test

An error thrown in a timer, microtask, animation frame or listener callback, or an unhandled rejection from an async listener or timer, goes to the window's `error` or `unhandledrejection` event, as in Chromium, and then fails the run unless a handler calls `event.preventDefault()`. A test that expects such an error cancels the event or catches it in the callback:

```ts
window.addEventListener("error", (event) => event.preventDefault());
window.addEventListener("unhandledrejection", (event) => event.preventDefault());
```

A `new Window()` outside the test environments keeps these errors in its virtual console unless you pass `uncaughtErrors: "host"`.

### Focus on hidden elements

`focus()` does nothing on an element that isn't rendered (`visibility: hidden`, `display: contents`, under `display: none` or `hidden`, inside `content-visibility: hidden`), as in Chromium, with or without layout. An `<area>` takes focus only while an image that uses its map is rendered. Show the element first, or expect focus to stay where it was.

### `:focus-visible` follows the user's input

`:focus-visible` uses Chromium's heuristics: an element that takes text always shows the ring, and others show it unless the user's last focus move was a pointer press with no key pressed since. Events from `fireEvent` and `@testing-library/user-event` aren't user input, so they don't hide the ring of a later `focus()`. Browser-mode actions do. Otherwise use `focus({ focusVisible: false })`.

### Dialogs and popovers follow Chromium

`showModal()` and `show()` move focus into the dialog and `close()` moves it back, and everything outside a modal dialog is inert. `close` and `toggle` fire as tasks, so await a timer before checking them. `close()` without an argument keeps `returnValue`. Only the user's Escape or clicks close or light dismiss, so `fireEvent` and user-event don't while browser-mode actions do. Outside browser mode, use `dialog.requestClose()` or `hidePopover()`.

### Editing and keyboard events follow Chromium

Text edits behave as in Chromium 158 ([Editing](design/editing.md)). A `KeyboardEvent`'s `which` is its `keyCode` and a `MouseEvent`'s its `button` plus one, whatever the init says, so `new KeyboardEvent('keydown', { which: 13 })` needs `keyCode: 13`. `form.requestSubmit()` without a submitter fires `submit` with a null `submitter`. In browser mode, keys are Playwright's, held keys repeat, typing replaces the selection, and Tab and Ctrl+Z work as in Chromium.

### Timer handles are Node `Timeout` objects

`setTimeout()` and `setInterval()` return Node `Timeout` objects, as under Vitest's jsdom and happy-dom environments ([why](compatibility.md#differences-from-chromium)). A test that checks `typeof id === "number"` or keys a map by the id fails: use `Number(id)`. Browser mode returns integer ids.

### Images with data: and blob: sources load

A `data:` or `blob:` `<img>` fires `load` or `error` itself ([Image loading](design/image-loading.md)), as in Chromium. A test that fires `load` or `error` by hand, or that assumes such an image never loads, can race the real event. Don't fire them by hand for `data:` and `blob:` sources, or await the real event.

### DOMRect in mocks

`DOMRect`'s members are prototype getters, so `{ ...rect, left: 10 }` drops them, as in Chromium. Build a mock with `new DOMRect(x, y, width, height)` or list every field.

## From happy-dom

### No window.happyDOM

There is no `window.happyDOM`, so libraries that detect happy-dom by it or by environment name take their browser path:

- `@ariakit/test` skips its `getClientRects` and focus shims and waits 150 ms instead of 4 ms after each interaction ([Ariakit](#ariakit)).
- `vite-plugin-solid` can load a second `solid-js` ("multiple instances of Solid"). Inline the dependencies that import it (`test.server.deps.inline`). This fix is not verified.

Replace `window.happyDOM.*` calls: `window.resizeTo()` or `page.viewport()` for the viewport, `await` on your own work (or `vi.runAllTimersAsync()`) for `waitUntilComplete()`, and `location.href = url` for `setURL(url)`, which changes the URL and origin without loading a page ([Navigation](#navigation)). `history.pushState()` can't stand in: it throws a `SecurityError` for another origin, as in Chromium.

Delete `@vitest-environment-options` docblocks written for happy-dom: native-dom rejects options such as `settings`, and the file fails with `[vitest-pool]: Failed to start forks worker`, its tests missing from the totals.

Remove `happyDOM.settings.fetch.disableSameOriginPolicy`: there is nothing to disable. Neither `fetch()` (Node's) nor `XMLHttpRequest` applies the same-origin policy or CORS, as with Vitest's jsdom environment ([fetch and network](compatibility.md#fetch-and-network)). A test that expects a CORS failure needs a [real browser](#tests-that-need-a-real-browser). Don't add `scripts/happy-dom-upstream-compat.mjs` to an application suite: it would send every library back to its happy-dom path.

### Chromium behavior happy-dom lacks

- Styles apply. Testing Library adds a space between a name's children only when the child isn't inline, so a name reads "Open3" where happy-dom gives "Open 3", as in Chromium. The app's stylesheet decides: import it with `test.css` set to include it before changing the assertion, and don't loosen the assertion to accept both.
- `DOMParser` returns a `parsererror` document for XML that Chromium rejects and happy-dom 21 accepts, such as `xlink:href` without `xmlns:xlink`. Declare the namespace, or parse the markup as HTML.
- `documentElement.clientWidth` is the viewport width, not 0 ([the viewport has a width](#the-viewport-has-a-width)).
- `MouseEvent` has `getModifierState()`, `KeyboardEvent` takes the modifier init keys, and `appendChild()` on a `<template>` inserts into its children, not its content.
- `:disabled` matches only [form-associated custom elements](#form-pseudo-classes-and-constraints).
- `new FormData(form)` includes every selected, enabled option of a `<select multiple>`, not only the first.
- Snapshots differ in [CSS serialization](#chromium-css-serialization-in-snapshots) and [attribute escaping](#attribute-escaping-in-snapshots).
- A `new Window()` without a doctype is in quirks mode: class and ID selectors ignore case and `style` accepts `width: 100`. Add `<!doctype html>`. The Vitest and Jest environments start with one.
- `navigator.platform` is Chromium's value for the host OS (`"Linux x86_64"`, not happy-dom's `"X11; Linux x64"`). Pin it with the [`platform` option](options.md#native-domvitest-and-vitest-environment-native-dom).
- An `<iframe>` fires `load` when inserted, with or without `src` (happy-dom 21 only for `srcdoc`), so a manual `load` dispatch runs the handler twice.
- Removing the focused element fires `blur` and `focusout`, so a component that commits on `blur` commits as it unmounts.
- Plain `toBe()` assertions on inline styles see [Chromium's serialization](#chromium-css-serialization-in-snapshots) too (`rgb()`, `0px`, `inset`), and `form.method` reads lowercase.
- `CSS.highlights` exists, and `CSS.highlights.set()` rejects anything but a real `Highlight`, as in Chromium, so a test's fake `Highlight` class throws a `TypeError`. `CSS` is a namespace object: a stub defined on `Object.getPrototypeOf(CSS)` lands on every object. Remove such stubs.

### Images load

`data:` and `blob:` images fire `load` or `error` themselves ([images with data: and blob: sources load](#images-with-data-and-blob-sources-load)).

### Linked style sheets

`<link rel="stylesheet">` loads `data:` and same-origin `file:` URLs, and in browser mode the plain `.css` files Vite serves, such as the URL a `?url` import returns ([Files Vite serves](design/resources.md#files-vite-serves)). Other `http:` and `https:` URLs fire `error`. Outside browser mode, import CSS through Vite instead, with `test.css` set to include it.

## From Vitest browser mode

[`@native-dom/vitest/browser`](../packages/vitest/README.md#browser-mode) runs browser-mode tests in Node without starting a browser. [Install the Vitest packages](../README.md#install) and add `nativeDomBrowser()` to the browser project's `plugins`:

```ts
import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    browser: {
      enabled: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }]
    }
  }
});
```

Vitest normally creates one project per browser instance. The plugin disables that step. If an instance sets its own `include`, `exclude`, `setupFiles` or `viewport`, move those settings to `test.include`, `test.exclude`, `test.setupFiles` and `test.browser.viewport` on the project. For multiple instances, create a named project for each one and compare its file list and results with the matching original instance. Keep tests for other browser engines on those browsers.

What changes:

- Layout is always on, and input follows Chromium.
- The default `realmPool()` gives each native-dom file a fresh realm in a fork that shares its `process` and Node's built-in modules. For a fresh process per file, use `pool: "forks"` with `isolate: true`.
- The browser plugin ignores per-file environment comments, including `// @vitest-environment node`. Run Node-only files in a separate project without the plugin.
- The tester starts unfocused. Click and keyboard commands focus it first when no control has focus, as Vitest's Playwright provider does. Hover leaves focus unchanged, so call `window.focus()` before a hover-only test that needs a focused tester.
- Timers return integer ids, as in Chromium.
- The window's `fetch()` uses a timer-free undici Agent with no timeouts, unless your suite installs its own global dispatcher.
- `test.browser.commands` run in Vitest's main process with no browser behind them. A command that drives Playwright needs an in-process version registered with `registerCommands()` ([README](../packages/vitest/README.md#custom-commands)).
- With `test.projects`, put the plugin in the browser project's own `plugins`.

### External scripts aren't loaded

In browser mode, inline classic scripts created with `document.createElement("script")` run synchronously on connection with the worker's Node privileges. Only insert trusted code. Setting `innerHTML` doesn't run scripts.

native-dom never fetches or runs an external `<script src>` and fires no `load` or `error` for it. Evaluate the source in global scope instead:

```ts
import source from "../dist/vue.global.js?raw";

(0, eval)(source); // defines the script's globals, as <script src> would
```

Keep files that need several pages or a server on a [Chromium project](#split-by-file-name).

### Actions that time out

Actions wait for Playwright's actionability checks and throw a `TimeoutError` when they fail, as in Chromium: a click on a hidden, disabled or covered element, or a `fill()` on a disabled or read-only control. Wait for the element, or pass `force: true` where Chromium would accept it.

### The viewport is `browser.viewport`

Each file starts at `test.browser.viewport`, 414×896 unless set, as in Chromium, not the plain environment's 1024×768. Set it to the size your tests expect.

### Canvas 2D

Canvas drawing and pixel readback use `@napi-rs/canvas`, an optional dependency installed by default. Without it, canvas methods exist but draw nothing. Keep tests of browser text rasterization or image decoding in Chromium.

### Tests that need a real browser

Screenshots, CDP methods other than the three supported ones and the other areas in [unsupported by design](compatibility.md#unsupported-by-design) throw `NeedsBrowserError` or never complete. Keep such tests on [Chromium](#tests-that-stay-on-a-real-browser).

### native-dom gaps to report

A failure in an area the [coverage table](compatibility.md#coverage) marks Chromium, or a [known gap](compatibility.md#known-gaps) a real suite needs, is worth [reporting](agents.md#report-a-native-dom-gap). Move the test to Chromium meanwhile.

### Reused workers

`isolate: false` with `pool: "threads"` and `@native-dom/vitest/reset` first in `setupFiles` cut two suites' runs by about a third, but libraries that register hooks at module load do so only for each worker's first file. Setup files run for every file, as under jsdom and happy-dom, so a global they define with `Object.defineProperty` must be `configurable: true`. Keep it only if the suite passes the same tests over six or more runs. Known leaks: [README](../packages/vitest/README.md#reused-workers-isolate-false).

## Speed settings

- Both Vitest plugins default to [`realmPool()`](../packages/vitest/README.md#managed-forks) when the project sets no pool, which can cut startup time and raise [peak memory](benchmarks.md#realm-mode).
- A larger young generation (`test.execArgv: ["--min-semi-space-size=32", "--max-semi-space-size=64"]`) helps suites whose profiles show heavy GC while files start: 13-32% less GC for about 90-130 MB more peak heap per worker ([young generation](diagnostics.md#young-generation)).
- Leave Vitest's client dependency optimizer to `nativeDomBrowser()`. Under `environment: "native-dom"` it can load a library twice.
- On 4 vCPUs, `--maxWorkers=4` can shorten browser-mode wall time.

[Performance tuning](diagnostics.md#performance-tuning) compares Node and V8 flags and their memory costs.

### If the suite is slower

Compare median wall times from alternating warm runs with the same filters and worker count, and only when the same tests pass on both sides ([record and compare runs](agents.md#record-the-baseline)). Then check whether a library takes a slower browser path ([Ariakit](#ariakit)), try a [larger young generation](diagnostics.md#young-generation), or [compare pools](agents.md#compare-vitest-worker-pools) if worker startup dominates. Otherwise open an [issue](https://github.com/Dunqing/native-dom/issues) with both sides' median wall times, the versions, the file count and the output of `NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run <a slow file>`.

## Realm mode

`realmPool()`, `vmThreads` and `vmForks` run many files in one worker process, each file in its own realm ([realm mode](getting-started.md#realm-mode)). Setup files run again in every file's realm; Node built-ins and the worker's module loader are shared, and native-dom puts `process` state and shared members back at a finished file's teardown ([Process state](design/realm-mode.md#process-state)). Two kinds of project code that work on isolated forks need a change in your config, not in native-dom.

### Setup files that add process listeners

A setup file that calls `process.on()`, or patches `process`, `console`, `fs` or another shared object, does it once per file. native-dom removes a finished file's process listeners and restores `process` and shared-object members at teardown where it can, including the worker's `process.emit` wrapper; a listener added per file still runs during the file and costs work at teardown ([why](design/realm-mode.md#process-state)). The [`NATIVE_DOM_REALM_LEFTOVER` warning](diagnostics.md#listeners-and-patches-left-on-shared-objects) reports the code that does it, and the [`NATIVE_DOM_REALM_LEAK` warning](diagnostics.md#realms-that-stay-alive) names files whose realms stay alive.

Register such a handler once for the run instead. To ignore a known unhandled error, filter it in Vitest's `onUnhandledError`, which works on every pool and also sees rejections that settle after a file's teardown. n8n's filter for Vue style modules' teardown errors:

```ts
// vitest.config.ts
test: {
  onUnhandledError(error) {
    if (
      error.name === "EnvironmentTeardownError" &&
      /\?vue&type=style.*lang(\.module)?\.scss/.test(error.message ?? "")
    ) {
      return false;
    }
  },
}
```

Remove any other listener or patch in the setup file's `afterAll`, with the same function you added.

### CommonJS packages that `require()` an ES module

Realm mode loads packages with Vitest's vm loader, which supports a CommonJS `require()` of an ES module only on Node 24.9 and later. On Node 22, a test file importing such a package (`sanitize-html`, which requires `htmlparser2`) fails to load with `SyntaxError: Unexpected token 'export'` on every vm pool. Run on Node 24.9 or later, or keep `pool: "forks"`; inlining the package doesn't help.

## Tests that stay on a real browser

Keep [what only a browser does](#tests-that-need-a-real-browser) on Playwright's Chromium and the rest on native-dom, in one config with Vitest projects. Naming those files `*.browser.test.ts` keeps the split visible.

### Split by file name

DOM tests on native-dom, real-browser files in browser mode:

```ts
// vitest.config.ts
import { configDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "dom",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "src/**/*.browser.test.ts"],
          environment: "native-dom"
        }
      },
      {
        extends: true,
        test: {
          name: "browser",
          include: ["src/**/*.browser.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }]
          }
        }
      }
    ]
  }
});
```

### Use the browser API in both projects

If both sets of tests import from `vitest/browser`, share the browser config and add `nativeDomBrowser()` only to the native-dom project. Only the `*.browser.test.ts` files launch Chromium.

```ts
// vitest.config.ts
import { configDefaults, defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

const browser = {
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: "chromium" as const }]
};

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        plugins: [nativeDomBrowser()],
        test: {
          name: "native-dom",
          include: ["src/**/*.test.ts"],
          exclude: [...configDefaults.exclude, "src/**/*.browser.test.ts"],
          browser
        }
      },
      {
        extends: true,
        test: {
          name: "chromium",
          include: ["src/**/*.browser.test.ts"],
          browser
        }
      }
    ]
  }
});
```

Run one project with `vitest --project native-dom` or `vitest --project chromium`.

### Per-file environment

In an environment project (not browser mode), a docblock keeps one file on its old environment while you migrate:

```ts
// @vitest-environment jsdom
```

Jest reads `/** @jest-environment jsdom */` the same way.

## Suites that assume their DOM

Some failures come from tests written for the DOM they ran on. The real-world cases are in monitor-native-dom's [known failures](https://github.com/Dunqing/monitor-native-dom/tree/main/benchmarks/realworld-known-failures) and [browser-mode list](https://github.com/Dunqing/monitor-native-dom/blob/main/src/browser-mode.ts).

- **Checks for the DOM's name.** native-dom reports Chrome's user agent, so checks for "jsdom" or "happy-dom" take the browser path. MUI's `isJsdom()` runs tests skipped under jsdom, and vite-plugin-solid treats only jsdom and happy-dom as DOM runs ("multiple instances of Solid"). Add native-dom to the check, or check for the feature the test needs.
- **Environment pinned in the test file.** A `@vitest-environment jsdom` docblock overrides `environment: "native-dom"`. Under `realmPool()` such files get the [`NATIVE_DOM_REALM_ENVIRONMENT` warning](diagnostics.md#happy-dom-or-jsdom-files-in-realmpool), and values their libraries create can come from another realm: in such a file, a `Date` read back from `fake-indexeddb` fails `instanceof Date`. Remove the docblock, or keep the file in a project on that DOM.
- **Assertions on another DOM's output:** Lexical's serialized HTML, Ariakit's happy-dom `validationMessage` text. Vuetify tests using Vitest 5.1.2's `toHaveTextContent` fail in Chromium too. Update the expectation after comparing with Chromium, or assert the property.
- **Relying on a DOM's gaps or timing.** n8n redefines `window.location`, and Chatwoot assigns the global `document`; both throw in Chromium. Vuetify's VInfiniteCarousel test assumes two frames pass 1 ms, and native-dom's frames run about 1.7 ms apart (Chromium's 16.7 ms). Mock your own wrapper, use the window's `document`, and wait for the outcome, not a frame count.

## Notes per library

The [classify table](#classify-a-failure) covers most library failures; [monitor-native-dom's known failures](https://github.com/Dunqing/monitor-native-dom/tree/main/benchmarks/realworld-known-failures) list each tracked suite's. What the table doesn't say:

### Lexical and Directus

Exact HTML comparisons can fail on attribute order alone: in a Lexical editor root, Chromium and native-dom serialize `style` after `data-lexical-editor`, where jsdom puts it first. Assert the property, or compare the same DOM operations in Chromium before updating the snapshot.

### Ariakit

`@ariakit/test` takes native-dom for a browser ([no window.happyDOM](#no-windowhappydom)): with layout off its queries find elements hidden or unfocusable, and its 150 ms wait per interaction about doubles wall time. [Layout on](#layout-is-off-by-default) may help (not measured; it adds three untriaged failures). `selectionDirection` reads `"forward"` for a selection without a direction, as Chromium 158 on Linux and Windows, so tests written for macOS values fail.

### MUI

With layout off, MUI takes its browser path ("anchorEl prop provided to the component is invalid"). Turn [layout on](#layout-is-off-by-default); a few tests still differ from Chromium's geometry.

### Mantine

Use `@native-dom/jest-environment`, whose global is the window, so fake timers and `window` mocks reach the globals.

### Vuetify (browser mode)

[`Path2D` and Canvas 2D](../packages/runtime/README.md#canvas-2d) need the optional `@napi-rs/canvas`. Keep tests that need `AudioContext`, video or exact font rendering on [Chromium](#use-the-browser-api-in-both-projects).

### Vue core

Transition browser tests need [external scripts evaluated](#external-scripts-arent-loaded). Keep the puppeteer end-to-end tests on Chromium.

## Errors for unsupported APIs

Some unsupported calls throw. Others leave the document unchanged or return empty geometry. A check for the method's existence alone can miss the difference.

### Options

Unknown options and non-boolean `layout` values throw a `TypeError`. See [accepted options by package](options.md).

### Without layout

With layout off, geometry reads return zero, `elementFromPoint()` returns `null` and `scrollIntoView()` does nothing. `scrollTo()` stores offsets without clamping them or firing `scroll`. `caretPositionFromPoint()` and `caretRangeFromPoint()` return `null`, so editors use their fallback. [Enable layout](#layout-is-off-by-default) for hit testing and scrolling.

### Navigation

Each window keeps one document, by design. Set the initial URL with `environmentOptions.nativeDom.url`, `testEnvironmentOptions.nativeDom.url` in Jest or `new Window({ url })`.

- Assigning `location.href` or calling `location.assign()`, `location.replace()` or `window.open(url, "_self")` with another document's URL changes the URL only. The DOM, globals and `history.length` stay the same. No `load`, `unload` or `popstate` event fires. A URL that doesn't parse throws `SyntaxError`, as in Chromium.
- `location.reload()` and `javascript:` URLs throw `NotSupportedError`, by design: put the call behind a function the test can mock ([other documents](compatibility.md#unsupported-by-design)). `reload()` fires `beforeunload` first, as Chromium does, so a test can listen for it.
- Fragment changes fire `hashchange` and add a history entry (`location.replace()` replaces the current one), as in Chromium. Same-document links scroll to their fragment. Links to another document do nothing.
- `history.pushState()` and `history.replaceState()` throw a `SecurityError` for a URL with another scheme, host, port or credentials, as Chromium 158 does. They parse a relative URL against the document's base URL, so on `about:blank` only `#fragment` URLs and absolute `about:blank` URLs work. GET form submissions update the URL without loading a page.
- `history.back()`, `forward()` and nonzero `go(delta)` traverse entries in a later task. Wait for `popstate` before checking the URL or `history.state`. A microtask is too early. Out-of-range traversals fire no event. `history.go(0)` has no effect.
- `window.open(url)` with a different target opens an empty document. Iframes get an empty document at `about:blank`, their `srcdoc` (at `about:srcdoc`, even with `src`) or their `src` URL. An `about:blank`, `srcdoc` or `blob:` iframe's `window.origin` is its parent's. Once an iframe is removed, or the window holding it is closed, its window's `location` ignores navigations and its `history` throws `SecurityError`, as in Chromium.
