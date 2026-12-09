# Migrating a suite to native-dom: guide for coding agents

This page is for a coding agent moving a project's tests from jsdom, happy-dom or Vitest
browser mode to native-dom. It gives the commands to run, how to sort each failure, and
what not to change. The [migration guide](migration.md) explains each fix in full; link to
its `#fix-…` sections in commit messages and comments, since those anchors stay stable.

native-dom follows Chromium. When the old environment and Chromium disagree, a test that
relied on the old environment fails here as it would in Chromium, and the fix is in the
test. When native-dom and Chromium disagree, that is a native-dom bug: report it and don't
work around it.

## Before you start

- Check the versions. Only Vitest 5 and Jest 30 are supported, on Node
  `^22.12.0 || ^24.0.0 || >=26.0.0`. On an older Vitest major, upgrade Vitest first, as
  its own change, or stop and ask. Don't write compatibility code for older majors.

  ```sh
  pnpm exec vitest --version   # or: pnpm exec jest --version
  node --version
  ```

- Find where the environment is set: the config's `environment`, `testEnvironment` or
  `browser`, each project in `test.projects`, a `jest` key in `package.json`, and per-file
  docblocks.

  ```sh
  git grep -nE "environment|browser" -- "*vitest.config.*" "*vite.config.*" "*jest.config.*"
  git grep -lE "@(vitest|jest)-environment"
  ```

- Commit or stash unrelated work, so the migration's diff holds only the migration.

## Record the baseline

Run the suite on the old environment first and keep the result. Failures already there
aren't the migration's.

```sh
mkdir -p .native-dom
pnpm exec vitest run --reporter=default --reporter=json --outputFile=.native-dom/before.json
# Jest: pnpm exec jest --json --outputFile=.native-dom/before.json
```

Keep `--reporter=default` next to the JSON reporter: the JSON doesn't record unhandled
errors, which the default reporter prints. For a browser-mode project, the baseline is
this run on Playwright's Chromium, as the project runs now. Add `.native-dom/` to
`.git/info/exclude` so the reports stay out of commits.

## Install and switch

```sh
pnpm add -D @native-dom/vitest@next vitest-environment-native-dom@next  # Vitest
pnpm add -D @native-dom/jest-environment@next                           # Jest
pnpm add -D @native-dom/vitest@next @vitest/browser-playwright          # Vitest browser mode
```

Use the project's package manager (`npm install -D`, `yarn add -D`). Until 0.0.11 is
released, the packages are on the `next` tag. If `npm view @native-dom/vitest dist-tags`
lists no `next`, the prerelease isn't published yet: stop and say so rather than
installing another version, which these docs don't describe.

- Vitest: set `test.environment: "native-dom"` where the config named `jsdom` or
  `happy-dom`, in every project that used them. Docblocks such as
  `// @vitest-environment jsdom` still pick the old environment for their file; change
  them too.
- Jest: `testEnvironment: "@native-dom/jest-environment"`, and its options under
  `testEnvironmentOptions.nativeDom`.
