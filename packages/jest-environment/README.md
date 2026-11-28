# @native-dom/jest-environment

Jest environment adapter for `native-dom`.

The environment extends `jest-environment-node`, calls `register()` from `@native-dom/register` during setup, and restores globals during teardown.

## Usage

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

## Behavior

Setup installs `window`, `document`, and the DOM globals provided by `@native-dom/register`. Teardown calls `unregister()` and removes the environment's `window` and `document` references from Jest's global object.

## Development

```sh
pnpm --filter @native-dom/jest-environment build
pnpm --filter @native-dom/jest-environment typecheck
pnpm --filter @native-dom/jest-environment test
```
