# @native-dom/oxlint-plugin

An [Oxlint JS plugin](https://oxc.rs/docs/guide/usage/linter/js-plugins.html) with rules that keep test suites fast and their tests meaningful. Each reports:

- [`native-dom/require-browser-reason`](#require-browser-reason): browser tests that use no browser-only API and do not say why they need a real browser.
- [`native-dom/no-real-delay`](#no-real-delay): tests and hooks that wait for real time.
- [`native-dom/weak-assertions-only`](#weak-assertions-only): tests whose every assertion only checks that a value exists or has a type.
- [`native-dom/no-constant-mirror`](#no-constant-mirror): assertions that compare an imported constant with a literal copy of its value.

This package is private and not published yet.

## Why

Coding agents write a large share of new tests, and they repeat a few patterns that make suites slow or tests weak. Agents read lint output and act on it, so a lint rule whose message says what to do instead is a cheap guardrail. Each rule targets a pattern that a survey of seven large repositories with heavy agent history (about 29,000 test files) found common and precise to detect.

## require-browser-reason

Browser tests (Playwright end-to-end or component tests, Vitest browser mode) start a browser engine and are much slower than tests in a DOM environment such as native-dom or happy-dom. Coding agents often write browser tests for behavior a DOM environment covers, such as rendering markup, clicking buttons, or checking text, and each one makes the suite slower.

This rule reports each browser test that uses no browser-only API. Its message says to move the test to a DOM environment or to state why it needs a browser. A test that needs a browser keeps one, with its reason next to it.

### Scope

By default the rule checks only component-level browser test files, where a DOM environment is the usual alternative:

- files that import `vitest/browser`, `@vitest/browser`, `@vitest/browser/*`, a Vitest browser renderer such as `vitest-browser-react` (`vitest-browser-*`), or `@playwright/experimental-ct-*`, also with a dynamic `import("vitest/browser")`. Type-only imports such as `import type { Locator }` and `import { type Locator }` do not count;
- files whose tests or hooks take Playwright component testing's `mount` fixture, as in `async ({ mount }) => {}`, wherever `test` is imported from.

Two options widen the scope:

- `e2e: true` also checks end-to-end files: files that import `@playwright/test`. These are opt-in because end-to-end suites hide most browser-only signals in page objects and fixtures, and many of their flows need the real app. In a survey of large repositories the rule reported 76-92% of end-to-end files. Turn it on for suites where tests should be rare and each one should say why it exists.
- `assumeBrowser: true` treats every file as a browser test file. Set it in `overrides` for browser-test globs whose files import `test` from a local fixtures file.

In those files, a test passes if any of these hold:

1. Its body, including nested callbacks such as `test.step`, uses a browser-only signal (below), directly or through a named function in the file that it calls, such as `function clickAt() {}` or `const measure = () => {}`, including helpers that call other helpers.
2. A hook (`beforeEach`, `afterEach`, `beforeAll`, `afterAll`, or their `test.` forms) or a `test.use(...)` call uses a signal, directly or through a helper. It covers the tests in its enclosing `describe` or `test.describe`, or every test in the file when it is at top level.
3. A `browser-required: <reason>` comment, line or block, sits directly above the test, above an enclosing `describe` or `test.describe`, or at file level, before the first statement that is not an import. The comment must be on its own line, because a comment at the end of the previous statement's line belongs to that statement. A comment directly above a first statement that is a test or describe applies to that block only, so put a file-level comment above the imports.

Otherwise the test is reported. A helper that no test or hook calls excuses nothing, and neither does other code outside tests, hooks, and named functions. A `browser-required:` comment whose reason is shorter than `minReasonLength` characters is reported at the comment.

Tests are `test(...)` and `it(...)`, their `.only`, `.skip`, `.fixme`, `.fail`, `.fails`, `.concurrent`, and `.sequential` forms, and `test.each(...)(...)` (also `.for`, `.skipIf`, `.runIf`), when an argument after the title is a function, as in `test(name, fn)`, `test(name, fn, timeout)`, and `test(name, options, fn)`. A string title followed by a function reference, `test(name, body)`, is a test too, and the body's signals count when `body` is a function declared in the file. So is a string title followed by a call, `test(name, makeBody({ ... }))`. The call stands for the body, so signals count when they appear in its arguments, or in the called function when it is declared in the file. Otherwise the test needs a reason like any other. `describe`, `test.describe*`, hooks, `test.step`, `test.use`, and `test.extend` are not tests. Calls without a body, such as `test.skip(condition, "reason")`, are ignored.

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

#### Browser-only signals

Member property names or identifiers, exported as `BROWSER_ONLY_SIGNALS`:

- Layout: `getBoundingClientRect`, `getClientRects`, `offsetWidth`, `offsetHeight`, `offsetTop`, `offsetLeft`, `offsetParent`, `clientWidth`, `clientHeight`, `clientTop`, `clientLeft`
- Scrolling: `scrollWidth`, `scrollHeight`, `scrollTop`, `scrollLeft`, `scrollIntoView`, `scrollTo`, `scrollBy`
- Hit testing: `elementFromPoint`, `elementsFromPoint`
- Canvas: `getContext`
- SVG geometry: `getBBox`, `getCTM`, `getScreenCTM`, `getTotalLength`, `getPointAtLength`, `getComputedTextLength`
- Playwright geometry and visual comparison: `boundingBox`, `screenshot`, `toHaveScreenshot`, `toMatchScreenshot`, `toBeInViewport`
- Viewport, pointer devices, media: `setViewportSize`, `viewport`, `mouse`, `touchscreen`, `matchMedia`, `emulateMedia`
- Layout observers: `IntersectionObserver`, `ResizeObserver`

A name counts as a member property (`page.mouse`, `el["scrollTop"]`), an object key or destructured property (`test.use({ viewport })`), or an identifier that the file does not declare, that is, a global (`new ResizeObserver(...)`, `matchMedia(...)`). Local bindings that share a name, such as `const viewport = "desktop"` or an imported `ResizeObserver` polyfill, and names in type positions, such as `let r: ResizeObserver`, do not count. Add your own with `additionalSignals`.

#### Deliberate non-signals

- `page.goto`: every end-to-end test calls it, so counting it would let every Playwright test pass under `e2e: true`. A test that exercises the whole app, its server, routing, or network should say so in a `browser-required:` comment.
- `toBeVisible`: agents use it in nearly every browser test, and DOM environments support a CSS-based version of the check. Visibility that depends on layout, such as clipping or scrolling out of view, has `toBeInViewport` or the layout APIs above.

#### Options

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

## no-real-delay

A test that sleeps for real time is slow every run and flaky when the machine is busy. The rule reports these waits when they are inside a test or a hook (`beforeEach` and the others, also as `test.beforeEach`):

- `await new Promise((resolve) => setTimeout(resolve, ms))` and equivalent forms: any name for `resolve`, a `function` executor, a block body, `setTimeout(() => resolve(), ms)`, and `window.setTimeout` or `globalThis.setTimeout`. The executor must do nothing but schedule the resolve. Promises that also settle on an event, reject on a timeout (`setTimeout(() => reject(...))`), or race another promise (`Promise.race([work, timeout])`, not awaited directly) are not reported.
- `await setTimeout(ms)` with `setTimeout` imported from `node:timers/promises` or `timers/promises`, under any local name, or as `timers.setTimeout(ms)` through a namespace or default import.
- Awaited calls to a function named `sleep`, `delay`, `wait`, or `pause` (`DELAY_FUNCTION_NAMES`) that is declared or imported in the file, with a single numeric argument: `await sleep(500)`. Calls with other arguments, such as `wait(() => ...)`, globals of those names, and methods such as `queue.delay(500)` are not reported.
- `page.waitForTimeout(ms)`, awaited or not.

A delay is a number literal, arithmetic on numbers (`2 * 1000`), or a `const` in the file bound to one. Delays shorter than `minMs` (default 50) are allowed, since a short tick is often how a test lets pending callbacks run. A delay the rule cannot compute, such as `setTimeout(resolve, ms)` with a parameter `ms`, is reported, except in the `sleep`-style form, which needs a number.

Delays inside a fake-timer region are not reported, since fake timers make them instant (`page.waitForTimeout` is always reported: it runs in the browser). The rule tracks `vi.useFakeTimers()`, `vitest.useFakeTimers()`, `jest.useFakeTimers()`, and their `useRealTimers()` counterparts:

- in the same test or hook, the last switch before the delay decides;
- otherwise a `beforeEach` or `beforeAll` hook of the nearest enclosing `describe` (or the file) that switches timers decides, then top-level calls. A call in a `describe` body counts as top level. Describe bodies all run while the file is collected, before any test, so the last such call is in force for every test in the file;
- options that leave timeouts real or let them take real time do not count: a `toFake` list without `"setTimeout"`, `"setTimeout"` in Vitest's `toNotFake` or Jest's `doNotFake`, Vitest's `shouldAdvanceTime: true`, and Jest's `advanceTimers: true` or a number.

Fake timers turned on elsewhere, such as Jest's `fakeTimers` config, a setup file, or a helper function, are not seen, and delays in those suites are reported. Delays in helpers outside tests and hooks are not reported where the helper is defined; the call in the test is, when it has the `sleep` form.

To keep a wait that must be real, put a `// real-delay: <reason>` comment (line or block, with a non-empty reason) directly above the statement, on its own line:

```ts
test("retries after the server's Retry-After", async () => {
  // real-delay: the server under test enforces the 1 s delay with its own clock
  await new Promise((resolve) => setTimeout(resolve, 1000));
});
```

The message points to the alternatives: fake timers, waiting for the condition itself (`vi.waitFor`, Testing Library's `findBy*` queries, Playwright's web-first assertions), or awaiting the event the test depends on.

### Options

```ts
{
  // Delays shorter than this many milliseconds are allowed. Default 50.
  minMs?: number;
}
```

## weak-assertions-only

A test such as `expect(result).toBeDefined()` passes for almost any result, including a wrong one. The rule reports a test when it has at least one assertion and every assertion is one of:

- `toBeDefined()`, `toBeTruthy()`, `not.toBeNull()`, `not.toBeUndefined()`, `not.toThrow()`, or `toBeTypeOf(...)`, also after `.resolves` or `.rejects`;
- `toBeInstanceOf(...)` with a built-in constructor such as `Object`, `Array`, `Error` and its subclasses, `Promise`, `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer` and the typed arrays, `HTMLElement`, `Element`, or `Node`. With any other class, such as `toBeInstanceOf(CustomSelectTool)`, it pins which implementation was chosen and counts as a real check. So does a local binding named like a built-in, such as `Map` imported from `immutable`;
- `toEqual(...)` or `toStrictEqual(...)` with `expect.anything()`, or with `expect.any(...)` and a built-in constructor as above, such as `expect(result).toEqual(expect.any(Object))`;
- a `typeof` check: `expect(typeof x).toBe("function")`, or `expect(typeof x === "function").toBe(true)`.

Assertions are `expect(...)`, `expect.soft(...)`, and `expect.poll(...)` chains anywhere in the test body, including nested callbacks. Any other matcher, including custom matchers and chai-style chains such as `expect(x).to.be.empty`, counts as a real check. So do these forms of the matchers above, which check more than they seem to:

- an existence check on a lookup by text, role, selector, key, or predicate, when the matcher can fail on what the lookup returns for nothing:
  - Testing Library's `getBy*`, `findBy*`, and their `All` forms throw when nothing matches, so any existence matcher checks something: `expect(screen.getByText("Saved")).toBeDefined()` checks that this text was rendered;
  - `querySelector`, `getElementById`, `closest`, and `queryBy*` return `null`, so `toBeTruthy()` and `not.toBeNull()` check something, and `toBeDefined()` and `not.toBeUndefined()` do not;
  - `querySelectorAll`, `getElementsBy*`, and `queryAllBy*` return an empty list, which every existence matcher accepts, so none of them checks anything;
  - methods called with an argument named `find`, `findLast`, `get`, or `get*` (`map.get(key)`, `registry.getScorer(id)`) count with any existence matcher.

  A call to a function declared in the file counts too when that function does such a lookup, directly or through other functions in the file, as in `expect(button("ungroup")).not.toBeNull()` with `button` wrapping `querySelector`;

- `toBeTruthy()` on a comparison (`expect(a === b).toBeTruthy()`), a bit test (`flags & MASK`), or a predicate: a method such as `list.includes(x)` or `input.checkValidity()`, or a function or method whose name starts with `is`, `has`, `can`, or `should`, such as `el.hasAttribute("disabled")` or `isValid(x)`;
- `.rejects.toBeInstanceOf(NotFoundError)`, which checks the error like `toThrow(NotFoundError)`.

A test whose only assertions are `not.toThrow()` is not reported either, because it usually states a contract, such as a validator accepting valid input or a no-op that stays silent. `not.toThrow()` still counts as weak next to other weak matchers. Tests without assertions are left to `jest/expect-expect` or `vitest/expect-expect`.

The rule also leaves a test alone when its real check may sit in a helper:

- it calls a function whose name matches `assertFunctionNames`. The patterns are globs matched against the callee's dotted name, with calls in the chain skipped (`request.get("/").expect(200)` is `request.get.expect`). `*` matches any characters except `.`, and `**` matches any characters. The default, `DEFAULT_ASSERT_FUNCTION_NAMES`, is `["assert*", "assert*.**", "expect*", "**.assert*", "**.expect*"]`, which covers `assert(x)`, `assert.equal(...)`, helpers such as `expectValidUser(user)`, and methods such as `editor.expectToBeIn("select.idle")`. `expect` and its members are never helpers. Setting the option replaces the default;
- it calls, directly or through other functions, a function declared in the file that contains an assertion or a helper call, wherever the function is declared, before or after the test.

```ts
// Reported: passes whatever parse returns, as long as it returns something.
test("parses the header", () => {
  const header = parse(input);
  expect(header).toBeDefined();
  expect(typeof header.size).toBe("number");
});

// Passes: checks the values.
test("parses the header", () => {
  expect(parse(input)).toEqual({ version: 2, size: 128 });
});
```

### Options

```ts
{
  // Glob patterns for assertion helpers.
  // Default ["assert*", "assert*.**", "expect*", "**.assert*", "**.expect*"].
  assertFunctionNames?: string[];
}
```

## no-constant-mirror

An assertion such as `expect(DEFAULT_TIMEOUT).toBe(5000)` restates a constant. It fails only when someone changes the constant on purpose, and the fix is then to copy the new value into the test, so it never catches a bug. The rule reports `expect(X).toBe(...)`, `toEqual(...)`, and `toStrictEqual(...)` (also with `expect.soft`) when:

- the expected value is a literal, a template without expressions, `undefined`, or an object or array literal built only from those;
- `X` is an `UPPER_CASE` identifier (at least two characters) imported into the test file, or a member chain rooted at one, such as `DEFAULT_FLAGS.agent_share` or `ROUTES["home"]`.

Chains that read `.values`, `.state`, or `.current` are runtime state, not the constant's value, and are not reported. So are chains that read a collection's contents (`.length`, `.size`, or an index such as `EVENTS[0]`) after a call in the same function, as in `emit("x"); expect(EVENTS.length).toBe(1)`, because an exported collection can be filled at run time. Also not reported are lowercase or `PascalCase` subjects, constants declared in the test file, `.not` forms, and other matchers. The rule is this narrow on purpose: in the survey, every sampled report of this form was a real mirror.

```ts
import { DEFAULT_FLAGS } from "../src/flags";

// Reported: copies the constant.
expect(DEFAULT_FLAGS.agent_share).toBe(false);

// Passes: tests behavior that depends on it.
expect(resolveFlags({}).agent_share).toBe(DEFAULT_FLAGS.agent_share);
```

The rule has no options.

## Configuration

JS plugins need Oxlint 1.61 or later. Oxlint resolves each `jsPlugins` entry from the `node_modules` next to the config file, like a Node import.

### Recommended config

This config turns on the plugin's rules for test files, adds built-in rules that catch copied and assertion-free tests, and uses [`eslint-plugin-playwright`](https://github.com/playwright-community/eslint-plugin-playwright) for the waits that make end-to-end tests slow. The plugin isn't on npm yet. Build it in a checkout of this repository with `pnpm --filter @native-dom/oxlint-plugin build`, and replace `"@native-dom/oxlint-plugin"` below with the absolute path of the checkout's `packages/oxlint-plugin/dist/index.js`. Install the other plugin next to the config: `pnpm add -D eslint-plugin-playwright`. Adjust the globs to your layout.

```json
{
  "jsPlugins": ["@native-dom/oxlint-plugin", "eslint-plugin-playwright"],
  "overrides": [
    {
      "files": ["**/*.test.{js,jsx,ts,tsx}", "**/*.spec.{js,jsx,ts,tsx}"],
      "plugins": ["jest"],
      "rules": {
        "native-dom/require-browser-reason": "error",
        "native-dom/no-real-delay": "error",
        "native-dom/weak-assertions-only": "warn",
        "native-dom/no-constant-mirror": "error",
        "jest/expect-expect": [
          "error",
          {
            "assertFunctionNames": [
              "expect",
              "expect*",
              "assert*",
              "assert*.**",
              "**.expect*",
              "**.assert*"
            ]
          }
        ],
        "jest/no-identical-title": "error",
        "jest/no-duplicate-hooks": "error",
        "jest/prefer-each": "error"
      }
    },
    {
      "files": ["e2e/**/*.spec.ts"],
      "rules": {
        "native-dom/require-browser-reason": ["error", { "e2e": true }],
        "playwright/no-wait-for-timeout": "error",
        "playwright/no-networkidle": "error",
        "playwright/no-wait-for-selector": "error"
      }
    }
  ]
}
```

The second override is the end-to-end opt-in. Later overrides win for the files they match, so files under `e2e/` get `require-browser-reason` with `e2e: true` and keep the rest of the first override. Leave the `e2e` option out if your end-to-end suite is mostly full-app flows. The Playwright rules are useful either way.

The `plugins` key sits inside the override because setting it at the top level replaces Oxlint's default plugins. Enabling `jest` there adds it for the matched files only.

`weak-assertions-only` is a warning because about one in four of its reports is a real check it cannot see as one, such as a nullable result whose non-null value is the point of the test, or a presence check by a literal key. The other rules were precise in the same spot checks and can fail the lint.

### Plugin rules

`require-browser-reason` and `weak-assertions-only` act only inside tests, and `no-real-delay` inside tests and hooks. `no-constant-mirror` reports its assertion form anywhere, which outside a test is rare. All four are safe to enable on any test glob. `require-browser-reason` also checks only browser test files (see [Scope](#scope)).

### Assertion-free tests

`weak-assertions-only` skips tests without assertions. `jest/expect-expect` reports those, and `assertFunctionNames` keeps it from reporting tests whose assertions are in helpers. The patterns above are `weak-assertions-only`'s defaults plus `expect` itself, which `expect-expect` needs listed (`weak-assertions-only` never treats `expect` as a helper). When you add your own helper patterns, give them to both rules so that they agree on what a helper is. For Vitest suites, use `vitest/expect-expect` with the same options instead of the `jest/` name. It is the same rule. In Oxlint 1.61, `expect-expect` does not see tests that use Playwright's `test`, so it has no effect on end-to-end files.

### Playwright rules

`eslint-plugin-playwright` loads as an Oxlint JS plugin (verified with Oxlint 1.61 and `eslint-plugin-playwright` 2.12), with its rules under the `playwright/` prefix:

- `playwright/no-wait-for-timeout`: `page.waitForTimeout(ms)` sleeps. Wait for the condition instead.
- `playwright/no-networkidle`: `networkidle` waits until the network has been quiet for 500 ms, which is slow and flaky. Assert on what the page shows.
- `playwright/no-wait-for-selector`: web-first assertions and locators already wait.

`playwright/no-wait-for-timeout` and `native-dom/no-real-delay` both report `page.waitForTimeout`, so such a call gets two reports in end-to-end files. A `// real-delay:` comment silences only `no-real-delay`. To allow a wait, also disable the Playwright rule for that line.

### Built-in rules for copied tests

These built-in Oxlint rules keep a suite from growing by copy and paste:

- `jest/no-identical-title`: two tests with the same title usually mean one was duplicated.
- `jest/no-duplicate-hooks`: repeated hooks in one block run the same setup twice.
- `jest/prefer-each`: loops that generate tests should be `test.each`, so each case is reported and can be filtered on its own.

In Oxlint 1.61, `jest/no-identical-title` and `jest/no-duplicate-hooks` recognize tests and hooks imported from `vitest` or used as globals, but not Playwright's `test` imported from `@playwright/test` or a fixtures file, nor `test.beforeEach`. For Playwright files, only `jest/prefer-each` applies.
