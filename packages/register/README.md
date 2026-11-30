# @native-dom/register

Manual global installer for `native-dom`.

Use this package when a test runner or script needs DOM globals but does not use the Vitest or Jest environment packages.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md).

## Usage

```ts
import { register, unregister } from "@native-dom/register";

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

## Behavior

`register()` creates a new `Window` and installs common DOM globals onto `globalThis`, including:

- `window`, `document`, `self`, `location`, `history`, `navigator`, `screen`.
- DOM constructors such as `Node`, `Element`, `HTMLElement`, `Document`, `Text`, `Comment`, and `DocumentFragment`.
- Event constructors and `EventTarget`.
- Observer, CSS, storage, selection, range, form, and collection globals.
- Timer and animation-frame functions bound to the created window.

`unregister()` restores values that existed before registration and removes globals that were created by this package.

`createWindowGlobals()` creates the window and returns the same globals as a `Map` by name, without installing them, for environments with their own global object, as `@native-dom/jest-environment` uses.

## Development

```sh
pnpm --filter @native-dom/register build
pnpm --filter @native-dom/register typecheck
pnpm --filter @native-dom/register test
```

Prefer `@native-dom/vitest` or `@native-dom/jest-environment` when the test runner can own setup and teardown.
