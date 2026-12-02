# @native-dom/runtime

TypeScript DOM runtime facade for `native-dom`.

This package exposes browser-facing classes such as `Window`, `Document`, `Node`, `Element`, `HTMLElement`, events, observers, forms, CSS objects, and storage. It wraps `@native-dom/native-core` for native parse, query, serialize, and mutation operations.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md).

## Usage

```ts
import { Window } from "@native-dom/runtime";

const window = new Window("<button id='save'>Save</button>", "http://localhost:3000");
const button = window.document.getElementById("save");

button?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
```

## Main Exports

- `Window`, `Document`, `DOMParser`, `XMLSerializer`, `Selection`, `Range`.
- `Node`, `Element`, `HTMLElement`, `Text`, `Comment`, `DocumentFragment`, `DocumentType`.
- Common HTML element subclasses including forms, inputs, templates, image, link, script, style, and table elements.
- `EventTarget`, `Event`, `CustomEvent`, `MouseEvent`, `KeyboardEvent`, `InputEvent`, `FocusEvent`, `SubmitEvent`, `PointerEvent`, `TouchEvent`, and related init types.
- `MutationObserver`, `ResizeObserver`, `IntersectionObserver`.
- `CSSStyleDeclaration`, `CSSStyleSheet`, `CSSRule`, `CSSStyleRule`, `CSSMediaRule`.
- `Location`, `History`, `Navigator`, `Screen`, `Storage`, `FormData`, `URL`, `DOMException`, `DOMRect`.

## Global installer (`@native-dom/runtime/register`)

Use it when a test runner or script needs DOM globals but does not use the Vitest or Jest environment packages. Prefer `@native-dom/vitest` or `@native-dom/jest-environment` when the test runner can own setup and teardown. (It was the `@native-dom/register` package before 0.0.11.)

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
scrolling, with a binding built with the `layout` feature). It is off by default. With
layout on, `register()` and `createWindowGlobals()` throw when the binding has none; the
published binding is built without it for now. `url` (default `http://localhost:3000`) and
`html` (default `<!DOCTYPE html>`) set the document's URL and markup.

`register()` creates a new `Window` and installs common DOM globals onto `globalThis`, including:

- `window`, `document`, `self`, `location`, `history`, `navigator`, `screen`.
- DOM constructors such as `Node`, `Element`, `HTMLElement`, `Document`, `Text`, `Comment`, and `DocumentFragment`.
- Event constructors and `EventTarget`.
- Observer, CSS, storage, selection, range, form, and collection globals.
- Timer and animation-frame functions bound to the created window.

`unregister()` restores values that existed before registration and removes globals that were created by `register()`, except `location`: as in Chromium, it is a non-configurable accessor (assigning it navigates), so it stays on the global, reading `undefined` until the next `register()`.

`createWindowGlobals()` creates the window and returns the same globals as a `Map` by name, without installing them, for environments with their own global object, as `@native-dom/jest-environment` uses.

## Internal entry point

`@native-dom/runtime/internal` exports helpers shared with native-dom's other packages and its repository's tooling (window reset, layout checks, runtime stats). It has no compatibility guarantee; don't import it. For runtime stats in a Vitest run, set `NATIVE_DOM_RUNTIME_STATS=1`.

## Design Notes

- Native nodes are wrapped lazily and cached so JS object identity remains stable.
- The TypeScript layer owns browser semantics that depend on JS object behavior, callbacks, prototype chains, and framework compatibility.
- The Rust layer owns compact data operations: parse, serialize, query, tree links, indexes, and selected high-volume mutations.
- Some browser APIs are intentionally stubs or partial implementations when tests need shape compatibility but not full browser behavior.

## Development

```sh
pnpm --filter @native-dom/runtime build
pnpm --filter @native-dom/runtime typecheck
pnpm --filter @native-dom/runtime test
```

The runtime depends on a working `@native-dom/native-core` binding at runtime. Static checks run through Vite+; tests and package builds should be run after the native binding has been built locally.
