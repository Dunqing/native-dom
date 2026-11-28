# Engine defaults and browser mode

Status: decided, not all implemented yet.

## Style engine

Stylo is the only style engine, built into every binding, once it passes every
realworld suite with no unexplained failures and no wall-time regression (the
step-10 flip). The TypeScript cascade and CSSOM are deleted at the flip, with no
fallback. Properties Stylo's Servo build drops are carried in Rust where real
suites read them (as `pointer-events` keywords are); the rest are documented as
unsupported.

## Layout

Published bindings include layout, but the jsdom-style environments keep it off
by default:

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    environment: "native-dom",
    environmentOptions: { nativeDom: { layout: true } } // default: false
  }
});
```

Why: with real layout, geometry follows Chromium, so tests written against
jsdom's zero geometry fail (an 8 px body margin, virtual lists that fit fewer
rows, `offsetWidth` no longer 0). Keeping it opt-in lets existing suites
migrate without changes. Turning it on is one line. Making it the default is
left for a later major version.

Without the option, geometry APIs behave as they do today.

## Browser mode

The research shim on `research/browser-mode-on-native-dom` runs Vitest
browser-mode suites (`@vitest/browser` `page`, `userEvent`, commands) on
native-dom with layout on. With it, 79% of Vuetify's and 97% of bits-ui's
Chromium-passing browser tests pass in Node.

It becomes a package once the Stylo flip lands and layout's scrolling work is
in. Layout is always on there. The package keeps Chromium's input semantics:
pointer boundary-event order, clicks at the hit element, and clipboard paste.
