# Set up or migrate to native-dom

- [Set up a new project](#set-up-a-new-project) and verify it with one test.
- [Migrate an existing suite](#migrate-an-existing-suite): full runs before and after, one in realm mode, and reruns of the files that fail.

Check `node --version` and the [platform requirements](getting-started.md#requirements). Use the project's package manager in the package that owns the tests. The examples use pnpm. With npm, use `npm install -D` and `npx`. With Yarn, use `yarn add -D` and `yarn`.

## Set up a new project

Use the plain environment for DOM tests, and browser mode for tests that use `page`, locators or `userEvent` from `vitest/browser`. For geometry alone, [enable layout](getting-started.md#layout).

| Tests                      | Install in a new project                                                          | Configure                                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Vitest DOM                 | `pnpm add -D vitest@5 @native-dom/vitest vitest-environment-native-dom`           | [`vitest.config.mjs`](getting-started.md#vitest) with `export default { test: { environment: "native-dom" } }`                   |
| Jest DOM                   | `pnpm add -D jest@30 @native-dom/jest-environment`                                | [`jest.config.cjs`](getting-started.md#jest) with `module.exports = { testEnvironment: "@native-dom/jest-environment" }`         |
| Vitest browser API in Node | `pnpm add -D vitest@5 @native-dom/vitest @vitest/browser-playwright@5 playwright` | Save the [browser project config](getting-started.md#vitest-browser-mode) as `vitest.config.mts`. No browser download is needed. |

Add `nativeDomBrowser()` only to the project that uses the browser API. Keep what is [unsupported by design](compatibility.md#unsupported-by-design) on [Chromium](migration.md#tests-that-stay-on-a-real-browser).

### Verify the setup

Save this as `dom.test.js`. For Jest, omit the import.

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

Run `pnpm exec vitest run dom.test.js` or `pnpm exec jest dom.test.js` and expect one passing test. If none is found, check the include patterns.

## Migrate an existing suite

1. [Scope the migration](#scope-the-migration) to one project and read how CI runs it.
2. [Record the baseline](#record-the-baseline): one full run on the current environment.
3. [Install and switch](#install-and-switch) the environment. Keep the pool, worker count and other settings.
4. [Compare the runs](#compare-the-runs): one full run on native-dom, compared test by test with the baseline.
5. [Classify each failure](#classify-each-failure) by its source, found in Chromium, then [change the test](#change-the-test) or [report a gap](#report-a-native-dom-gap). Rerun only the files you changed.
6. Run the full suite once more and compare it with the baseline.
7. [Try realm mode](#try-realm-mode): one full run with the `nativeDom()` plugin.
8. [Report](#report-the-result) the result.

[Compare pools](#compare-vitest-worker-pools) only if the user asks about speed or memory. Never skip, loosen or stub a test to pass ([What not to do](#what-not-to-do)).

### Scope the migration

Only Vitest 5 and Jest 30 are supported; keep a runner upgrade separate. Copy the CI test command's working directory, environment variables and options. Find projects and per-file overrides:

```sh
git grep -nE "vitest|jest|environment|testEnvironment|browser|projects" -- "*vitest.config.*" "*vite.config.*" "*jest.config.*" "*package.json"
git grep -lE "@(vitest|jest)-environment" -- "*.js" "*.ts" "*.jsx" "*.tsx" "*.mjs" "*.cjs" "*.mts" "*.cts"
```

In Bash or Zsh, set the config and project once (`vitest_args=()` for the defaults) and stay in that shell.

```sh
vitest_args=(--config test/vitest.config.ts --project=app)
pnpm exec vitest list "${vitest_args[@]}" --filesOnly
```

For browser mode, note each instance's setup files and viewport and [move them to the project](migration.md#from-vitest-browser-mode) when switching. Change docblocks only in the selected project's files: in [LobeHub](https://github.com/lobehub/lobehub/tree/dd830b2f84bfb6230fff2ba239359c4c618414fc), 16 files with a happy-dom docblock belonged to other projects.

### Record the baseline

[`compare-runs.mjs`](../scripts/compare-runs.mjs) needs only Node. `run` appends `--outputFile` and saves the log, exit code and wall time even when the runner writes no JSON. Keep `.native-dom/` out of commits. In a monorepo, `cr run <name> --cwd <dir> -- <command>` runs the command in a package directory; the files stay in `.native-dom/` under the current directory.

```sh
mkdir -p .native-dom
curl -fsSL https://raw.githubusercontent.com/Dunqing/native-dom/main/scripts/compare-runs.mjs -o .native-dom/compare-runs.mjs
cr() { node .native-dom/compare-runs.mjs "$@"; }
cr run before -- pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json
# Jest: cr run before -- pnpm exec jest --json
```

Browser mode records the baseline on Chromium. Check `.native-dom/before.log` for startup errors and the expected test count. To rerun the baseline later, restore the original config and docblocks.

### Install and switch

[Install the packages for the existing runner](../README.md#install) and note their versions.

- Vitest: set `test.environment` to `"native-dom"` in the selected project, and update its jsdom and happy-dom docblocks.
- Jest: `testEnvironment: "@native-dom/jest-environment"`, with options under `testEnvironmentOptions.nativeDom`.
- Browser mode: add `nativeDomBrowser()` from `@native-dom/vitest/browser` to the project's `plugins`. Keep Node-only files in another project.

Plain `environment: "native-dom"` keeps the original pool; [realm mode](#try-realm-mode) comes after a clean run. A browser project has no Node pool, so set `pool: "forks"` for the first run.

### Compare the runs

```sh
cr run after -- pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json
cr compare before after
```

It checks exit codes and unhandled errors as well as test statuses, and exits 1 on any of:

- **FAIL**, **SKIP**: more failures or skips (including pending and todo) for a test.
- **MISSING**: fewer occurrences, or a file that ran no tests (a worker that failed to start, a collection error, a filter).
- **NEW**, **RENAMED?**: new titles, paired with lost ones when a file has both.
- **SUITE**: files that failed with no failed test, such as a failing `beforeAll` or a load error, grouped by error.
- **UNHANDLED**: more [unhandled errors](migration.md#uncaught-errors-fail-the-test), read from Vitest's default English summary.

Lines are grouped under their file, and titles that differ only in `it.each` formatting count as the same test. Also read the log for retries and teardown errors.

### Trace a failure

Rerun the file, then its first failing test:

```sh
pnpm exec vitest run "${vitest_args[@]}" src/upload.test.ts -t 'uploads a GIF'
# Jest: pnpm exec jest --runTestsByPath src/upload.test.ts -t 'uploads a GIF'
```

Check whether later failures reproduce alone: one test that times out can fail the rest of its file.

## Classify each failure

Check configuration and layout first, and the pool and isolation for a failure that appears only when files run together. Then look up the failure's area in the [coverage table](compatibility.md#coverage) and put it in one kind:

1. **Chromium behavior.** The old environment did something Chromium doesn't, and the test relied on it. Fix the test. Replacing `window.location` is a common case.
2. **Needs a real browser.** Anything in [unsupported by design](compatibility.md#unsupported-by-design). Move the file to a [Chromium project](migration.md#split-by-file-name) or keep its old environment.
3. **native-dom gap.** native-dom differs from Chromium or throws where Chromium works, in an area the table marks Chromium or partial, or a [known gap](compatibility.md#known-gaps). [Report it](#report-a-native-dom-gap) and keep the file on its old environment.

Kinds 1 and 2 are not native-dom gaps: don't report them as bugs. Count failures from the test-by-test `cr compare`, each test with its kind, not by subtracting one run's failure total from another's.

[Classify a failure](migration.md#classify-a-failure) maps common messages to their kind and fix. Before a failure goes in the report, find its source:

1. Reduce it to a minimal test, with Node-only APIs cut down to the DOM calls.
2. Run that test in Chromium, with the second project of [Split by file name](migration.md#split-by-file-name) (`pnpm add -D @vitest/browser-playwright@5 playwright`, `pnpm exec playwright install chromium`) or a Playwright script. Failing there the same way means Chromium behavior; passing means a gap or a real-browser test. "Not run in Chromium" is not a classification.
3. Name the source: the test relied on another DOM's behavior, native-dom differs from Chromium, Node or V8, Vitest or a library (such as fake-indexeddb), the project's setup, or a flaky test (rerun the file and give the failure rate, such as 5 of 41 runs).

Don't classify from jsdom's or happy-dom's answer, or from reading source code: run what you read.

### Change the test

- Change the expectation to what Chromium gives, keeping what the test checks.
- Update only the affected snapshots (`pnpm exec vitest run "${vitest_args[@]}" <file> -u` or `pnpm exec jest --runTestsByPath <file> -u`) and read the diff. Accept only [CSS serialization](migration.md#chromium-css-serialization-in-snapshots) and [attribute escaping](migration.md#attribute-escaping-in-snapshots) changes without investigating them.
- Turn layout on (`environmentOptions.nativeDom.layout: true`, or Jest's `testEnvironmentOptions.nativeDom.layout`) where tests need geometry. If that breaks tests calibrated to zero geometry, give the geometry tests their own project.

After each round, rerun only the changed and failing files against the baseline:

```sh
cr run fix1 -- pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json src/a.test.ts src/b.test.ts
cr compare before fix1 --partial
```

### Try realm mode

Run the full suite once more as `final` and `cr compare before final`. Once it is clean, add `nativeDom()` from `@native-dom/vitest/config` to the project's `plugins`, keep `environment: "native-dom"` and set no `pool`. Run once more:

```sh
cr run realm -- pnpm exec vitest run "${vitest_args[@]}" --reporter=default --reporter=json
cr compare final realm
```

Keep realm mode if the outcomes match. Otherwise restore the original pool, and list the differing tests and every `NATIVE_DOM_REALM_*` warning in the report for the user to decide. Realm-specific causes are in [realm mode](migration.md#realm-mode) and [test files that fail to load](diagnostics.md#test-files-that-fail-to-load-in-realm-mode).

Skip this step for:

- Jest, which has no realm mode.
- Browser projects: keep `pool: "forks"` and [compare pools](#compare-vitest-worker-pools) if the user asks.
- A project that sets `pool`, `isolate` or `poolOptions` on purpose (check its comment or `git log -S isolate`).
- Node 24 before 24.22.0, whose realm workers can crash ([requirements](getting-started.md#requirements)).

A project that already sets `pool: realmPool()` and `environment` still needs `nativeDom()` in its `plugins`, or `isolate: false`: without either, Vitest's default `isolate: true` starts a new process for every file ([`NATIVE_DOM_REALM_PLUGIN`](diagnostics.md#realmpool-without-a-plugin)). Add the plugin unless the project sets `isolate` on purpose.

### Report the result

Report the versions, the pool, wall times (`.native-dom/*.time`), passes, failures and skips before and after. List each unresolved failure with its kind, its source and the evidence: the minimal test, Chromium's result, the run count. Account for every MISSING test and unhandled error. Include `NATIVE_DOM_REALM_LEAK` and `NATIVE_DOM_REALM_LEFTOVER` warnings; they don't fail tests ([realms that stay alive](diagnostics.md#realms-that-stay-alive)).

Make a speed or memory claim only from [paired alternating runs](#compare-vitest-worker-pools) ([if the suite is slower](migration.md#if-the-suite-is-slower)). Label what you couldn't check as unverified, with what you tried.

## Report a native-dom gap

Reduce the failure to a native-dom-only test with Chromium's value:

```ts
// gap.test.ts, run with environment: "native-dom"
import { expect, test } from "vitest";

test("…", () => {
  document.body.innerHTML = `<…>`;
  // Chromium 158 gives …
  expect(/* the call */).toBe(/* Chromium's value */);
});
```

Prepare a [bug report](https://github.com/Dunqing/native-dom/issues) with the test, the versions (`pnpm list --depth Infinity @native-dom/runtime vitest`, `node --version`), whether layout was on, and how you got Chromium's value. Publish it only with permission. Meanwhile run the file in its [old environment](migration.md#per-file-environment).

## What not to do

- No stubs, polyfills or patches that answer as jsdom or happy-dom did, no `skip` or `todo` without a classified reason, no loosened assertions.
- Don't report a `TypeError` from assigning a [read-only member](migration.md#assigning-read-only-members-in-tests), such as `visualViewport.width`, as a gap: Chromium throws too.
- No `window.happyDOM`, and no `scripts/happy-dom-upstream-compat.mjs` (for happy-dom's own suite only).
- No code for Vitest 3 or 4, older native-dom pins, edits in `node_modules` or [developer-only variables](options.md#developer-only).
- No `isolate: false` on forks or threads to imitate realm mode: it [shares the window and modules](migration.md#reused-workers).

## Diagnose failures during teardown

`window is not defined` or `Vite module runner has been closed` after passing assertions means a dynamic import outlived the file. If `await vi.dynamicImportSettled()` after the triggering action removes it, make the component or test await that work instead of adding a global wait.

## Compare Vitest worker pools

Only when the user asks about speed or memory, after a clean compatibility check, and not for Jest. Otherwise keep the pool the project or plugin selects.

Set the pool explicitly, since an inherited `pool: "threads"` or `"forks"` overrides the plugin's default. Browser projects import `realmPool` from [`@native-dom/vitest/browser`](../packages/vitest/README.md#managed-forks).

```ts
import { nativeDom, realmPool } from "@native-dom/vitest/config";

const app = {
  plugins: [nativeDom()],
  test: { name: "app", environment: "native-dom", pool: realmPool() }
};
```

Keep `nativeDom()` next to `realmPool()`, or set `isolate: false`: without either, Vitest's default `isolate: true` starts a process per file. Check for `--pool` overrides and `isolate: true`, which does the same. Run one warm-up pair, then one or two timed pairs in alternating order:

```sh
pool_run() { cr run "$1" -- pnpm exec vitest run "${vitest_args[@]}" --maxWorkers=4 \
  --fsModuleCachePath=".native-dom/cache-${1%-*}" --reporter=default --reporter=json "${@:2}"; }
pool_run threads-warm --pool=threads && pool_run realm-warm
cr compare threads-warm realm-warm
pool_run realm-1 && pool_run threads-1 --pool=threads
```

Compare `.native-dom/*.time` only between clean runs with the same outcomes, and call a difference under 7% a tie ([noise](diagnostics.md#telling-a-change-from-noise)). If CI memory is a limit, measure [peak memory](diagnostics.md#peak-memory) for both. Keep `realmPool()` only for a clear speedup with identical outcomes, and report both pools, worker count and wall times.
