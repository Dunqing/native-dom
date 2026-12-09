# Migrating to native-dom

native-dom follows Chromium (see [`docs/design/defaults.md`](design/defaults.md)). A test
that passes under jsdom or happy-dom only because of a behavior Chromium doesn't have
fails here, as it would in a browser. Most migration failures are of that kind, and the
fix is in the test, not in native-dom. This guide lists the ones the real-world suites in
`benchmarks/realworld-known-failures/` hit, by where you are coming from, then gives notes
per library.

Each fix has its own heading, so a link to it stays stable: `#fix-…` anchors are referred
to from tooling and issue reports. Rename one only together with its references.

Migrating with a coding agent? Point it at [`docs/agents.md`](agents.md), which has the
same steps as commands and a table from failure messages to the fixes below.

- [Migrate in five steps](#migrate-in-five-steps)
- [From jsdom](#from-jsdom)
- [From happy-dom](#from-happy-dom)
- [From Vitest browser mode](#from-vitest-browser-mode)
- [Speed settings](#speed-settings)
- [Tests that stay on a real browser](#tests-that-stay-on-a-real-browser)
- [Notes per library](#notes-per-library)
- [Changes since 0.0.10](#changes-since-0010)
- [Packages merged in 0.0.11](#packages-merged-in-0011)
- [Removed options](#removed-options)
- [Errors for unsupported APIs](#errors-for-unsupported-apis)

Every option and environment variable is listed in [`docs/options.md`](options.md).

## Migrate in five steps

1. **Install.** Only Vitest 5 and Jest 30 are supported; upgrade an older Vitest first.
   Until 0.0.11 is released, the packages are on the `next` tag:

   ```sh
   pnpm add -D @native-dom/vitest@next vitest-environment-native-dom@next  # Vitest
   pnpm add -D @native-dom/jest-environment@next                           # Jest
   pnpm add -D @native-dom/vitest@next @vitest/browser-playwright          # Vitest browser mode
   ```

2. **Switch the environment.** One line in the config:

   ```ts
   // vitest.config.ts
   export default defineConfig({
     test: { environment: "native-dom" }
   });
   ```

   ```js
   // jest.config.js
   export default { testEnvironment: "@native-dom/jest-environment" };
   ```

   For browser mode, add `nativeDomBrowser()` to the browser project's `plugins` and keep
   its `browser` config ([From Vitest browser mode](#from-vitest-browser-mode)). Keep
   options such as `layout` at their defaults for the first run.

3. **Run the suite, and compare.** Only the failures that the old environment didn't have
   count. Run the suite once before step 2 and keep the result, or, when every project used
   the same environment, rerun it with Vitest's `--environment` flag, which overrides the
   environment of every project without editing the config:

   ```sh
   pnpm exec vitest run                          # native-dom
   pnpm exec vitest run --environment=happy-dom  # or jsdom: the old environment
   ```

4. **Match each new failure to a fix.** Most are Chromium behavior the old environment
   lacked. The `Fix:` sections below are grouped by where you come from
   ([jsdom](#from-jsdom), [happy-dom](#from-happy-dom),
   [browser mode](#from-vitest-browser-mode)), [Notes per library](#notes-per-library)
   lists what real suites of popular libraries hit, and an error from native-dom itself
   links to [Errors for unsupported APIs](#errors-for-unsupported-apis). The
   [failure table in `docs/agents.md`](agents.md#classify-each-failure) goes from a
   failure's message to its section.

5. **Change the test, or report a native-dom gap.** When Chromium does what native-dom
   does, change the test as the section says. When native-dom differs from Chromium, or
   throws for something Chromium supports, that is a native-dom bug: open an
   [issue](https://github.com/Dunqing/native-dom/issues) with a minimal test, and keep
   the file on its old environment meanwhile ([per-file environment](#fix-per-file-environment);
   in browser mode, a [Chromium project](#fix-split-by-file-name)).

## From jsdom

Three things differ most: computed style, CSS serialization and layout.

### Fix: detached computed style

`getComputedStyle()` of an element that isn't in a document returns an empty style, as
in Chromium and happy-dom; jsdom computes one. Tests that mount a component without
attaching it (`@vue/test-utils`' `mount()` without `attachTo`, a `render()` into a
detached container) and then read computed styles, CSS variables, or call `isVisible()`
read `""`.

Attach what you check:

```ts
const wrapper = mount(Component, { attachTo: document.body });
// …
wrapper.unmount();
```

Or read the inline value with `element.style.getPropertyValue(…)` when that is what the
test means.

### Fix: resolved computed style

`getComputedStyle()` returns computed values, as Chromium does: `rem`, `calc()` and
`var()` are resolved and colors read `rgb()`. jsdom returns the specified text, so
`toHaveStyle({ width: "calc(100% - 2rem)" })` or `toHaveStyle({ color: "red" })` written
against it fail here.

Compare with what Chromium computes (`toHaveStyle({ color: "rgb(255, 0, 0)" })`), or
check the inline declaration (`element.style.width`) when the test is about what the
component wrote rather than what it computes to.

### Fix: Chromium CSS serialization in snapshots

Inline styles and CSSOM text serialize as Chromium does. Snapshots recorded under jsdom
or happy-dom change in these ways:

- Longhands fold into shorthands: `flex: 1 1 0px` for `flex-grow`/`flex-shrink`/
  `flex-basis`, `gap: 0px 16px` for `row-gap`/`column-gap`, `outline: none` as the
  shorthand.
- Zero lengths get units: `translate(0px, -200%)`, `translateZ(0px)`,
  `rect(0px, 0px, 0px, 0px)`; `translateX(-0%)` reads `translateX(0%)`.
- Colors read `rgb()`.
- `calc()` simplifies (`calc((100% - 18px) / 2 - 2px)` reads `calc(50% - 11px)`) and
  numbers keep 6 significant digits (`33.3333%`).
- Legacy names map to the standard ones: `word-wrap` reads `overflow-wrap`.
- `animation: none` serializes every component
  (`auto ease 0s 1 normal none running none`).
- An invalid value (`translate3d(NaNpx, 0px, 0px)`) is dropped, so the element may have
  no `style` attribute at all; setting a property to `""` on an element without a `style`
  attribute doesn't add one.

Update the snapshots once (`vitest -u`) and review the diff: each change should be one
of the above.

### Fix: attribute escaping in snapshots

`outerHTML` and `innerHTML` escape `<` and `>` in attribute values as `&lt;` and `&gt;`,
as current Chromium does. jsdom and happy-dom leave them. Update the snapshots.

### Fix: layout is off by default

Without layout, geometry behaves as in jsdom: boxes are zero-sized, `elementFromPoint()`
finds nothing and scroll offsets are stored numbers. This keeps tests written against
jsdom's geometry passing. Turn layout on when a test needs real geometry (positioning,
virtual lists, scroll containers, overflow detection):

```ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } }
  }
});
```

Geometry then follows Chromium: box sizes and client rects, hit testing, scrolling.
`NATIVE_DOM_LAYOUT=1` or `0` overrides the option for every window.

### Fix: tests calibrated to zero geometry

With layout on, tests that relied on jsdom's zero geometry fail as they would in
Chromium:

- The body has its 8 px margin, so an event at client `(0, 0)` lands outside your
  content.
- `scrollTop` is clamped to the real scroll range; setting it on a box with no overflow
  (or no CSS) leaves it at 0, even when the test mocked `scrollHeight`.
- Mocks of `getBoundingClientRect()` or `offsetHeight` on one element meet real sizes
  everywhere else.

Either keep layout off for these files (a separate project, see
[Tests that stay on a real browser](#tests-that-stay-on-a-real-browser) for the
pattern), or remove the mocks and assert on real geometry.

### Fix: the viewport has a width

`window.innerWidth` and `document.documentElement.clientWidth` are the viewport width
(1024 by default), with or without layout; jsdom's `clientWidth` is 0. Code that
measures the scrollbar as `innerWidth - documentElement.clientWidth` gets 0, as in
Chromium without a scrollbar, so scroll locks add no gutter padding. Tests that expect a
gutter need it to come from a mock of `innerWidth`.

### Fix: assigning innerWidth doesn't resize

`innerWidth` and `innerHeight` are [Replaceable], as in Chromium: `window.innerWidth = 500`
replaces the property with the value 500 and leaves the viewport as it is, so media
queries, `vw` units and `documentElement.clientWidth` keep the old width, and no `resize`
event fires. Responsive tests that assign `innerWidth` to reach a breakpoint pass under
happy-dom, and fail in Chromium and here. Resize with
`window.resizeTo(width, height)`, the `width` and `height` window options, or, in Vitest
browser mode, `page.viewport()`; a mock of `innerWidth` still changes what code reading the
property sees.

### Fix: libraries that take native-dom for a browser

native-dom's user agent is Chrome's reduced user agent for the host OS
(`Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36`
on Linux), with Chrome's `navigator.platform` (`Linux x86_64`, `MacIntel`, `Win32`) and
`vendor` (`Google Inc.`). It names neither jsdom nor happy-dom, so libraries that check for those, or sniff for
Chrome, take their real-browser path. MUI's `isLayoutSupported()` and its browser-only
tests, for example, expect a laid-out page: with layout off, anchors measure zero and
warn ("anchorEl prop provided to the component is invalid"). Turn
[layout on](#fix-layout-is-off-by-default) for those suites.

### Assigning navigator properties

`navigator.clipboard`, `navigator.userAgent` and native-dom's other `navigator`
attributes are writable, so `navigator.clipboard = stub` and
`Object.assign(navigator, { clipboard: stub })` replace them. This is a leniency: in
Chromium, as in jsdom and happy-dom, they are getters without setters, and the assignment
throws a TypeError in strict code (every ES module). Stubs written for jsdom, which has no
`navigator.clipboard`, assign it this way and keep working here (tldraw's context menu
tests do). For code that also runs in a browser, use
`Object.defineProperty(navigator, "clipboard", { value: stub, configurable: true })`,
which works in both. Until one is assigned, `navigator` has no own properties, as in
Chromium: its attributes are accessors on `Navigator.prototype`.

### Assigning read-only members in tests

The Vitest and Jest environments, browser mode included, let a test assign a few members
that Chromium makes read-only and that real suites mock by assignment: `document.fonts`,
`document.fullscreenElement` and an `InputEvent`'s `dataTransfer`. The assignment defines
the value on the object assigned to; other objects keep native-dom's value. They also make
`CanvasRenderingContext2D` constructible, so `vitest-canvas-mock` and `jest-canvas-mock`
load. In Chromium each of these throws in strict code. Other read-only members still throw,
and `register()` and windows made outside the test environments keep Chromium's behavior.
The list and the reasons:
[`docs/design/defaults.md`](design/defaults.md#test-assignments-to-read-only-members).

### Fix: ResizeObserver and IntersectionObserver deliver

`ResizeObserver` and `IntersectionObserver` exist and deliver an initial observation, as
in Chromium; jsdom has neither. React tests can then see state updates outside `act()`,
and without layout every box measures 0×0, so a component may pick its smallest layout,
and every `IntersectionObserver` target reports not intersecting.

Turn layout on, wrap the work in `act()`/`waitFor`, or, for a suite written against
jsdom's absence of `ResizeObserver`, remove it in a setup file with
`delete globalThis.ResizeObserver`.

### Fix: ARIA reflection

Elements reflect ARIA attributes as properties (`ariaLabel`, `ariaExpanded`,
`ariaSort`), as Chromium does. Frameworks that set a prop through a DOM property when one
exists (Vue does) then write `aria-label`, where under jsdom they wrote an attribute
named `arialabel`. Read the `aria-*` attribute in the test.

### Fix: Element.animate exists

The Web Animations API is there (`Element.prototype.animate`, `getAnimations()`), as in
Chromium. Code that checks for it takes its animated path; tests that expect it to be
`undefined` fail.

### Fix: document.execCommand exists

`document.execCommand()` exists and edits as Chromium 158 does
([Editing](design/editing.md)): text edits (`insertText`, `delete`, `forwardDelete`,
`insertParagraph`, `insertLineBreak`, `insertHTML`) in the focused text control or
editing host; `bold`, `italic`, `underline`, `strikeThrough`, `createLink`, `unlink`,
`formatBlock`, the list commands, `indent` and `outdent` in an editing host; `undo`,
`redo`, `selectAll`, and `copy` and `cut`. Other commands (`paste`, `removeFormat`, …)
return `false`. `queryCommandSupported()` gives Chromium's answers (`true` for `copy` and
`bold`, `false` for `paste` and unknown commands). jsdom has no `execCommand`, so code
that checks for it takes another path there.

`copy` with a selection fires the `copy` event, writes the selected text to the window's
clipboard and returns `true`; with nothing selected it returns `false`. Copy helpers that
select text and call `execCommand("copy")` therefore succeed: read what was copied with
`await navigator.clipboard.readText()`, or mock `document.execCommand` to assert on the
call. The copy goes to the window's own clipboard, which stands for the system's, so a
mock assigned to `navigator.clipboard` doesn't see it.

### Fix: window.event

`window.event` holds the event being dispatched, as in Chromium and jsdom (happy-dom
has none).

### Fix: window.location can't be replaced

`window.location` and its members are unforgeable, as in Chromium: `delete window.location`,
`Object.defineProperty(window, "location", …)`, `vi.stubGlobal("location", …)` and
`vi.spyOn(location, "reload")` throw. Vitest's jsdom environment copies the window's
properties onto the global as configurable ones, so this works there. Change the URL with
`history.replaceState` (same origin) or `environmentOptions.nativeDom.url` instead, or
move the code that reads `location` behind a function the test can mock.
Assigning `location.href` (or calling `location.assign()`) changes only the URL
([Navigation](#navigation)); the starting URL is `environmentOptions.nativeDom.url`.

### Fix: location can't be replaced under Jest or register

`@native-dom/jest-environment` and `@native-dom/runtime/register` install `location` as a
non-configurable accessor too, so `Object.defineProperty(window, "location", …)`,
`jest.replaceProperty(window, "location", …)` and `jest.spyOn(window, "location", "get")`
throw there, as they do under jest-environment-jsdom, and `delete window.location` leaves
it in place (under Jest without throwing, even in strict code: the vm context's global
doesn't report the failure). Assigning `location` navigates. Location's members are
unforgeable as well, so `jest.spyOn(location, "assign")` throws; spy on your own wrapper
instead. To start at another URL, set `testEnvironmentOptions.nativeDom.url` (or
`register({ url })`); to change it during a test, use `history.replaceState(null, "",
"/next?q=1")` (same origin) or assign `location.hash`. Under Jest the global is the window,
so `window`, `document` and `top` can't be replaced either, as under
jest-environment-jsdom; under `register`, whose global is Node's, they stay replaceable.

### Fix: validation messages

`validationMessage` is Chromium's text ("Please fill out this field.", "Please select
an item in the list."). Don't match happy-dom's "Constraints not satisfied" or jsdom's
wording; check `validity` flags instead of text where you can.

### Fix: form pseudo-classes and constraints

`querySelector()`, `matches()` and `closest()` accept the form pseudo-classes
(`:required`, `:valid`, `:invalid`, `:in-range`, `:placeholder-shown`, `:default`, …)
and match them as stylesheets do, from the element's own `validity`: `pattern`, `step`,
date `min`/`max`, a value the input type rejects (`type=number value=abc` is empty) and,
once the user edited the value, `minlength`/`maxlength`. A test that expected one of these
selectors to throw, or an input to stay valid against those constraints, fails as it
would in Chromium. A form is also `:invalid` for an invalid control associated through
its `form` attribute, and `validationMessage` for a pattern mismatch no longer appends
the `title`. `:user-invalid`, `:user-valid`, `:autofill` and `:fullscreen` never match.

`:disabled` and `:enabled` match only form controls (`button`, `input`, `select`,
`textarea`, `optgroup`, `option`, `fieldset`) and form-associated custom elements
(`static formAssociated = true`, once defined), as in Chromium. A `<div disabled>` or a
custom element that isn't form-associated matches neither, even with a `disabled`
property; select it with `[disabled]` or `[aria-disabled="true"]` instead.

### Fix: tests that wait two animation frames for a transition

After each `requestAnimationFrame` callback, pending microtasks run before the next
callback, as in Chromium; jsdom runs every callback of a frame first. A test that awaits
a two-frame helper (Vue Test Utils style, `await rAF()` with two nested frames) requested
before the framework's own frame requests then resumes before the framework's second
callback. Vue's `<Transition>` hasn't finished its enter or leave at that point, so
`after-enter`, focus moves and removals haven't happened yet, as in Chromium; happy-dom
fails these tests too. Wait for the outcome instead (`await vi.waitFor(...)`, or
`flushPromises()` plus another frame), or stub the transition.

### Fix: event timeStamp under fake timers

`Event.timeStamp` comes from the real clock, as in Chromium, so Vitest's fake timers
don't move it; jsdom's stamps follow `Date.now()`. Tests that advance fake time and
expect event stamps to follow need to fake `performance.now()` and compare with that, or
not depend on the stamp.

### Fix: uncaught errors fail the test

An error thrown in a timer, `queueMicrotask()`, animation frame or event listener callback
is reported to the window's `error` event, and a promise that an async listener or timer
callback returns and that rejects with no handler to its `unhandledrejection` event, as in
Chromium. A returned promise that other code handles isn't reported. Unless
a handler calls `event.preventDefault()`, the error then reaches Node as an uncaught
exception or unhandled rejection, which fails the test run as under jsdom and happy-dom.
A test that expects such an error either cancels the event:

```ts
window.addEventListener("error", (event) => event.preventDefault());
window.addEventListener("unhandledrejection", (event) => event.preventDefault());
```

or catches it in the callback. A `new Window()` created outside the test environments
keeps these errors in its virtual console; pass `uncaughtErrors: "host"` to report them to
Node too.

### Fix: focus on hidden elements

`focus()` does nothing on an element that isn't rendered, as in Chromium: one with
`visibility: hidden` or `display: contents`, under `display: none` or `hidden`, or inside
another element's `content-visibility: hidden`. An `<area>` takes focus only while an
image that uses its map is rendered. jsdom and happy-dom focus these elements. A test that
focuses a hidden element and checks `document.activeElement` needs to show the element
first, or expect focus to stay where it was. This needs no layout: computed style decides.

### `:focus-visible` follows the user's input

`:focus-visible` uses Chromium's heuristics: `focus()` shows a focus ring unless the
user's last focus move was a pointer press with no key pressed since, and an element that
takes text shows one either way. As in Chromium, dispatched (untrusted) events aren't the
user's input, so `fireEvent` and `@testing-library/user-event` don't hide the ring of a
later `focus()`. Browser-mode actions (`userEvent.click()`, `keyboard()`, `tab()`) stand
for real input and do. A test that expects a click through user-event to hide the ring
needs browser mode, or `focus({ focusVisible: false })`.

### Dialogs and popovers follow Chromium

`<dialog>` and the popover API behave as in Chromium 158: `showModal()` and `show()` move
focus into the dialog and `close()` moves it back, everything outside a modal dialog is
inert, `close` and `toggle` events are tasks (await a timer before checking them), and
`close()` without an argument keeps `returnValue`. As in Chromium, only the user's Escape
closes a dialog or popover and only the user's clicks light dismiss a popover: dispatched
events from `fireEvent` or `@testing-library/user-event` don't, and browser-mode actions
(`userEvent.keyboard('{Escape}')`, `userEvent.click()`) do. jsdom and happy-dom fire
`close` synchronously and don't move focus. A test that dismisses with a dispatched Escape
needs browser mode, or `dialog.requestClose()` / `hidePopover()`.

### Editing and keyboard events follow Chromium

Text edits behave as in Chromium 158 (see [Editing](design/editing.md)):
`document.execCommand()` runs the editing commands listed under
[execCommand](#fix-documentexeccommand-exists), with an undo history of the user's edits; a
`KeyboardEvent`'s `which` is its `keyCode` and a `MouseEvent`'s is its `button` plus one,
whatever the init passes (jsdom and happy-dom honour an init's `which`); and
`form.requestSubmit()` without a submitter fires `submit` with a null `submitter`. In browser mode, keys are Playwright's: `userEvent.keyboard('A')` has `keyCode`
65 and a held key (`{a>5/}`) repeats; typing replaces the selection, Tab follows
sequential navigation order from where focus is after keydown, and Ctrl+Z undoes. A test
that builds `new KeyboardEvent('keydown', { which: 13 })` and reads `which` needs
`keyCode: 13`.

### Fix: timer handles are Node `Timeout` objects

`setTimeout()` and `setInterval()` return Node's `Timeout` objects, as under Vitest's jsdom
and happy-dom environments, not the integer ids Chromium and Jest's jsdom environment
return. In `@native-dom/vitest` and
`@native-dom/jest-environment` the global timers are the window's, so this holds for code
that calls them without `window.` too. Node code that calls `.unref()`, `.ref()` or
`.refresh()` on a handle works; a test that checks `typeof id === "number"` or keys a map
by the id doesn't. Cancel with `clearTimeout(id)` or `clearInterval(id)`, which take the
`Timeout`, or `Number(id)`, which is its integer id. Why this deviates from Chromium:
[Timer handles](design/defaults.md#timer-handles).

There is no option for integer ids: Node code that calls `.unref()` on the global
timers' handles (database clients, `ws`, `node-fetch`) would throw a `TypeError` with
them. Only browser mode, `@native-dom/vitest/browser`, returns integer ids, as Chromium
does ([From Vitest browser mode](#from-vitest-browser-mode)). native-dom's own networking
stays off the page's timers either way: Node's bundled undici, behind `fetch()` and
`XMLHttpRequest`, undici installed from npm, and a copy of undici elsewhere (a
framework's vendored one) get Node `Timeout` objects the window doesn't track for their
own timers. A callback of yours that undici runs, such as a `MockAgent` reply, gets the
window's timers, and errors its timers throw reach the window.

### Fix: DOMRect in mocks

`DOMRect`'s members are prototype getters, so `{ ...rect, left: 10 }` drops them, as in
Chromium. A `getBoundingClientRect` mock built that way returns `undefined` for the rest.
Build the mock with `new DOMRect(x, y, width, height)` or list every field.

## From happy-dom

### Fix: no window.happyDOM

There is no `window.happyDOM`: Chromium has none, and libraries that
find one assume happy-dom and work around its bugs. Libraries that detect happy-dom that
way (`@ariakit/test`), or by environment name (`vite-plugin-solid`), take their
real-browser path under native-dom:

- `@ariakit/test` skips its `getClientRects` and focus shims and waits 150 ms instead of
  4 ms after each interaction. Without layout, elements then read as hidden and
  unfocusable. See [Ariakit](#ariakit).
- `vite-plugin-solid` treats only environments named `jsdom` or `happy-dom` as DOM test
  runs, so a dependency Vitest externalizes can load a second copy of `solid-js` ("multiple
  instances of Solid"). Inline the dependencies that import `solid-js`
  (`test.server.deps.inline`) so they resolve the same copy (not verified on the suite).

Tests that call `window.happyDOM.*` themselves need the standard API instead:
`window.resizeTo()` or `page.viewport()` for the viewport, `history.pushState()` or a new
`Window` for the URL, `await` on your own work (or `vi.runAllTimersAsync()`) instead of
`waitUntilComplete()`. The happy-dom compatibility shim
(`scripts/happy-dom-upstream-compat.mjs`) is for running happy-dom's own test suite
against native-dom (`pnpm -w compat:happy-dom:upstream`); don't add it to an application
suite, since everything that detects happy-dom would then take its happy-dom path again.

### Fix: Chromium behavior happy-dom lacks

Tests written against happy-dom's gaps fail where native-dom does what Chromium does:

- Styles apply: Testing Library computes roles and accessible names from computed styles
  (`display`, `visibility`), and native-dom resolves them from the user-agent and loaded
  sheets, which happy-dom mostly ignores. It separates a child's text with a space only
  when the child isn't inline: a `<span>` computes `display: inline`, as in Chromium, so a
  name reads "Open3" where happy-dom gives "Open 3". A query by role or name can find a
  different set of elements (15 Ariakit tests at ariakit `5ad09adb`; Chromium's
  accessibility tree gives native-dom's names).
- `documentElement.clientWidth` is the viewport width, not 0 (see
  [the viewport has a width](#fix-the-viewport-has-a-width)).
- `MouseEvent` has `getModifierState()`, `KeyboardEvent` takes the modifier init keys,
  `appendChild()` on a `<template>` inserts into its children (not its content), and
  `Event.timeStamp` uses the real clock under fake timers.
- `:disabled` doesn't match a custom element just because it has a `disabled` property,
  as happy-dom's does: only form-associated custom elements match (see
  [form pseudo-classes](#fix-form-pseudo-classes-and-constraints)).
- `new FormData(form)` and form submission include every selected option of a
  `<select multiple>` (minus disabled options), not only the first as happy-dom does.
- Snapshots differ in [CSS serialization](#fix-chromium-css-serialization-in-snapshots)
  and [attribute escaping](#fix-attribute-escaping-in-snapshots).
- A `new Window()` whose markup has no doctype is in quirks mode, as Chromium puts such
  a page: class and ID selectors match case-insensitively there (`.foo` matches
  `class="Foo"`) and a `style` attribute accepts `width: 100` and `color: ff0000`. Add
  `<!doctype html>` to the markup for standards mode (the Vitest and Jest environments
  already start with one).
- Resize observations are gathered at the rendering step, as Chromium does, so an
  observer re-attached from a frame callback reports one frame later; happy-dom's never
  report. Wait for the value to settle across frames instead of counting updates.

### Linked style sheets

`<link rel="stylesheet">` loads only `data:` and same-origin `file:` URLs, synchronously;
`http:` and `https:` get no sheet and fire `error`. There is no network fetching (see
`docs/design/defaults.md`, "Linked style sheets"). Import CSS through Vite instead, which
Vitest processes when `test.css` includes it.

## From Vitest browser mode

[`@native-dom/vitest/browser`](../packages/vitest/README.md#browser-mode) runs
browser-mode tests (`page`, `userEvent`, locators, `expect.element`, `commands`) in Node,
without starting a browser. Install it with browser mode's peers, then add
`nativeDomBrowser()` to the browser project's `plugins`:

```sh
pnpm add -D @native-dom/vitest @vitest/browser-playwright
```

```ts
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

What changes:

- Layout is always on, and input follows Chromium: actions at the element's center on the
  element hit there, Chromium's pointer event order, clipboard shortcuts.
- The pool is `threads` unless you set one.
- `setTimeout()` and `setInterval()` return integer ids, as in Chromium, not the Node
  `Timeout` objects of `@native-dom/vitest` ([timer handles](#fix-timer-handles-are-node-timeout-objects)).
  The window's `fetch()` replaces Node's default undici Agent with a timer-free one, so it
  has no connect, headers or body timeouts. A dispatcher your suite installs
  as the global one, including an `Agent` with default options, is used as it is.
- Your `test.browser.commands` run in Vitest's main process, without a browser behind
  them: a command that drives the page through Playwright needs an in-process version
  registered with `registerCommands()` (see the
  [package README](../packages/vitest/README.md#custom-commands)).
- With `test.projects`, put the plugin in the browser project's own `plugins`.

### Fix: actions that time out

Actions wait for Playwright's actionability checks and fail when the action timeout
passes, as they do in Chromium: a click on an element that is `display: none`,
`visibility: hidden`, disabled or covered by another element, and a `fill()` on a
disabled or read-only control, throw a `TimeoutError` instead of acting. A test that
times out fails in Chromium too; fix the test (wait for the element, or pass `force: true` where Chromium
would accept it).

### Fix: the viewport is `browser.viewport`

Each test file starts at `test.browser.viewport`, 414×896 unless you set it, as the tester
iframe does in Chromium, not at the 1024×768 of the plain environment. A test that passes
only at another size (a breakpoint, or an element placed below the fold) fails as it does
in Chromium. Set `browser.viewport`
to the size the tests expect; `page.viewport()` still resizes the window within a file.

### Fix: needs a real browser

These throw `NeedsBrowserError` or can't match Chromium, and stay on a real browser:

- Pixels: `page.screenshot()`, `toMatchScreenshot()`, canvas and WebGL output.
- Exact font metrics: native-dom measures text with built-in tables (Chromium's
  advance widths for the Liberation fonts), not the system's fonts, so text widths are
  close to Chromium's but not exact.
- Media playback (`<video>`, `<audio>`, `AudioContext`), navigation between pages,
  service workers.
- CDP methods other than `Input.dispatchMouseEvent`, `Input.dispatchTouchEvent` and
  `HeapProfiler.collectGarbage`, and commands that drive the browser directly.

See [Tests that stay on a real browser](#tests-that-stay-on-a-real-browser).

### Fix: native-dom gaps to report

These are meant to work, and a failure is a native-dom bug worth an issue with the
test: clipboard reads and writes beyond the paste, cut and copy shortcuts, touch input
through `cdp()`, `userEvent.dragAndDrop()`, and Web Animations timing.
Move the test to a real browser project until it's fixed.

### Reused workers

`nativeDom({ reuseWorkers: true, youngGeneration: false })` next to `nativeDomBrowser()`
is the recommended way to reuse workers; of three measured browser-mode suites, only
bits-ui passed the same tests with it as by default
([reused workers in browser mode](../packages/vitest/README.md#reused-workers-in-browser-mode)).
Plain `isolate: false` with `pool: "threads"` and `@native-dom/vitest/reset` first in
`setupFiles` cut Vuetify's and bits-ui's browser-mode runs by about a third, but only
Vuetify passed the same tests as with isolation. Libraries that register hooks when a
module loads do so for the first file of each worker only. Compare pass counts over a few
runs before keeping it; the leaks are listed in the
[`@native-dom/vitest` README](../packages/vitest/README.md#reused-workers-isolate-false).

## Speed settings

- `nativeDom()` from `@native-dom/vitest/config` gives Vitest's workers a larger young
  generation: about 32% less garbage collection on Nuxt UI's suite and 13-18% on
  Ariakit's, for about 90-130 MB more peak heap per worker (forked workers, f093fc7). Not for browser-mode
  projects, where it raised Vuetify's peak memory by about a quarter at the same wall
  time.
- `nativeDom({ reuseWorkers: true })` reuses workers and evaluates the project's modules
  again for each file; files that still leak state go in its `isolatedFiles`. VueUse ran at
  0.25x the default's wall time and tldraw-editor at 0.32x, with the default's pass counts,
  at about 1.5x its peak RSS (c43bdf2). Keep it only where the suite passes the same tests
  as by default over six or more runs; see the
  [`@native-dom/vitest` README](../packages/vitest/README.md#nativedom-reuseworkers-true-).
  In browser mode, add it next to `nativeDomBrowser()` with `youngGeneration: false`.
- In browser mode, `nativeDomBrowser()` turns on Vitest's client dependency optimizer: it
  changed no result and cut bits-ui's run by 12–13%. Don't turn it on for
  `environment: "native-dom"`, where it loaded Solid twice in solid-query and failed more
  than 20 of its tests.
- Plain `isolate: false`, see [Reused workers](#reused-workers).

[`docs/design/vitest-integration.md`](design/vitest-integration.md) records what native-dom
sets, recommends and leaves to Vitest or Node, with the measurements behind each, including
reused workers and `isolatedFiles`.

### If the suite is slower

Compare equal runs: run the suite twice on each side and compare the second runs, since
the first run fills Vitest's module cache (`fsModuleCache`):

```sh
pnpm exec vitest run --environment=happy-dom   # or jsdom: the old environment, twice
pnpm exec vitest run                           # native-dom, twice
```

Vitest prints the wall time as `Duration`, with the share spent setting up environments
(`environment 63%`). For browser mode, compare with the project on Chromium.

When native-dom is slower:

1. Check whether a library now takes its real-browser path, which can be slower by design:
   `@ariakit/test` waits 150 ms instead of 4 ms after each interaction once it doesn't see
   happy-dom ([Ariakit](#ariakit)).
2. Outside browser mode, add the `nativeDom()` plugin.
3. Try `nativeDom({ reuseWorkers: true })` (in browser mode with `youngGeneration: false`)
   and keep it only if the suite passes the same tests over six or more runs, listing files
   that leak in `isolatedFiles`. Per-file isolation is most of a small file's time: in
   browser mode it made the default slower than Chromium, and reuse ran the measured suites'
   passing files 1.8–2.0x faster than Chromium
   ([reused workers in browser mode](../packages/vitest/README.md#reused-workers-in-browser-mode)).
4. If it's still slower, open an [issue](https://github.com/Dunqing/native-dom/issues) with
   both `Duration` lines, the versions, the number of test files, and the output of
   `NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run <a slow file>`, which prints the
   environment's setup and teardown times per file (`[native-dom:vitest-profile]` lines).

## Tests that stay on a real browser

Some tests check what only a browser does: [pixels, fonts, media, navigation, service
workers](#fix-needs-a-real-browser). Keep those on Playwright's Chromium and run the rest
on native-dom, in one config with Vitest projects. A naming convention keeps the split
visible: `*.browser.test.ts` for files that need a real browser.

### Fix: split by file name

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

A browser-mode suite that moves to native-dom keeps its browser API in both projects:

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

Run one side with `vitest --project native-dom`. Both configs were checked against a
fixture with one test per project, installed from the packed packages (main `cbad2366`,
Vitest 5.1.2, Playwright 1.65.2 with Chromium 158): each project ran its file, under
native-dom or Chromium as named.

### Fix: per-file environment

In an environment project (not browser mode), a docblock at the top of a file picks its
environment, so a file can stay on jsdom or happy-dom while you migrate:

```ts
// @vitest-environment jsdom
```

Jest reads `/** @jest-environment jsdom */` the same way. Use it for a file waiting on a
fix, not for real-browser needs, which a jsdom-style environment doesn't meet either.

## Notes per library

From the known-failure lists in `benchmarks/realworld-known-failures/` (each names the
library commit it was recorded at) and the measurement results behind them. "Expect" is
what fails, "do" is the change that makes the test portable.

### Ariakit

- Expect: `@ariakit/test` takes native-dom for a real browser ([no
  window.happyDOM](#fix-no-windowhappydom)); with layout off, its queries find elements
  hidden or unfocusable (37 tests at ariakit `5ad09adb`), and every interaction waits
  150 ms, so the suite is slower than under happy-dom.
- Expect: Chromium's [validation messages](#fix-validation-messages), a defined
  [`window.event`](#fix-windowevent), [scroll-lock gutters](#fix-the-viewport-has-a-width)
  of 0, role and name queries that see stylesheet-hidden elements, and "multiple instances
  of Solid" from `vite-plugin-solid` in the Solid packages.
- Do: try [layout on](#fix-layout-is-off-by-default) for `@ariakit/test` suites, since
  its browser path expects laid-out elements. The known-failure runs skip those 37 tests,
  so whether layout fixes them is not measured; layout adds three failures of its own
  (auxclick, a shift-click's `selectedOptions`, a context menu staying open), not yet
  triaged.

### MUI

- Expect: with layout off, 598 tests warn "anchorEl prop provided to the component is
  invalid" and 109 browser-only tests (which MUI skips on jsdom by user agent) fail:
  [MUI takes native-dom for a browser](#fix-libraries-that-take-native-dom-for-a-browser).
  They pass with layout on (mui `a26374c0`).
- Expect: Tabs update state from real [`ResizeObserver` callbacks](#fix-resizeobserver-and-intersectionobserver-deliver)
  outside `act()`.
- Do: turn [layout on](#fix-layout-is-off-by-default), which MUI's browser path expects.
  With it, 11 browser-only tests still differ from Chromium's geometry (Tabs scrolling,
  the density contract's touch areas, which come from `::before` boxes, notchless floating
  labels, a grouped Autocomplete header), and four more tests fail (an inset divider, a
  start icon's baseline, Tabs scroll buttons).

### Mantine

- Expect: `toHaveStyle` and Mantine's style-prop tests compare `getComputedStyle()` with
  the specified `rem`, `calc()` and `var()` text: [resolved computed
  style](#fix-resolved-computed-style). Inline styles keep 6 significant digits and
  simplify `calc()`: [CSS serialization](#fix-chromium-css-serialization-in-snapshots).
- Expect: a `getBoundingClientRect` mock that spreads a `DOMRect` ([DOMRect in
  mocks](#fix-domrect-in-mocks)), and drag offsets measured from real inline positions.
- Do: Mantine runs on Jest; use `@native-dom/jest-environment`, which makes Jest's global
  the window, so fake timers and `window` mocks reach the globals.

### Vuetify (browser mode)

- Expect: through `@native-dom/vitest/browser` on Vitest 5, 1431 of the suite's 1491
  tests pass (Vuetify `9a5ca3b` on Vitest 5.1.2, main `e5495283`, release
  `--features layout` binding); three of the failures fail the same way in Chromium 158,
  since Vitest 5's `toHaveTextContent()` compares the whole text. Most other misses need
  a browser (`AudioContext`, `Path2D`, video).
- Do: move the media tests to a [Chromium
  project](#fix-split-by-file-name). `isolate: false` with the reset passed the same tests
  as the default here (see [Reused workers](#reused-workers)).

### Lexical

- Expect: one known failure at lexical `b753a6ad`: a test listens for Node's
  `uncaughtException` for an error thrown in a microtask ([errors in
  microtasks](#fix-uncaught-errors-fail-the-test)).
- Do: nothing else; the rest of the unit project passes.

### VueUse

- Expect: `Element.animate` is [defined](#fix-elementanimate-exists),
  [detached computed style](#fix-detached-computed-style) is empty, and
  [event timestamps](#fix-event-timestamp-under-fake-timers) don't follow fake timers.
- Expect under `isolate: false` with `pool: "threads"`: `useDateFormat`'s time-zone tests
  fail because the workers share one process.

### Nuxt UI

- Expect: snapshot differences, recorded under happy-dom, in most failing tests:
  [attribute escaping](#fix-attribute-escaping-in-snapshots) (185) and [CSS
  serialization](#fix-chromium-css-serialization-in-snapshots) (`outline: none`,
  `rgb()`, `rect(0px, …)`, `overflow-wrap`, transforms, `flex`, `animation`; several
  hundred), and chart and tab-indicator coordinates that come from layout measurements.
- Do: update the snapshots once and review that each change is one of those; one test
  (a virtualized row measuring -40) is not a serialization change.

### TanStack Query

- Expect: the React and Solid Query suites (at TanStack Query `635aad6`, which defaults
  to jsdom) have no known failures.

### Element Plus, reka-ui, tldraw

- Expect: with layout off, Element Plus tests that mount without `attachTo` read empty
  [detached computed style](#fix-detached-computed-style), inline styles serialize as
  Chromium, and Vue writes [`aria-*` attributes through reflection](#fix-aria-reflection).
- Expect with layout on: tests calibrated to [zero
  geometry](#fix-tests-calibrated-to-zero-geometry) fail (Element Plus scroll mocks,
  reka-ui's 39, which fail in Chromium too, and tldraw's palette and click at `(0, 0)`).
- Do: keep layout off for those files, or drop the geometry mocks.

## Changes since 0.0.10

Behavior that changed since 0.0.10, the last release on npm's `latest` tag. Each change
follows Chromium 158; the linked section has the fix for a test that relied on the old
behavior.

- The user agent is Chrome's reduced user agent for the host OS, with Chrome's
  `navigator.platform` and `vendor`; 0.0.10 reported
  `Mozilla/5.0 (X11; Darwin arm64) … NativeDOM/0.0.0` on every OS
  ([libraries that take native-dom for a browser](#fix-libraries-that-take-native-dom-for-a-browser)).
- `document.execCommand()` exists and runs the editing commands Chromium runs;
  `queryCommandSupported()` gives Chromium's answers. 0.0.10 had no `execCommand` and
  returned `true` from `queryCommandSupported()` for any command, so a guarded
  `execCommand("copy")` threw a `TypeError` ([execCommand](#fix-documentexeccommand-exists)).
- Assigning `window.innerWidth` or `innerHeight` replaces the property and leaves the
  viewport as it is. In 0.0.10, media queries read the assigned value
  ([assigning innerWidth](#fix-assigning-innerwidth-doesnt-resize)).
- `form.requestSubmit()` without a submitter fires `submit` with a null `submitter`; 0.0.10
  passed the form ([editing and keyboard events](#editing-and-keyboard-events-follow-chromium)).
- An unknown or misspelled option of the Vitest and Jest environments, `nativeDom()` or
  `register()` throws a `TypeError` that lists the options and names the closest one
  (`nativeDom()` only for a difference in case), and a non-boolean `layout` throws
  ([Options](#options)).
- `@native-dom/jest-environment` resolves packages with the `browser` export condition,
  as jest-environment-jsdom does, so a suite moving from jsdom loads the same builds of its
  dependencies. 0.0.10 used jest-environment-node's `node` and `node-addons`; set
  `testEnvironmentOptions.customExportConditions: ["node", "node-addons"]` to keep them.
- Under Jest, teardown undoes a test file's changes to the interface objects the worker's
  files share (`HTMLElement.prototype.scrollIntoView = jest.fn()`,
  `Object.defineProperty(HTMLElement.prototype, "offsetHeight", { value: 50 })`, a deleted
  member); in 0.0.10 they reached the worker's later files. A suite whose setup file
  patches the prototypes keeps working: the setup file runs again for every test file.
- Script navigation to another URL still changes only the URL, as in 0.0.10. New:
  `location.reload()` (a no-op in 0.0.10) and `javascript:` URLs throw
  `NotSupportedError`, and a fragment-only change through `location.href`, `assign()` or
  `replace()` fires `hashchange` ([Navigation](#navigation)).
- `DataTransfer.setDragImage()` throws Chromium's `TypeError`s for a missing or
  non-element argument and otherwise does nothing; 0.0.10 threw `Not implemented.`
- Browser mode (`@native-dom/vitest/browser`) is new in 0.0.11. If you ran it from a
  repository build: actions now wait for Playwright's actionability checks and time out
  as in Chromium, where earlier builds acted anyway
  ([actions that time out](#fix-actions-that-time-out)); each test file starts at
  `browser.viewport` (414×896 unless set), where earlier builds used 1024×768
  ([viewport](#fix-the-viewport-is-browserviewport)); and Ctrl+C, Ctrl+X, Ctrl+V,
  `selectOptions()` and `upload()` work without `@testing-library/user-event`, as
  Playwright's `selectOption()` and `setInputFiles()`.
- Packages merged and options removed: see [Packages merged in 0.0.11](#packages-merged-in-0011)
  and [Removed options](#removed-options).

Timers are unchanged: 0.0.10 also returned Node's `Timeout` objects
([timer handles](#fix-timer-handles-are-node-timeout-objects)).

## Packages merged in 0.0.11

- Browser mode moved into `@native-dom/vitest`. Replace
  `import { nativeDomBrowser } from "@native-dom/vitest-browser"` with
  `import { nativeDomBrowser } from "@native-dom/vitest/browser"`, and
  `@native-dom/vitest-browser/commands` with `@native-dom/vitest/browser/commands`.
  Install `@vitest/browser-playwright` yourself; it is an optional peer now. Browser
  mode no longer needs `@testing-library/user-event` or `@testing-library/dom`.
- `@native-dom/register` moved into the runtime:
  `import { register, unregister } from "@native-dom/runtime/register"`. Uninstall
  `@native-dom/register`; it gets no further releases.
- `vitest-environment-native-dom/reset` was removed; use `@native-dom/vitest/reset`.
- `vitest-environment-native-dom` keeps only its default export, the environment Vitest
  loads for `environment: "native-dom"`. Import the named `environment` export from
  `@native-dom/vitest`.
- `@native-dom/vitest/legacy` was removed with Vitest 3 and 4 support: it only added
  `transformMode` for them. On Vitest 5, use `environment: "native-dom"`.
- `@native-dom/runtime` no longer exports `resetWindow`, `checkLayoutBinding`,
  `hostLazyGlobalNames`, `isUntouchedHostGlobal`, `sharedHTMLElementMember`,
  `inputDateIsoWeek`, `inputIsoWeekDate`, `sanitizeInputValue`, or the runtime stats
  functions. They were internal; for stats set `NATIVE_DOM_RUNTIME_STATS=1`.
- `@native-dom/vitest` no longer exports `installWindowGlobals`, `registerFileReset` or
  `fileResetKey`, and `@native-dom/vitest/config` no longer exports `youngGenerationFlags`
  or `missingYoungGenerationFlags`. `nativeDom()` still applies the flags.

## Removed options

These options and environment variables were removed in 0.0.11. Each one now fails with an
error that names its replacement.

| Removed                                                                                                                                                                                    | Replacement                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `environmentOptions.nativeDom.timers: "window"` (Vitest), `testEnvironmentOptions.nativeDom.timers: "window"` (Jest), `register({ timers: "window" })`, `new Window({ timers: "window" })` | None: timers return Node's `Timeout` objects ([timer handles](#fix-timer-handles-are-node-timeout-objects)). Browser mode (`@native-dom/vitest/browser`) still returns integer ids, as Chromium does. |
| `new Window({ innerWidth, innerHeight })`                                                                                                                                                  | `new Window({ width, height })`.                                                                                                                                                                      |
| `NATIVE_DOM_VITEST_DISABLE_MATCH_MEDIA=1`                                                                                                                                                  | In a setup file: `vi.stubGlobal("matchMedia", undefined)`.                                                                                                                                            |
| `NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER=1`                                                                                                                                              | In a setup file: `delete globalThis.ResizeObserver`.                                                                                                                                                  |
| `NATIVE_DOM_CODE_CACHE=0`                                                                                                                                                                  | None: the runtime's V8 code cache is always on. Unset the variable.                                                                                                                                   |
| `NATIVE_DOM_SHARE_SHEETS=0`                                                                                                                                                                | None: style sheet sharing is always on. Unset the variable.                                                                                                                                           |

New in 0.0.11: `environmentOptions.nativeDom.url` and `.html` (and the same in Jest's
`testEnvironmentOptions.nativeDom` and `register()`) set the test document's URL and
markup.

## Errors for unsupported APIs

Where native-dom can't give Chromium's answer, it throws an error that says so and links
here, instead of returning an answer that looks real. The error types are the ones
Chromium throws for the closest situation. Feature detection (`"x" in window`,
`typeof`) is unaffected: the APIs below exist, apart from `caretPositionFromPoint()` and
`caretRangeFromPoint()` ([without layout](#without-layout)).

### Options

An unknown or misspelled option throws a `TypeError` that lists the options and names the
closest one (`nativeDom()` names one only when the spelling differs in case), and so does
a `layout` that isn't `true` or `false`: in `environmentOptions.nativeDom`,
`testEnvironmentOptions.nativeDom`, `register()`, `createWindowGlobals()` and
`nativeDom()` from `@native-dom/vitest/config`. Every option is in
[`docs/options.md`](options.md). Removed options name their replacement
([Removed options](#removed-options)).

### Without layout

Nothing here throws for want of layout. With layout off, geometry reads
(`getBoundingClientRect()`, `offsetWidth`, `clientWidth`, `getClientRects()`) stay zero,
`elementFromPoint()` and `elementsFromPoint()` return `null` and `[]` (libraries call them
in event handlers, such as reka-ui's tooltip and Lexical's click handling),
`scrollIntoView()` scrolls nothing, and `scrollTo()` and `scrollBy()` store the offsets
they're given, as jsdom does, without clamping them or firing `scroll`. Turn layout on for tests
that need real answers ([layout is off by default](#fix-layout-is-off-by-default)).
`caretPositionFromPoint()` and `caretRangeFromPoint()` don't exist, so editors take their
fallback path, as under jsdom.

### Navigation

native-dom has one document per window and loads nothing. A script navigation to another
URL changes only the URL, as happy-dom's `Window` does: assigning `location.href`,
`location.pathname`, `location.search`, `location.host`, `location.hostname`,
`location.port` or `location.protocol`, `location.assign()`, `location.replace()`,
assigning `window.location` or `document.location`, and `window.open(url, "_self")` (or
`_parent`, `_top`). The document, its DOM and the window's globals stay as they were,
`history.length` doesn't grow, and no `load`, `unload` or `popstate` event fires. In
Chromium, the same code loads the new URL's document, so a test that expects the new
page's content or a fresh `window` can't pass.

Two navigations count as a load and throw a `NotSupportedError` `DOMException`, leaving
the URL as it was:

- `location.reload()`: it loads the document again.
- A `javascript:` URL (`location.href = "javascript:…"`): it runs script in place of a
  URL.

What else works:

- Fragment navigation: `location.hash = "#x"`, or a URL that differs only in its
  fragment (`location.assign("#x")`), updates the URL and fires `hashchange`, as in
  Chromium. A URL that differs in more than its fragment fires no `hashchange`.
- `history.pushState()` and `replaceState()` change the URL within the origin.
- The starting URL is `environmentOptions.nativeDom.url` (Jest:
  `testEnvironmentOptions.nativeDom.url`; `new Window({ url })`).
- `window.open(url)` with another target opens a new window with an empty document at
  that URL.
- A link click or form submission doesn't throw, since it runs as a click's default
  action: a same-document link scrolls to its fragment (a link to another document does
  nothing), a GET submission updates the URL, and nothing loads.

Iframes get a document of their own: an empty one at `about:blank`, or their `srcdoc`.
An iframe with a `src` gets an empty document at that URL; nothing is
fetched.
