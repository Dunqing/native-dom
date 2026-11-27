# @native-dom/oxlint-plugin

An [Oxlint JS plugin](https://oxc.rs/docs/guide/usage/linter/js-plugins.html) with one rule, `native-dom/require-browser-reason`, that makes every browser test say why it needs a real browser.

This package is private and not published yet.

## Why

Browser tests (Playwright end-to-end or component tests, Vitest browser mode) start a browser engine and are much slower than tests in a DOM environment such as native-dom or happy-dom. Coding agents tend to write browser tests for behavior a DOM environment covers, such as rendering markup, clicking buttons, or checking text, and the suite gets slower with every one.

Agents read lint output and act on it. This rule reports each browser test that uses no browser-only API, with a message that tells the reader to move the test to a DOM environment or to state the reason it needs a browser. A test that needs a browser keeps one, with its reason next to it.

## The rule

By default the rule checks only component-level browser test files, where a DOM environment is the usual alternative:

- files that import `vitest/browser`, `@vitest/browser`, `@vitest/browser/*`, or `@playwright/experimental-ct-*` (type-only imports do not count);
- files whose tests or hooks take Playwright component testing's `mount` fixture, as in `async ({ mount }) => {}`, wherever `test` is imported from.

Two options widen the scope:

- `e2e: true` also checks end-to-end files: files that import `@playwright/test`. These are opt-in because end-to-end suites hide most browser-only signals in page objects and fixtures, and many of their flows need the real app; in a survey of large repositories the rule reported 76–92% of end-to-end files. Turn it on for suites where tests should be rare and each one should say why it exists.
- `assumeBrowser: true` treats every file as a browser test file. Set it in `overrides` for browser-test globs whose files import `test` from a local fixtures file.

In those files, a test passes if any of these hold:

1. Its body, including nested callbacks such as `test.step`, uses a browser-only signal (below), directly or through a named function in the file that it calls, such as `function clickAt() {}` or `const measure = () => {}`, including helpers that call other helpers.
2. A hook (`beforeEach`, `afterEach`, `beforeAll`, `afterAll`, or their `test.` forms) or a `test.use(...)` call uses a signal, directly or through a helper. It covers the tests in its enclosing `describe` or `test.describe`, or every test in the file when it is at top level.
3. A `browser-required: <reason>` comment, line or block, sits directly above the test, above an enclosing `describe` or `test.describe`, or at file level: before the first statement that is not an import. A comment directly above a first statement that is a test or describe applies to that block only, so put a file-level comment above the imports.

Otherwise the test is reported. A helper that no test or hook calls excuses nothing, and neither does other code outside tests, hooks, and named functions. A `browser-required:` comment whose reason is shorter than `minReasonLength` characters is reported at the comment.

Tests are `test(...)` and `it(...)`, their `.only`, `.skip`, `.fixme`, `.fail`, `.concurrent`, and `.sequential` forms, and `test.each(...)(...)` (also `.for`, `.skipIf`, `.runIf`), when an argument after the title is a function, as in `test(name, fn)`, `test(name, fn, timeout)`, and `test(name, options, fn)`. A string title followed by a function reference, `test(name, body)`, is a test too; the body's signals count when `body` is a function declared in the file. So is a string title followed by a call, `test(name, makeBody({ ... }))`: the call stands for the body, so signals count when they appear in its arguments or in the called function when it is declared in the file. Otherwise the test needs a reason like any other. `describe`, `test.describe*`, hooks, `test.step`, `test.use`, and `test.extend` are not tests. Calls without a body, such as `test.skip(condition, "reason")`, are ignored.

```tsx
import { test, expect } from "@playwright/experimental-ct-react";

// Reported: a DOM environment can render this and check the text.
test("shows the greeting", async ({ mount }) => {
  const component = await mount(<Greeting />);
  await expect(component.getByText("Hello")).toBeVisible();
});

// Passes: uses layout.
test("sidebar keeps its width", async ({ mount }) => {
  const component = await mount(<Sidebar />);
  expect((await component.boundingBox())?.width).toBe(240);
});

// browser-required: real clipboard permissions, which DOM environments stub
test("copies the link", async ({ mount }) => {
  const component = await mount(<ShareButton />);
  // ...
});
```

### Browser-only signals

Member property names or identifiers, exported as `BROWSER_ONLY_SIGNALS`:

- Layout: `getBoundingClientRect`, `getClientRects`, `offsetWidth`, `offsetHeight`, `offsetTop`, `offsetLeft`, `offsetParent`, `clientWidth`, `clientHeight`, `clientTop`, `clientLeft`
- Scrolling: `scrollWidth`, `scrollHeight`, `scrollTop`, `scrollLeft`, `scrollIntoView`, `scrollTo`, `scrollBy`
- Hit testing: `elementFromPoint`, `elementsFromPoint`
- Canvas: `getContext`
- SVG geometry: `getBBox`, `getCTM`, `getScreenCTM`, `getTotalLength`, `getPointAtLength`, `getComputedTextLength`
- Playwright geometry and visual comparison: `boundingBox`, `screenshot`, `toHaveScreenshot`, `toMatchScreenshot`, `toBeInViewport`
- Viewport, pointer devices, media: `setViewportSize`, `viewport`, `mouse`, `touchscreen`, `matchMedia`, `emulateMedia`
- Layout observers: `IntersectionObserver`, `ResizeObserver`

A name counts as a member property (`page.mouse`, `el["scrollTop"]`), an object key or destructured property (`test.use({ viewport })`), or an identifier that the file does not declare, so a global (`new ResizeObserver(...)`, `matchMedia(...)`). Local bindings that share a name, such as `const viewport = "desktop"` or an imported `ResizeObserver` polyfill, and names in type positions, such as `let r: ResizeObserver`, do not count. Add your own with `additionalSignals`.

### Deliberate non-signals

- `page.goto`: every end-to-end test calls it, so counting it would let every Playwright test pass under `e2e: true`. A test that exercises the whole app, its server, routing, or network should say so in a `browser-required:` comment.
- `toBeVisible`: agents use it in nearly every browser test, and DOM environments support a CSS-based version of the check. Visibility that depends on layout, such as clipping or scrolling out of view, has `toBeInViewport` or the layout APIs above.

### Options

```ts
{
  // Treat every file as a browser test file. Default false.
  assumeBrowser?: boolean;
  // Also check files that import @playwright/test. Default false.
  e2e?: boolean;
  // Minimum reason length after trimming. Default 10.
  minReasonLength?: number;
  // Extra member names or identifiers that count as signals.
  additionalSignals?: string[];
}
```

## Configuration

JS plugins need Oxlint 1.61 or later. Oxlint resolves the package name from the `node_modules` next to the config file, like a Node import.

```json
{
  "jsPlugins": ["@native-dom/oxlint-plugin"],
  "rules": {
    "native-dom/require-browser-reason": "error"
  },
  "overrides": [
    {
      "files": ["e2e/**/*.spec.ts", "**/*.browser.test.ts"],
      "plugins": ["jest"],
      "rules": {
        "native-dom/require-browser-reason": ["error", { "e2e": true }],
        "jest/no-identical-title": "error",
        "jest/no-duplicate-hooks": "error",
        "jest/prefer-each": "error"
      }
    }
  ]
}
```

### Recommended built-in rules

These built-in Oxlint rules keep a browser suite from growing by copy and paste. They need the `jest` plugin enabled, as in the override above; setting `plugins` at the top level instead replaces Oxlint's default plugins.

- `jest/no-identical-title`: two tests with the same title usually mean one was duplicated.
- `jest/no-duplicate-hooks`: repeated hooks in one block run the same setup twice.
- `jest/prefer-each`: loops that generate tests should be `test.each`, so each case is reported and can be filtered on its own.

In Oxlint 1.61, `jest/no-identical-title` and `jest/no-duplicate-hooks` recognize tests and hooks imported from `vitest` or used as globals, but not Playwright's `test` imported from `@playwright/test` or a fixtures file, nor `test.beforeEach`. For Playwright files, only `jest/prefer-each` applies.
