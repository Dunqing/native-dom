# Set up or migrate to native-dom

- [Set up a new project](#set-up-a-new-project) and verify it with one test.
- [Migrate an existing suite](#migrate-an-existing-suite) and check compatibility. For Vitest, [compare worker pools](#compare-vitest-worker-pools) before choosing the final configuration.

Check `node --version` and the [platform requirements](getting-started.md#requirements). Use the project's package manager in the package that owns the tests. The examples use pnpm. With npm, use `npm install -D` and `npx`. With Yarn, use `yarn add -D` and `yarn`.

## Set up a new project

If the project has no `package.json`, initialize it with the chosen package manager first. Start with the plain Vitest environment for ordinary DOM tests. Choose browser mode for tests that use `page`, locators or `userEvent` from `vitest/browser`. For geometry alone, [enable layout](getting-started.md#layout) in the plain environment.

| Tests                      | Install in a new project                                                          | Configure                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Vitest DOM                 | `pnpm add -D vitest@5 @native-dom/vitest vitest-environment-native-dom`           | [`vitest.config.mjs`](getting-started.md#vitest) with `export default { test: { environment: "native-dom" } }`                   |
| Jest DOM                   | `pnpm add -D jest@30 @native-dom/jest-environment`                                | [`jest.config.cjs`](getting-started.md#jest) with `module.exports = { testEnvironment: "@native-dom/jest-environment" }`         |
| Vitest browser API in Node | `pnpm add -D vitest@5 @native-dom/vitest @vitest/browser-playwright@5 playwright` | Save the [browser project config](getting-started.md#vitest-browser-mode) as `vitest.config.mts`. No browser download is needed. |

Only add `nativeDomBrowser()` to the project that uses the browser API. It sets `browser.enabled` to false itself, runs the whole project on native-dom's environment and adds its own setup files, so every file in that project gets the browser API. Keep [screenshots and other rendering tests](migration.md#tests-that-stay-on-a-real-browser) on Chromium.

### Verify the setup

Save this as `dom.test.js`. For Jest, omit the import and use its globals.

```js
import { expect, test } from "vitest";

test("resolves a CSS length", () => {
  const button = document.createElement("button");
  button.style.width = "calc(100px - 16px)";
  document.body.append(button);
  try {
    expect(getComputedStyle(button).width).toBe("84px");
  } finally {
    button.remove();
  }
});
```

Run `pnpm exec vitest run dom.test.js` or `pnpm exec jest dom.test.js`. Expect one passing test. The computed width works with layout off. If the runner finds no tests, check the project's include patterns and run the file in the intended project.

## Migrate an existing suite

First change the DOM and keep the project's worker settings. To try one Vitest file first, use the [per-file environment comment](getting-started.md#vitest).

Check `pnpm exec vitest --version` or `pnpm exec jest --version`. Only Vitest 5 and Jest 30 are supported. Keep any runner upgrade separate from the migration. Preserve unrelated work in the checkout.

Read the package's test script and CI setup first. Keep the working directory, environment variables and CLI options, including `--config`. Generate any assets the tests need, such as translations. Check inline projects in `test.projects`, the `jest` key in `package.json` and per-file overrides.

```sh
git grep -nE "vitest|jest|environment|testEnvironment|browser|projects" -- "*vitest.config.*" "*vite.config.*" "*jest.config.*" "*package.json"
git grep -lE "@(vitest|jest)-environment" -- "*.js" "*.ts" "*.jsx" "*.tsx" "*.mjs" "*.cjs" "*.mts" "*.cts"
```

### Scope the migration to one project

In Bash or Zsh, set the config path and project name once for all Vitest commands. Omit unused options or set `vitest_args=()` for the defaults. Stay in the same shell and compare one project at a time.

```sh
vitest_args=(--config test/vitest.config.ts --project=app)
pnpm exec vitest list "${vitest_args[@]}" --filesOnly
```

For browser mode, record each instance separately. Check its project name, file list, setup files and viewport. [Move instance settings to the project](migration.md#from-vitest-browser-mode) when switching, and update `--project` if the name changes.

Only change docblocks in the selected files. In [LobeHub](https://github.com/lobehub/lobehub/tree/dd830b2f84bfb6230fff2ba239359c4c618414fc), 482 app files selected happy-dom in a docblock and another 97 selected Node, while 16 files that selected happy-dom belonged to other projects.

### Record the baseline

Run the suite on its current environment first. For browser mode, use the project's existing Chromium setup. Keep the same projects, filters, worker count and isolation for both runs.

Keep both reporters. Vitest prints unhandled errors in the console and writes test results to JSON. The helper saves the log and exit code even if the runner fails before writing JSON. Use fresh report names and keep `.native-dom/` out of commits.

```sh
mkdir -p .native-dom
record_run() (
  run=$1
  shift
  code=0
  "$@" --outputFile="$PWD/.native-dom/$run.json" >".native-dom/$run.log" 2>&1 || code=$?
  echo "$code" >".native-dom/$run.exit"
  return "$code"
)

record_run before pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json
# Jest: record_run before pnpm exec jest --json
```

Check `.native-dom/before.log` for startup errors and confirm the JSON contains the expected tests before switching.

### Install and switch

[Install the native-dom packages for the existing runner](../README.md#install). Keep the runner version and other settings unchanged. Record the installed versions in your report.

- Vitest: set `test.environment` to `"native-dom"` in the selected project. If it inherits a shared default, override it in that project. Update matching jsdom and happy-dom docblocks in the selected files. Check which other projects use a file before changing its docblock.
- Jest: `testEnvironment: "@native-dom/jest-environment"`, and its options under `testEnvironmentOptions.nativeDom`.
- Browser mode: add `nativeDomBrowser()` from `@native-dom/vitest/browser` to the selected project's `plugins`. Keep Node-only files in a project without the plugin. Browser projects ignore environment docblocks.

Plain `environment: "native-dom"` preserves Vitest's pool. Both plugins select [realm mode](getting-started.md#realm-mode) when the project sets no pool. For a project coming from Chromium without a Node pool, use `pool: "forks"` for the first native-dom run. Keep `nativeDomBrowser()` enabled for both native-dom runs.

### Compare the runs

```sh
record_run after pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json
# Jest: record_run after pnpm exec jest --json
```

Matching JSON alone can hide a failed run. Every test in a file can pass while Vitest still exits with an unhandled rejection. The helper checks exit codes and the console summary separately from file and test statuses. It counts repeated test names within each file.

```sh
compare_runs() {
  node --input-type=module - "$@" <<'NODE'
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

function read(run) {
  const readFile = ext => readFileSync(`.native-dom/${run}.${ext}`, "utf8");
  const exit = readFile("exit").trim();
  const errors = readFile("log").match(/Vitest caught \d+ unhandled errors?/g) ?? [];
  console.log(run, "exit", exit, ...errors);
  const report = JSON.parse(readFile("json"));
  const tests = new Map();
  const files = new Map();
  let total = 0;
  for (const file of report.testResults) {
    files.set(file.name, file.status);
    total += file.assertionResults.length;
    if (file.status === "failed" && !file.assertionResults.some(t => t.status === "failed")) {
      console.log("SUITE", run, file.name, file.message?.trim().split("\n")[0] || `see ${run}.log`);
    }
    for (const test of file.assertionResults) {
      const key = `${file.name} > ${test.fullName}`;
      const counts = tests.get(key) ?? { total: 0, failed: 0, skipped: 0, statuses: {} };
      counts.total++;
      counts.statuses[test.status] = (counts.statuses[test.status] ?? 0) + 1;
      if (test.status === "failed") counts.failed++;
      if (["pending", "skipped", "todo", "disabled"].includes(test.status)) counts.skipped++;
      tests.set(key, counts);
    }
  }
  console.log(run, report.testResults.length, "files,", total, "tests");
  return { files, tests, clean: exit === "0" && report.success && !errors.length };
}

const before = read(process.argv[2]);
const after = read(process.argv[3]);
const same = isDeepStrictEqual(before.files, after.files) && isDeepStrictEqual(before.tests, after.tests);
console.log("JSON file and test statuses match:", same);
if (!before.clean || !after.clean || !same) console.log("Do not compare timings. Check both logs.");
const empty = { total: 0, failed: 0, skipped: 0 };
for (const key of new Set([...before.tests.keys(), ...after.tests.keys()])) {
  const old = before.tests.get(key) ?? empty;
  const now = after.tests.get(key) ?? empty;
  if (now.failed > old.failed) console.log("FAIL", old.failed, "->", now.failed, key);
  if (now.skipped > old.skipped) console.log("SKIP", old.skipped, "->", now.skipped, key);
  if (now.total < old.total) console.log("MISSING", old.total, "->", now.total, key);
}
NODE
}
compare_runs before after
```

- **FAIL** and **SKIP** mean more failures or skips, including pending and todo tests. Check the runner output for the assertion and error.
- **MISSING** means fewer occurrences. Check file moves, renamed tests, filters and collection errors before claiming the same coverage.
- **SUITE** flags a file that failed without a failed assertion. If the JSON message is empty, search for the file name in `.native-dom/after.log`. A failing `beforeAll` can leave every test in the file marked as skipped.

Read both logs for retries, [uncaught errors](migration.md#uncaught-errors-fail-the-test) and failures during teardown. The helper recognizes Vitest's default English summary. Other reporters may format errors differently.

### Trace the first failure

Rerun the file, then isolate its first failing test. Replace the path and name pattern with values from the log.

```sh
pnpm exec vitest run "${vitest_args[@]}" src/upload.test.ts
pnpm exec vitest run "${vitest_args[@]}" src/upload.test.ts -t 'uploads a GIF'
# Jest: pnpm exec jest --runTestsByPath src/upload.test.ts -t 'uploads a GIF'
```

Check whether later failures reproduce on their own. In LobeHub, one file upload test timed out, and the hooks that ran after it returned `null`. When the file's other 32 tests ran without the five GIF cases, 17 of its failures went away. Use filters for diagnosis only. Rerun the unfiltered project after fixing the cause.

## Classify each failure

Check configuration and layout first. For a failure that appears only when files run together, check the resolved pool and isolation settings. If a test fails in isolation too, compare the underlying DOM calls with Chromium before changing assertions.

1. **Chromium behavior.** The old environment did something Chromium doesn't, and the test relied on it. Fix the test, as the linked section says.
2. **Needs a real browser.** Pixels, exact font metrics, media playback, navigation between pages, service workers, and CDP beyond mouse, touch and garbage collection ([Tests that need a real browser](migration.md#tests-that-need-a-real-browser)). Move the file to a Chromium project ([Split by file name](migration.md#split-by-file-name)) or keep it on its old environment.
3. **native-dom gap.** native-dom gives a different answer than Chromium, or throws for something Chromium supports. Report it ([below](#report-a-native-dom-gap)) and keep the file on its old environment until it's fixed.

The table also identifies configuration errors, settings to try and deliberate deviations from Chromium. Follow the linked guidance for each.

| The failure shows                                                                                                                             | Kind      | Section                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getComputedStyle()` reads `""`, or `isVisible()` is false, for a component mounted without attaching it                                      | Chromium  | [detached computed style](migration.md#detached-computed-style)                                                                                               |
| `toHaveStyle()` expected `calc()`, `rem`, `var()` or a color name, and received a computed value (`px`, `rgb()`)                              | Chromium  | [resolved computed style](migration.md#resolved-computed-style)                                                                                               |
| A snapshot differs only in inline styles: shorthands, `0px`, `rgb()`, simplified `calc()`, `overflow-wrap`                                    | Chromium  | [CSS serialization](migration.md#chromium-css-serialization-in-snapshots)                                                                                     |
| A snapshot differs only in `&lt;` and `&gt;` inside attribute values                                                                          | Chromium  | [attribute escaping](migration.md#attribute-escaping-in-snapshots)                                                                                            |
| A test needs real sizes, positions, `elementFromPoint()` or scrolling, and reads zeros or `null`                                              | Setting   | [layout is off by default](migration.md#layout-is-off-by-default): turn layout on for those files                                                             |
| With layout on: `scrollTop` stays 0, an event at `(0, 0)` misses, a geometry mock meets real sizes                                            | Chromium  | [tests calibrated to zero geometry](migration.md#tests-calibrated-to-zero-geometry)                                                                           |
| A scroll lock adds no padding; `documentElement.clientWidth` isn't 0                                                                          | Chromium  | [the viewport has a width](migration.md#the-viewport-has-a-width)                                                                                             |
| A test assigns `innerWidth` to reach a breakpoint, and media queries don't change                                                             | Chromium  | [assigning innerWidth](migration.md#assigning-innerwidth-doesnt-resize)                                                                                       |
| A library takes its real-browser path: MUI's "anchorEl prop provided to the component is invalid", browser-only tests run                     | Chromium  | [libraries that take native-dom for a browser](migration.md#libraries-that-take-native-dom-for-a-browser)                                                     |
| A React state update outside `act()` from a `ResizeObserver`; an `IntersectionObserver` target never intersects                               | Chromium  | [observers deliver](migration.md#resizeobserver-and-intersectionobserver-deliver)                                                                             |
| An expected `arialabel` attribute is `aria-label`                                                                                             | Chromium  | [ARIA reflection](migration.md#aria-reflection)                                                                                                               |
| Code takes its Web Animations path; a test expected `element.animate` to be `undefined`                                                       | Chromium  | [Element.animate exists](migration.md#elementanimate-exists)                                                                                                  |
| A copy helper or editor calls `document.execCommand()` and gets a different result                                                            | Chromium  | [document.execCommand exists](migration.md#documentexeccommand-exists)                                                                                        |
| A copy helper calls `navigator.clipboard.write()`, so a spy on `writeText()` never fires                                                      | Chromium  | [ClipboardItem exists](migration.md#clipboarditem-exists)                                                                                                     |
| `IndexSizeError` from `input.size = 0`, or a `TypeError` from a setter such as `video.srcObject = {}`                                         | Chromium  | [setters that reject a value](migration.md#setters-that-reject-a-value-throw)                                                                                 |
| `window.event` is defined (from happy-dom)                                                                                                    | Chromium  | [window.event](migration.md#windowevent)                                                                                                                      |
| `TypeError: Cannot redefine property: location`, or `vi.stubGlobal("location", …)`, `vi.spyOn(location, …)` or `delete window.location` fails | Chromium  | [location can't be replaced](migration.md#windowlocation-cant-be-replaced); Jest: [under Jest](migration.md#location-cant-be-replaced-under-jest-or-register) |
| `validationMessage` text differs                                                                                                              | Chromium  | [validation messages](migration.md#validation-messages)                                                                                                       |
| `:invalid`, `:in-range` or `:disabled` match differently; a selector the old environment rejected is accepted                                 | Chromium  | [form pseudo-classes](migration.md#form-pseudo-classes-and-constraints)                                                                                       |
| A Vue `<Transition>` hasn't finished after a test awaits two animation frames                                                                 | Chromium  | [two animation frames](migration.md#tests-that-wait-two-animation-frames-for-a-transition)                                                                    |
| `event.timeStamp` doesn't follow fake timers                                                                                                  | Chromium  | [event timeStamp](migration.md#event-timestamp-under-fake-timers)                                                                                             |
| An error thrown in a listener, timer or frame callback fails the run                                                                          | Chromium  | [uncaught errors](migration.md#uncaught-errors-fail-the-test)                                                                                                 |
| `document.activeElement` didn't change after `focus()` on a hidden element                                                                    | Chromium  | [focus on hidden elements](migration.md#focus-on-hidden-elements)                                                                                             |
| A test expects a numeric timer id (`typeof id === "number"`, a map keyed by it)                                                               | Deviation | [timer handles](migration.md#timer-handles-are-node-timeout-objects): native-dom returns Node's `Timeout`, as Vitest's jsdom environment does                 |
| A `getBoundingClientRect` mock built with `{ ...rect }` returns `undefined` fields                                                            | Chromium  | [DOMRect in mocks](migration.md#domrect-in-mocks)                                                                                                             |
| `window.happyDOM` is undefined; a library takes its non-happy-dom path                                                                        | Chromium  | [no window.happyDOM](migration.md#no-windowhappydom)                                                                                                          |
| Accessible names lose a space (`Open3`), or role queries find other elements than under happy-dom                                             | Chromium  | [Chromium behavior happy-dom lacks](migration.md#chromium-behavior-happy-dom-lacks)                                                                           |
| Browser mode: an action throws `TimeoutError`                                                                                                 | Chromium  | [actions that time out](migration.md#actions-that-time-out)                                                                                                   |
| Browser mode: a test passes only at another viewport size                                                                                     | Chromium  | [the viewport is `browser.viewport`](migration.md#the-viewport-is-browserviewport)                                                                            |
| A global that a `<script src>` should define is missing, or a script's `load` never fires                                                     | Deviation | [external scripts aren't loaded](migration.md#external-scripts-arent-loaded): evaluate the script's source in the test                                        |
| A test waits indefinitely for an image's `load` or `error` event in plain Vitest or Jest                                                      | Deviation | [Image loading](design/image-loading.md) requires [browser mode](migration.md#use-the-browser-api-in-both-projects).                                          |
| `NeedsBrowserError: [native-dom] … needs a real browser`                                                                                      | Browser   | [needs a real browser](migration.md#tests-that-need-a-real-browser)                                                                                           |
| `NotSupportedError` from `location.reload()` or a `javascript:` URL; a test expects the next page after a navigation                          | Browser   | [Navigation](migration.md#navigation)                                                                                                                         |
| `TypeError: … is not an option; did you mean …?`                                                                                              | Config    | [Options](migration.md#options) and [`docs/options.md`](options.md)                                                                                           |

The library notes ([Ariakit](migration.md#ariakit), [MUI](migration.md#mui), [Mantine](migration.md#mantine), [Vuetify](migration.md#vuetify-browser-mode), [Nuxt UI](migration.md#nuxt-ui) and others) say which of these each library's suite hits.

When no row fits, check the test against Chromium itself: run the file in Vitest browser mode on Playwright's Chromium, with the second project of [Split by file name](migration.md#split-by-file-name). A jsdom or happy-dom suite needs the provider and a browser first: `pnpm add -D @vitest/browser-playwright@5 playwright`, then `pnpm exec playwright install chromium`. If the test fails there the same way, it is Chromium behavior: change the test to what Chromium gives. If it passes in Chromium and fails on native-dom, it is a native-dom gap or a test that needs a real browser. A test that uses Node-only APIs (`fs`, `vi.mock` of Node modules) can't run in browser mode, so reduce the case to the DOM calls instead. Don't classify from jsdom's or happy-dom's answer, since they are what you are migrating away from.

Two things native-dom allows that Chromium doesn't, so tests written for jsdom keep working: assigning `navigator` attributes ([Assigning navigator properties](migration.md#assigning-navigator-properties)) and, in the test environments, assigning a few read-only members such as `document.fonts` ([Assigning read-only members in tests](migration.md#assigning-read-only-members-in-tests)). Don't count failures around those as Chromium behavior.

## Change the test

- Change the expectation to what Chromium gives, keeping what the test checks. For a computed style, compare Chromium's computed value or read the inline style when the test is about what the component wrote.
- Update only the affected snapshots with `pnpm exec vitest run "${vitest_args[@]}" <file> -u` or `pnpm exec jest --runTestsByPath <file> -u`, then read the diff. Check each change against [CSS serialization](migration.md#chromium-css-serialization-in-snapshots) or [attribute escaping](migration.md#attribute-escaping-in-snapshots). Investigate other differences before accepting them.
- Turn layout on (`environmentOptions.nativeDom.layout: true`, or Jest's `testEnvironmentOptions.nativeDom.layout`) where tests need geometry. If that breaks tests calibrated to jsdom's zero geometry, give the geometry tests their own project with layout on rather than turning it on everywhere.
- Rerun the whole suite and compare with `before.json` again. Report wall time, passes, failures and skips before and after. Account for missing tests and unhandled errors, and link each unresolved failure to its migration guide section.
- For Vitest, continue with the [worker pool comparison](#compare-vitest-worker-pools). If the suite is still slower, check [where the time goes](migration.md#if-the-suite-is-slower).

## Report a native-dom gap

Reduce the failure to a test that needs nothing but native-dom, and give the value Chromium returns:

```ts
// gap.test.ts, run with environment: "native-dom"
import { expect, test } from "vitest";

test("…", () => {
  document.body.innerHTML = `<…>`;
  // Chromium 158 gives …
  expect(/* the call */).toBe(/* Chromium's value */);
});
```

Prepare a [bug report](https://github.com/Dunqing/native-dom/issues) with the test, the versions (`pnpm list --depth Infinity @native-dom/runtime vitest`, `node --version`), whether layout was on, and how you got Chromium's value (browser mode on Playwright's Chromium, or a page in Chrome). Only publish it with permission. Keep the assertion intact and run the file in its [old environment](migration.md#per-file-environment) or in a [Chromium project](migration.md#tests-that-stay-on-a-real-browser). Link the issue if one exists.

If `pnpm list` prints nothing, resolve the runtime from the installed environment package. For Jest, substitute `@native-dom/jest-environment` for `@native-dom/vitest`.

```sh
node -e 'const fromEnv = require("node:module").createRequire(require.resolve("@native-dom/vitest")); console.log(fromEnv("@native-dom/runtime/package.json").version)'
```

## What not to do

- Don't hide a gap. No setup-file stubs, polyfills or prototype patches that make native-dom answer as jsdom or happy-dom did, no `skip` or `todo` without a classified reason, and no loosened assertions (`toBeTruthy()` for a value, a wider regex) to get a test to pass.
- Don't bring the old environment's behavior back: don't define `window.happyDOM`, and don't load `scripts/happy-dom-upstream-compat.mjs`, which is only for running happy-dom's own test suite.
- Don't add compatibility code for Vitest 3 or 4, or pin an older native-dom to keep an old behavior.
- Don't edit native-dom's files in `node_modules` or patch them with `patch-package`.
- Don't set native-dom's developer-only variables ([`docs/options.md`](options.md#developer-only)), such as `NATIVE_DOM_VITEST_PROFILE`.
- Don't turn on `isolate: false` for ordinary forks or threads to simulate realm mode. That [shares the window and modules](migration.md#reused-workers) across files.

## Compare Vitest worker pools

Run this comparison after checking compatibility, even if native-dom already beats the old environment. Skip it for Jest. If failures remain, use the comparison to diagnose differences between pools. Wait for clean, equivalent runs before claiming a speedup.

### Try managed forks

For plain DOM tests, add `nativeDom()` if absent and set `test.pool` explicitly. An existing or inherited `pool: "threads"` or `"forks"` overrides the plugin default. Merge these fields into the selected project and preserve its other plugins and settings.

```ts
import { nativeDom, realmPool } from "@native-dom/vitest/config";

// The app entry in test.projects
const app = {
  plugins: [nativeDom()],
  test: { name: "app", environment: "native-dom", pool: realmPool() }
};
```

For a browser project, keep `nativeDomBrowser()` and import `realmPool` from [`@native-dom/vitest/browser`](../packages/vitest/README.md#managed-forks). If the project already uses managed forks, compare with isolated `forks`.

Check for `--pool` overrides and explicit `isolate: true`. The latter starts a new process per file even with `realmPool()`. If the suite requires process isolation, keep it and report why worker reuse was unsuitable.

### Measure the same work

Use the [recording helper](#record-the-baseline) and [comparison helper](#compare-the-runs) in the same shell. This example compares an app's original `threads` pool with managed forks. Substitute the project's original pool and worker count. The CLI overrides the configured pool for the control run only.

```sh
pool_run() (
  label=$1
  shift
  record_run "$label" time -p pnpm exec vitest run "${vitest_args[@]}" --maxWorkers=4 \
    --fsModuleCachePath=".native-dom/cache-${label%-*}" --reporter=default --reporter=json "$@"
)
pool_run original-warm --pool=threads
pool_run realm-warm
compare_runs original-warm realm-warm
```

To verify reuse, temporarily log `import.meta.url`, `process.pid` and `isMainThread` from `node:worker_threads` in more DOM files than there are workers. A reused fork reports the same PID for different files with `isMainThread` true. Threads share a PID even when isolated. Remove the logging before timing.

Discard the warmup timings. If both runs pass with the same outcomes, repeat the pair at least three times. Alternate which pool goes first and replace `warm` with the round number in each label. Keep the machine, build, files and cache settings fixed. The label prefix gives each pool its own module cache across rounds. Read elapsed seconds from `real` in each log. Measure [peak memory](diagnostics.md#peak-memory) across Vitest and all its workers with the same process-tree monitor or CI metric for both pools.

### Diagnose failures during teardown

If assertions pass but Vitest reports `window is not defined` or `Vite module runner has been closed`, rerun the file alone with each pool. A dynamic import may still be running when Vitest closes the file's environment. In a diagnostic copy, try `await vi.dynamicImportSettled()` after the action that starts the import. If the error disappears, find where the component or test should await the work. Avoid adding a global wait or suppressing rejections.

### Choose the pool

- Check each pair for identical files and test outcomes, including skips. Compare exit codes, retries and unhandled errors in the logs. If only managed forks fail, check [shared process state and cross-realm errors](getting-started.md#realm-mode).
- Keep `realmPool()` when clean runs have identical outcomes, the wall-time improvement exceeds [run-to-run variation](diagnostics.md#telling-a-change-from-noise) and peak memory fits the project's CI budget. Otherwise restore the original pool and remove any trial-only plugin changes.
- Report both pools, worker count, median wall time, peak memory and the reason for the choice. If memory data is unavailable, report that limitation and recommend a follow-up before changing the pool. For other bottlenecks see [Performance tuning](diagnostics.md#performance-tuning).