- Browser mode: add `nativeDomBrowser()` from `@native-dom/vitest/browser` to the browser
  project's `plugins` and keep its `browser` config
  ([From Vitest browser mode](migration.md#from-vitest-browser-mode)).

Change nothing else in this step. Leave `layout` off and Vitest's isolation as it is; they
are decisions for later steps.

## Run and list the new failures

```sh
pnpm exec vitest run --reporter=default --reporter=json --outputFile=.native-dom/after.json
# Jest: pnpm exec jest --json --outputFile=.native-dom/after.json
```

Both reporters write Jest's JSON format, so one script lists the tests that fail now and
didn't before, and the files that fail to load:

```sh
node -e '
const read = (file) => require(require("node:path").resolve(file)).testResults;
const key = (file, test) => `${file.name} > ${test.fullName}`;
const before = new Map(read(".native-dom/before.json").flatMap((file) =>
  file.assertionResults.map((test) => [key(file, test), test.status])));
for (const file of read(".native-dom/after.json")) {
  if (file.status === "failed" && file.assertionResults.length === 0)
    console.log(`LOAD ${file.name}\n  ${file.message.split("\n")[0]}`);
  for (const test of file.assertionResults)
    if (test.status === "failed" && before.get(key(file, test)) !== "failed")
      console.log(`FAIL ${key(file, test)}\n  ${test.failureMessages[0]?.split("\n")[0]}`);
}'
```

The script reads only the JSON, so also compare the unhandled errors the default reporter
printed at the end of each run: under native-dom an error thrown in a listener or timer
fails the run ([uncaught errors](migration.md#fix-uncaught-errors-fail-the-test)). Then
rerun one file at a time with `pnpm exec vitest run <file>` while you work on it.

## Classify each failure

Each new failure is one of three kinds:

1. **Chromium behavior.** The old environment did something Chromium doesn't, and the test
   relied on it. Fix the test, as the linked section says.
2. **Needs a real browser.** Pixels, exact font metrics, media playback, navigation
   between pages, service workers, and CDP beyond mouse, touch and garbage collection
   ([Fix: needs a real browser](migration.md#fix-needs-a-real-browser)). Move the file to
   a Chromium project ([Fix: split by file name](migration.md#fix-split-by-file-name)) or
   keep it on its old environment.
3. **native-dom gap.** native-dom gives a different answer than Chromium, or throws for
   something Chromium supports. Report it ([below](#report-a-native-dom-gap)) and keep the
   file on its old environment until it's fixed.

Most failures match a row here. Besides the three kinds, "Setting" is fixed by a
native-dom option, "Config" by correcting the configuration, and "Deviation" marks a
documented place where native-dom differs from Chromium on purpose; change the test for it
as the section says.

| The failure shows                                                                                                                             | Kind      | Section                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getComputedStyle()` reads `""`, or `isVisible()` is false, for a component mounted without attaching it                                      | Chromium  | [detached computed style](migration.md#fix-detached-computed-style)                                                                                                   |
| `toHaveStyle()` expected `calc()`, `rem`, `var()` or a color name, and received a computed value (`px`, `rgb()`)                              | Chromium  | [resolved computed style](migration.md#fix-resolved-computed-style)                                                                                                   |
| A snapshot differs only in inline styles: shorthands, `0px`, `rgb()`, simplified `calc()`, `overflow-wrap`                                    | Chromium  | [CSS serialization](migration.md#fix-chromium-css-serialization-in-snapshots)                                                                                         |
| A snapshot differs only in `&lt;` and `&gt;` inside attribute values                                                                          | Chromium  | [attribute escaping](migration.md#fix-attribute-escaping-in-snapshots)                                                                                                |
| A test needs real sizes, positions, `elementFromPoint()` or scrolling, and reads zeros or `null`                                              | Setting   | [layout is off by default](migration.md#fix-layout-is-off-by-default): turn layout on for those files                                                                 |
| With layout on: `scrollTop` stays 0, an event at `(0, 0)` misses, a geometry mock meets real sizes                                            | Chromium  | [tests calibrated to zero geometry](migration.md#fix-tests-calibrated-to-zero-geometry)                                                                               |
| A scroll lock adds no padding; `documentElement.clientWidth` isn't 0                                                                          | Chromium  | [the viewport has a width](migration.md#fix-the-viewport-has-a-width)                                                                                                 |
| A test assigns `innerWidth` to reach a breakpoint, and media queries don't change                                                             | Chromium  | [assigning innerWidth](migration.md#fix-assigning-innerwidth-doesnt-resize)                                                                                           |
| A library takes its real-browser path: MUI's "anchorEl prop provided to the component is invalid", browser-only tests run                     | Chromium  | [libraries that take native-dom for a browser](migration.md#fix-libraries-that-take-native-dom-for-a-browser)                                                         |
| A React state update outside `act()` from a `ResizeObserver`; an `IntersectionObserver` target never intersects                               | Chromium  | [observers deliver](migration.md#fix-resizeobserver-and-intersectionobserver-deliver)                                                                                 |
| An expected `arialabel` attribute is `aria-label`                                                                                             | Chromium  | [ARIA reflection](migration.md#fix-aria-reflection)                                                                                                                   |
| Code takes its Web Animations path; a test expected `element.animate` to be `undefined`                                                       | Chromium  | [Element.animate exists](migration.md#fix-elementanimate-exists)                                                                                                      |
| A copy helper or editor calls `document.execCommand()` and gets a different result                                                            | Chromium  | [document.execCommand exists](migration.md#fix-documentexeccommand-exists)                                                                                            |
| `window.event` is defined (from happy-dom)                                                                                                    | Chromium  | [window.event](migration.md#fix-windowevent)                                                                                                                          |
| `TypeError: Cannot redefine property: location`, or `vi.stubGlobal("location", …)`, `vi.spyOn(location, …)` or `delete window.location` fails | Chromium  | [location can't be replaced](migration.md#fix-windowlocation-cant-be-replaced); Jest: [under Jest](migration.md#fix-location-cant-be-replaced-under-jest-or-register) |
| `validationMessage` text differs                                                                                                              | Chromium  | [validation messages](migration.md#fix-validation-messages)                                                                                                           |
| `:invalid`, `:in-range` or `:disabled` match differently; a selector the old environment rejected is accepted                                 | Chromium  | [form pseudo-classes](migration.md#fix-form-pseudo-classes-and-constraints)                                                                                           |
| A Vue `<Transition>` hasn't finished after a test awaits two animation frames                                                                 | Chromium  | [two animation frames](migration.md#fix-tests-that-wait-two-animation-frames-for-a-transition)                                                                        |
| `event.timeStamp` doesn't follow fake timers                                                                                                  | Chromium  | [event timeStamp](migration.md#fix-event-timestamp-under-fake-timers)                                                                                                 |
| An error thrown in a listener, timer or frame callback fails the run                                                                          | Chromium  | [uncaught errors](migration.md#fix-uncaught-errors-fail-the-test)                                                                                                     |
| `document.activeElement` didn't change after `focus()` on a hidden element                                                                    | Chromium  | [focus on hidden elements](migration.md#fix-focus-on-hidden-elements)                                                                                                 |
| A test expects a numeric timer id (`typeof id === "number"`, a map keyed by it)                                                               | Deviation | [timer handles](migration.md#fix-timer-handles-are-node-timeout-objects): native-dom returns Node's `Timeout`, as Vitest's jsdom environment does                     |
| A `getBoundingClientRect` mock built with `{ ...rect }` returns `undefined` fields                                                            | Chromium  | [DOMRect in mocks](migration.md#fix-domrect-in-mocks)                                                                                                                 |
| `window.happyDOM` is undefined; a library takes its non-happy-dom path                                                                        | Chromium  | [no window.happyDOM](migration.md#fix-no-windowhappydom)                                                                                                              |
| Accessible names lose a space (`Open3`), or role queries find other elements than under happy-dom                                             | Chromium  | [Chromium behavior happy-dom lacks](migration.md#fix-chromium-behavior-happy-dom-lacks)                                                                               |
| Browser mode: an action throws `TimeoutError`                                                                                                 | Chromium  | [actions that time out](migration.md#fix-actions-that-time-out)                                                                                                       |
| Browser mode: a test passes only at another viewport size                                                                                     | Chromium  | [the viewport is `browser.viewport`](migration.md#fix-the-viewport-is-browserviewport)                                                                                |
| `NeedsBrowserError: [native-dom] … needs a real browser`                                                                                      | Browser   | [needs a real browser](migration.md#fix-needs-a-real-browser)                                                                                                         |
| `NotSupportedError` from `location.reload()` or a `javascript:` URL; a test expects the next page after a navigation                          | Browser   | [Navigation](migration.md#navigation)                                                                                                                                 |
| `TypeError: … is not an option; did you mean …?`                                                                                              | Config    | [Options](migration.md#options) and [`docs/options.md`](options.md)                                                                                                   |

The library notes ([Ariakit](migration.md#ariakit), [MUI](migration.md#mui),
[Mantine](migration.md#mantine), [Vuetify](migration.md#vuetify-browser-mode),
[Nuxt UI](migration.md#nuxt-ui) and others) say which of these each library's suite hits.

When no row fits, check the test against Chromium itself: run the file in Vitest browser
mode on Playwright's Chromium, with the second project of
[Fix: split by file name](migration.md#fix-split-by-file-name). A jsdom or happy-dom
suite needs the provider and a browser first:
`pnpm add -D @vitest/browser-playwright playwright`, then
`pnpm exec playwright install chromium`. If it fails there the same way, it is
Chromium behavior: change the test to what Chromium gives. If it passes in Chromium and
fails on native-dom, it is a native-dom gap, or a test that needs a real browser. A test
that uses Node-only APIs (`fs`, `vi.mock` of Node modules) can't run in browser mode;
reduce the case to the DOM calls instead. Don't classify from jsdom's or happy-dom's
answer: they are what's being migrated away from.

Two things native-dom allows that Chromium doesn't, so tests written for jsdom keep
working: assigning `navigator` attributes
([Assigning navigator properties](migration.md#assigning-navigator-properties)) and, in
the test environments, assigning a few read-only members such as `document.fonts`
([Assigning read-only members in tests](migration.md#assigning-read-only-members-in-tests)).
Don't count failures around those as Chromium behavior.

## Change the test

- Change the expectation to what Chromium gives, keeping what the test checks. For a
  computed style, compare Chromium's computed value or read the inline style when the test
  is about what the component wrote.
- Update snapshots with `pnpm exec vitest run -u` (Jest: `-u`), then read the diff: every
  change should be one of the kinds in
  [CSS serialization](migration.md#fix-chromium-css-serialization-in-snapshots) or
  [attribute escaping](migration.md#fix-attribute-escaping-in-snapshots). A change of
  another kind is a failure to classify, not a snapshot to accept.
- Turn layout on (`environmentOptions.nativeDom.layout: true`, or Jest's
  `testEnvironmentOptions.nativeDom.layout`) where tests need geometry. If that breaks
  tests calibrated to jsdom's zero geometry, give the geometry tests their own project
  with layout on rather than turning it on everywhere.
- Rerun the whole suite at the end and compare with `before.json` again. Report the counts:
  tests passing before and after, and each test still failing with its kind and section.

## Report a native-dom gap

Reduce the failure to a test that needs nothing but native-dom, and give the value
Chromium returns:

```ts
// gap.test.ts, run with environment: "native-dom"
import { expect, test } from "vitest";

test("…", () => {
  document.body.innerHTML = `<…>`;
  // Chromium 158 gives …
  expect(/* the call */).toBe(/* Chromium's value */);
});
```

Open an issue at <https://github.com/Dunqing/native-dom/issues> with the test, the
versions (`pnpm list --depth Infinity @native-dom/runtime vitest`, `node --version`), whether layout was on,
and how you got Chromium's value (browser mode on Playwright's Chromium, or a page in
Chrome). Keep the original test unchanged and move its file to the old environment with a
docblock ([Fix: per-file environment](migration.md#fix-per-file-environment)), or for
browser mode to a Chromium project, with a comment that links the issue.

## What not to do

- Don't hide a gap. No setup-file stubs, polyfills or prototype patches that make
  native-dom answer as jsdom or happy-dom did, no `skip` or `todo` without a classified
  reason, and no loosened assertions (`toBeTruthy()` for a value, a wider regex) to get a
  test to pass.
- Don't bring the old environment's behavior back: don't define `window.happyDOM`, and
  don't load `scripts/happy-dom-upstream-compat.mjs`, which is only for running happy-dom's
  own test suite.
- Don't add compatibility code for Vitest 3 or 4, or pin an older native-dom to keep an
  old behavior.
- Don't edit native-dom's files in `node_modules` or patch them with `patch-package`.
- Don't set native-dom's developer-only variables ([`docs/options.md`](options.md#developer-only)),
  such as `NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT`.
- Don't turn on `nativeDom({ reuseWorkers: true })` or `isolate: false` while migrating.
  They are speed settings that can leak state between files; consider them once the suite
  passes, and keep them only if the suite passes the same tests over six or more runs
  ([Speed settings](migration.md#speed-settings)).

## After the suite passes

- Report the wall time before and after next to the pass counts. If native-dom is slower,
  follow [If the suite is slower](migration.md#if-the-suite-is-slower); change speed
  settings only where pass counts stay the same.
- [Speed settings](migration.md#speed-settings): the `nativeDom()` plugin, reused workers
  and their `isolatedFiles`.
- [Tests that stay on a real browser](migration.md#tests-that-stay-on-a-real-browser):
  one config with a native-dom project and a Chromium project.
- Every option and environment variable: [`docs/options.md`](options.md).
