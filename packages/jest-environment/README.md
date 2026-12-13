# @native-dom/jest-environment

The Jest environment for [native-dom](https://github.com/Dunqing/native-dom). It extends
`jest-environment-node` and makes Jest's global the window, as `jest-environment-jsdom`
does.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md); coding agents, the [agent guide](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md).

## Usage

Until 0.0.11 is released, the current version is on the `next` tag:

```sh
pnpm add -D @native-dom/jest-environment@next
```

```js
// jest.config.js
export default {
  testEnvironment: "@native-dom/jest-environment"
};
```

CommonJS projects can use the same package name:

```js
module.exports = {
  testEnvironment: "@native-dom/jest-environment"
};
```

Native layout (real geometry, hit testing and scrolling, with a binding built with the
`layout` feature) is off by default. Turn it on with:

```js
export default {
  testEnvironment: "@native-dom/jest-environment",
  testEnvironmentOptions: { nativeDom: { layout: true } }
};
```

Published bindings include layout; with layout on, setup throws on a binding built without
it (`--no-default-features`).

`testEnvironmentOptions.nativeDom` also takes `url` (default `http://localhost:3000`) and
`html` (default `<!DOCTYPE html>`), the test document's URL and markup. Every option is
listed in [`docs/options.md`](https://github.com/Dunqing/native-dom/blob/main/docs/options.md).

## Behavior

Setup creates a window with `createWindowGlobals()` from `@native-dom/runtime/register` and installs its members on Jest's global, which is also `window`, `self`, `top`, `parent` and `document.defaultView`. So `jest.useFakeTimers()` reaches `window.setTimeout`, and `jest.spyOn(window, …)` or `Object.defineProperty(window, …)` reaches the globals. Methods are data properties; window state such as `innerWidth` forwards to the window. Node's own globals, such as `fetch` and `URL`, stay in place.

`window`, `document`, `location` and `top` are non-configurable accessors, as in Chromium and jest-environment-jsdom: redefining them or `jest.replaceProperty` throws, deleting them does nothing, and assigning `location` navigates. To test another URL, see [the migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#fix-location-cant-be-replaced-under-jest-or-register).

Teardown closes the window, which stops its timers, and leaves the globals defined: tasks a test queued, such as React's scheduler `setImmediate`, still find `window` and `document` when they run. The host process's global object is never touched.

The interface objects (`HTMLElement`, `Element.prototype`, …) are shared by every test file in a worker, where jsdom makes new ones per window. Teardown undoes a file's changes to them: a property the file changed goes back to what it was, one it deleted comes back, and one it added is removed, whether the value is a function, a Jest mock or a primitive. So a patch such as `HTMLElement.prototype.scrollIntoView = () => {}` or `Object.defineProperty(HTMLElement.prototype, "offsetHeight", { value: 50 })` in a setup file, or Testing Library's user-event wrapping `focus`, doesn't reach the next file or keep its context alive.

Node's `http` and `https` modules are shared by the files of a worker in the same way (Jest gives each file a new module registry, not new built-in modules), and teardown undoes the members a file replaces, adds or deletes on them too. So nock's replacements of `http.request`, `http.get` and `http.ClientRequest` end with the file that loaded nock, and the next file's nock starts from Node's own. What a file changes through an accessor (`http.globalAgent = agent`) or inside a member (`http.globalAgent.maxSockets`), or on other built-in modules, stays for the next files.

Each worker turns off V8's map retention (`--retain-maps-for-n-gc=0`) when it loads the environment: optimized code can otherwise keep a finished file's context alive through a map of a shared prototype that file patched. On full Mattermost this lowers peak memory by about 8%. To keep V8's default, start Node with a value, as in `node --retain-maps-for-n-gc=2 node_modules/jest/bin/jest.js`; Jest's workers inherit it. Node refuses the flag in `NODE_OPTIONS`.

Packages resolve with the `browser` export condition, as under `jest-environment-jsdom`, so a suite moving from jsdom loads the same builds of its dependencies. Set `testEnvironmentOptions.customExportConditions` to choose others, for example `["node", "node-addons"]` for `jest-environment-node`'s.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md).
