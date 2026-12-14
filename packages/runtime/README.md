# @native-dom/runtime

The DOM of [native-dom](https://github.com/Dunqing/native-dom): `Window`, `Document`, the
node and element classes, events, observers, forms, editing, CSSOM and storage, on top of
the Rust binding in `@native-dom/native-core`. Behavior follows Chromium.

For tests, use the environment packages, `@native-dom/vitest` or
`@native-dom/jest-environment`, which create a window per test file. Use this package
directly for a window outside a test runner, or for `./register`.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md); coding agents, the [agent guide](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md).

## Usage

```ts
import { Window } from "@native-dom/runtime";

const window = new Window({
  html: "<button id='save'>Save</button>",
  url: "http://localhost:3000"
});
const button = window.document.getElementById("save");

button?.addEventListener("click", () => console.log("clicked"));
button?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
window.close();
```

`new Window(html, url)` takes the same two values positionally. The other options
(`width`, `height`, `layout`, `uncaughtErrors`, happy-dom's `settings`) are in
[`docs/options.md`](https://github.com/Dunqing/native-dom/blob/main/docs/options.md#native-domruntime-new-windowoptions).
`close()` stops the window's timers and frees its native style and layout state.

## Canvas 2D

`HTMLCanvasElement` and `OffscreenCanvas` support 2D drawing, `Path2D`, pixel
readback and image encoding through the optional `@napi-rs/canvas` package.
Basic shapes and pixel reads skip system font discovery with the pinned backend.
The first font assignment, text operation or Blob conversion can incur that
cost. A standard install includes the platform
binary where available. Without it, drawing has no effect and pixels read as
transparent black. The same fallback applies when `NAPI_RS_NATIVE_LIBRARY_PATH`
overrides the native-core binary because both addons read that variable.
Canvas-to-canvas drawing is supported. Use Chromium for
WebGL, drawing decoded HTML images and exact browser font rendering.

An untouched HTML canvas with `alpha: false` reads as opaque black in Skia.
Chromium 153 initially reads transparent black. Both return opaque black
after `clearRect()` or a resize.

## Main Exports

- `Window`, `Document`, `DOMParser`, `XMLSerializer`, `Selection`, `Range`.
- `Node`, `Element`, `HTMLElement`, `Text`, `Comment`, `DocumentFragment`, `DocumentType`.
- Common HTML element subclasses including forms, inputs, templates, image, link, script, style, and table elements.
- `EventTarget`, `Event`, `CustomEvent`, `MouseEvent`, `KeyboardEvent`, `InputEvent`, `FocusEvent`, `SubmitEvent`, `PointerEvent`, `TouchEvent`, and related init types.
- `MutationObserver`, `ResizeObserver`, `IntersectionObserver`.
- `CSSStyleDeclaration`, `CSSStyleSheet`, `CSSRule`, `CSSStyleRule`, `CSSMediaRule`.
- `Location`, `History`, `Navigator`, `Screen`, `Storage`, `FormData`, `URL`, `DOMException`, `DOMRect`.

## Global installer (`@native-dom/runtime/register`)

Use it when a test runner or script needs DOM globals but does not use the Vitest or Jest environment packages. Prefer `@native-dom/vitest` or `@native-dom/jest-environment` when the test runner can own setup and teardown.

```ts
import { register, unregister } from "@native-dom/runtime/register";

const window = register();

try {
  document.body.innerHTML = "<button>Save</button>";
  document.querySelector("button")?.dispatchEvent(new window.Event("click"));
} finally {
  unregister();
}
```

`register({ layout: true })` turns on native layout (real geometry, hit testing and
scrolling). It is off by default. `url`
(default `http://localhost:3000`) and `html` (default `<!DOCTYPE html>`) set the
document's URL and markup.

`register()` creates a new `Window` and installs its members onto `globalThis`, as a browser's global has them, including:

- `window`, `document`, `self`, `location`, `history`, `navigator`, `screen`, `customElements`.
- DOM constructors such as `Node`, `Element`, `HTMLElement`, `Document`, `Text`, `Comment`, and `DocumentFragment`, and every other interface the window has.
- Event constructors and `EventTarget`, and the window's `addEventListener`, `postMessage` and event handler properties (`onload`, ...).
- Observer, CSS, storage, selection, range, form, and collection globals.
- Timer and animation-frame functions bound to the created window.

Node's own globals that the window doesn't replace (`fetch`, `URL`, `console`, ...) stay as they are. Some that it does replace (`Event`, `EventTarget`, `MessageEvent`, `Headers`, ...) are lazy in Node: saving them for `unregister()` loads their module (undici, about 14 ms and 4 MB), once per process. The Vitest environment avoids that load; `register()` keeps the plain save and restore (decision D8 of the t258 audit).

`unregister()` restores values that existed before registration and removes globals that were created by `register()` (called again, or without a `register()`, it changes nothing), except `location`: as in Chromium, it is a non-configurable accessor (assigning it navigates), so it stays on the global, reading `undefined` until the next `register()`. It doesn't close the window: call `window.close()` on the window `register()` returned to stop its timers (an interval set while registered otherwise keeps the process alive) and release its native memory without waiting for garbage collection.

`createWindowGlobals()` creates the window and returns `{ window, globals }`, with the same globals as a `Map` by name in `globals`, without installing them, for environments with their own global object, as `@native-dom/jest-environment` uses.

## Internal entry point

`@native-dom/runtime/internal` exports helpers shared with native-dom's other packages and its repository's tooling (window reset, layout checks, runtime stats). It has no compatibility guarantee; don't import it. For runtime stats in a Vitest run, set `NATIVE_DOM_RUNTIME_STATS=1`.

## Code cache

The runtime compiles its bundle with a V8 code cache, kept in
`node_modules/.cache/native-dom/` (or a private directory under the system temporary
directory), so each new test worker skips most of compiling it. Only the runtime's own code
is cached. Stack traces name `@native-dom/runtime/dist/index.script.js`; Vitest maps them
to the sources.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md).
The tests need a built binding in `packages/native-core`.
