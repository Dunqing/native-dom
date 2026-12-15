# @native-dom/bench

Benchmark and compatibility harnesses for `native-dom`, private to the workspace. It compares `native-dom` with `happy-dom` and `jsdom`, runs selected compatibility checks, and drives real-world Vitest and Jest suites. Its Vitest suite covers happy-dom compatibility checks split by area, React Testing Library and Testing Library DOM smoke tests, and compatibility manifest checks.

Published results are in [`docs/benchmarks.md`](../../docs/benchmarks.md), and how to find what moved a suite's time or memory is in [`docs/diagnostics.md`](../../docs/diagnostics.md).

## Commands

```sh
pnpm --filter @native-dom/bench test
pnpm --filter @native-dom/bench typecheck
pnpm --filter @native-dom/bench bench
pnpm --filter @native-dom/bench bench:json
pnpm --filter @native-dom/bench bench:history
pnpm --filter @native-dom/bench bench:codspeed
pnpm --filter @native-dom/bench bench:codspeed:release
pnpm --filter @native-dom/bench bench:real:list
pnpm --filter @native-dom/bench bench:real
pnpm --filter @native-dom/bench bench:real:extended
pnpm --filter @native-dom/bench bench:real:raw
pnpm --filter @native-dom/bench bench:real:install
pnpm --filter @native-dom/bench bench:real:setup
pnpm --filter @native-dom/bench bench:real:guard -- --report /tmp/native-dom-realworld.json
```

`bench`, `bench:json`, `bench:history` and `bench:codspeed:release` rebuild the native core in release mode first. `bench:real` and `bench:real:extended` rebuild the release binding, `@native-dom/runtime` and `@native-dom/vitest` and install them with `bench:real:install`, so a run never times stale `dist` artifacts. `bench:real:raw` skips that rebuild, for harness-only iteration. `pnpm -w check` and `pnpm -w test` leave a debug binding behind, so rebuild with `pnpm --filter @native-dom/native-core build:native` and reinstall before timing.

## Web Platform Tests

`pnpm --filter @native-dom/bench wpt` runs the WPT selection in `tests/compat/wpt/manifest.json` (see [its README](../../tests/compat/wpt/README.md)). Run `pnpm -w build` and rebuild the release binding first. The manifest classifies failures, and each file's subtests are checked by name against `tests/compat/wpt/pass-counts.json`. A recorded passing subtest that fails, a recorded subtest that no longer runs, and a file with no record are unexpected even when the failure is classified, and any unexpected failure makes the run exit non-zero. Add `--update-pass-counts` to a run, or to `--reclassify=<raw report>`, to record more passing subtests. A record that loses a subtest also needs `--allow-pass-drops`.

## Microbenchmarks

`src/microbench.ts` measures parse, serialize, selector, append, `innerHTML`, `textContent`, delegated events and React table render scenarios against `happy-dom` and `jsdom` where applicable. `bench:json` prints JSON for automation, and `bench:history` appends a record under `benchmarks/history`.

## CodSpeed

`src/native-dom.codspeed.bench.ts` holds native-dom-only Vitest benchmarks of DOM hot paths that are stable in CI, from parsing and selectors to `insertAdjacentHTML` and delegated events. Run it locally with `bench:codspeed`. The `codspeed.yml` workflow, switched off for now, builds the native core and runs this suite through `CodSpeedHQ/action`.

## Real-World Harness

`src/realworld.ts` (suite catalog in `src/realworld-suites.ts`) expects external repositories under `/tmp/native-dom-realworld`. Override that root with:

```sh
NATIVE_DOM_REALWORLD_ROOT=/path/to/repos pnpm --filter @native-dom/bench bench:real
```

### Setting up the suites

The suites run in checkouts pinned by full commit in [`benchmarks/realworld-repos.json`](../../benchmarks/realworld-repos.json). `bench:real:setup` clones each under the root and runs its setup script, `benchmarks/realworld-setup/<dir>.sh`, with `bash -euo pipefail` and `ROOT` and `DEPS` set. Git-hosted dependencies listed as a checkout's `deps` are cloned under `$NATIVE_DOM_REALWORLD_ROOT/deps` first. A checkout whose pin and script are unchanged since its last successful setup is skipped. `--force` sets it up again, and `--list` lists the checkouts.

```sh
pnpm --filter @native-dom/bench bench:real:setup                     # every checkout
pnpm --filter @native-dom/bench bench:real:setup tanstack-query mui  # some
```

A run warns when a checkout is not at its pin, and the JSON report records each suite's checkout and commit under `checkouts`. To bump a pin, change the commit in `realworld-repos.json`, run `bench:real:setup` for it, and update the suite's known failures. `bench:real:list` lists the tracked suites.

### DOM environments

`--dom` takes a comma-separated list of `native-dom`, `happy-dom` and `jsdom`; `--compare` runs all three. A suite runs only the environments it defines commands for. jsdom runs use Vitest's built-in `jsdom` environment with the suite's own jsdom. The comparison table shows each environment's median wall time with its min-max spread, and the happy/native and jsdom/native ratios.

`--dom` also takes `turbo-dom`, a third-party DOM ([@miaskiewicz/turbo-dom](https://www.npmjs.com/package/@miaskiewicz/turbo-dom)) that `--compare` leaves out and the workspace does not install. Install it in a separate directory with `npm install --ignore-scripts` and set `NATIVE_DOM_REALWORLD_TURBO_DOM` to its package directory. It fails tests the known failures don't list, so pass `--skip-tests=<file>`, a JSON object of suite name to full test names that every environment skips for that run.

Warmup runs come first, then the measured runs alternate between environments, rotating the order each round, so changes in machine load spread across all of them.

A run of one environment checks correctness: it stops at the first failing run, and so at the first failing suite. A run of several environments, such as `--compare`, keeps going: an environment whose run fails drops out of the rest of that suite's timed runs, while the others and the later suites still run. With `--own-cost` it still gets its profiled runs when it failed only on tests (see [Own cost](#own-cost)). The run still exits non-zero, the JSON report marks the failing environment's summaries (under `summaries` and `ownCost.suites`) with `"failing": true`, and its numbers count toward no ratio, budget or guard check.

### Installed native-dom

The harness times native-dom installed from packed packages, as users get it. `bench:real:install` packs `@native-dom/native-core`, `@native-dom/runtime`, `@native-dom/vitest` and `@native-dom/jest-environment`, installs them with npm into `$NATIVE_DOM_REALWORLD_ROOT/.native-dom-install`, and copies in the binding. The reason: Vitest's module runner leaves only modules under `node_modules` to Node, so a runtime loaded from the workspace is transformed by Vite in every worker (about 7% wall time on `tldraw-editor`). Each suite gets its own copy under `.native-dom-install/suites/<suite>/node_modules`, hard links to the install plus a link to the suite's own `vitest`, without which forked workers fail to load the environment.

```sh
pnpm --filter @native-dom/bench bench:real:install                                  # this workspace, built
pnpm --filter @native-dom/bench bench:real:install -- --native-dom=/path/to/checkout # another built checkout
pnpm --filter @native-dom/bench bench:real:install -- --pack=/tmp/nd-packed          # pack a checkout, don't install
pnpm --filter @native-dom/bench bench:real:install -- --tarballs=/tmp/nd-packed      # install what --pack wrote
```

The install records its source, commit, whether the checkout was dirty, and the hashes of the installed files in `.native-dom-install/native-dom-source.json`. The harness refuses a stale install: files changed since the install, or, for an install from a checkout, JavaScript or a release binding there that differs from the installed copy. JSON reports record the commit under `nativeBinding.commit`.

### Release binding check

Before timing native-dom, the harness loads `@native-dom/native-core` as the installed runtime does and checks the `.node` file for Cargo's debug profile, by looking for overflow-check panic messages. Size is no guide (about 19 MB release, 25 MB debug). Debug timings can be 30% slower on real suites and reverse a comparison, so the harness refuses a debug binding unless given `--allow-debug-binding`. JSON reports record the binding under `nativeBinding`, and `bench:real:guard` fails reports that timed a debug build.

### Known failures

A suite lists `knownFailures` by full test name with a reason, and the harness skips them with `--testNamePattern` in every environment, so all environments run the same tests. Any other failure fails the run. Remove an entry once the test passes everywhere. Names join describe blocks and the test title with `" > "`, as Vitest 5 matches them.

- `excludedFiles` leaves whole test files out, for files that pin their own environment in a docblock.
- `"doms": ["happy-dom"]` on an entry or group makes it a failure of those environments only. It applies only to runs that include one of them, and then in every environment of the run, so the default native-dom-only run still runs the tests only happy-dom fails.
- Suites with many failures keep them in `benchmarks/realworld-known-failures/<suite>.json`, grouped by reason.
- `"runInPlace": true` on a group runs its tests and accepts their failures, for tests whose failure moves to the next test when one is skipped. They are listed in `acceptedFailures` and printed as `accepted=`; `failedTests` and `failed=` name only unexpected failures.
- `patterns` in place of `tests` are regular expressions that must match a whole name, for shared tests whose names would exceed the command-line length limit.
- `bindingFeatures`, such as `["layout"]`, applies an entry only when the run has all of those features, and `withoutBindingFeatures` only when it lacks one. Every binding built from this tree has `layout` and `stylo`, so in practice this means whether the run lays windows out. Layout is off by default; `--layout` passes `NATIVE_DOM_LAYOUT=1` and is refused on a binding without the layout feature (built before `2bac56b`).

A failing run prints every failing test and writes its whole output to `tmp/realworld/<suite>-<dom>-<run>.log`.

### Phase timings

The harness records Vitest duration fields and `NATIVE_DOM_VITEST_PROFILE` setup timings when the environment emits them. Each Vitest command also gets `src/realworld-phase-reporter.ts`, which prints absolute per-phase times, since Vitest 5 shows only percentages.

Each run sets `NATIVE_DOM_REALWORLD_DOM` and `NATIVE_DOM_REALWORLD_ENVIRONMENT` (the environment module path, the installed copy for native-dom, or `jsdom`). Where a suite's config sets environments that `--environment` does not override, such as per-project environments, the suite runs a `vitest.native-dom.config.ts` from `benchmarks/realworld-configs/<suite>/` that reads it; the harness copies those configs in before each suite. A happy-dom or jsdom run that sets up native-dom, or a passing native-dom run that sets it up in no file, fails instead of being reported under the wrong environment.

### API usage

`src/realworld-usage-hook.mjs` counts the DOM, CSSOM and HTML members a suite calls on native-dom, to find which gaps the suites depend on. It is off unless preloaded:

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=ariakit --dom=native-dom --runs=1 --warmup=0 \
  --env=NODE_OPTIONS=--import=$PWD/packages/bench/src/realworld-usage-hook.mjs \
  --env=NATIVE_DOM_USAGE_DIR=/tmp/usage/ariakit
```

`src/realworld-usage-shim.mjs` wraps every method and accessor on the runtime's prototypes with a counter. Each worker writes `usage-<pid>-<thread>.json` to `NATIVE_DOM_USAGE_DIR`: calls per member, the number of windows that used it, exceptions thrown, and the arguments of a few members (selectors, event types, tag names, style properties). With `NATIVE_DOM_USAGE_CHROMIUM` naming a JSON list of Chromium's interfaces and members, it also counts lookups of members Chromium has and native-dom lacks, without changing feature detection. The wrappers slow the suite down, so don't time a usage run.

### Browser-mode suites

`bench:browser` runs projects' own Vitest browser-mode tests on native-dom, through `@native-dom/vitest/browser` as installed by `bench:real:install`, or on Chromium through each project's own browser project (`--mode=native-dom,chromium`). It reports pass counts and wall time; check the results for test failures even if the command succeeds. Results are in [`docs/benchmarks.md`](../../docs/benchmarks.md).

| Project         | Repository and commit            | Runs                                                     |
| --------------- | -------------------------------- | -------------------------------------------------------- |
| `vuetify`       | vuetifyjs/vuetify `9a5ca3b9`     | the `browser` project of `packages/vuetify`, on Vitest 5 |
| `bits-ui`       | huntabyte/bits-ui `951affd8`     | the `browser` project of `tests`, without retries        |
| `umbraco-ui`    | umbraco/Umbraco.UI `7aa90326`    | the root browser tests (Lit)                             |
| `bootstrap`     | twbs/bootstrap `ace67b72`        | `js/tests`, without `collapse.spec.js`                   |
| `preact`        | preactjs/preact `05d9e9bf`       | the `1 (chromium)` project                               |
| `vueuse`        | vueuse/vueuse `6680e578`         | the `browser (chromium)` project, in its own checkout    |
| `base-ui-solid` | ZerNico/base-ui-solid `7110af2c` | the `base-ui-solid` and `@base-ui-solid/utils` projects  |

```sh
pnpm --filter @native-dom/bench bench:real:setup vuetify bits-ui umbraco-ui bootstrap preact vueuse-browser base-ui-solid
pnpm --filter @native-dom/native-core build:native
pnpm -r --filter @native-dom/runtime --filter @native-dom/vitest build
pnpm --filter @native-dom/bench bench:real:install
pnpm --filter @native-dom/bench bench:browser -- --project=preact,vueuse --mode=native-dom,chromium
```

Browser mode turns layout on itself. The install and binding pass the same checks as `bench:real`'s, and the JSON's `nativeBinding` has the same fields. The native-dom configs in `benchmarks/browser-mode-configs/<project>/` are copied into the checkout before its runs. In Chromium mode each project's Playwright needs its own headless shell revision; `--playwright-browsers=/opt/pw-browsers` links every expected revision to the newest headless shell there, as in a cloud container. Run logs are in `tmp/browser-mode/`. Vuetify's setup script moves it from Vitest 4.1 to 5.1.2, and its custom commands need the in-process versions in `vuetify-commands.ts`, or every test is skipped.

#### Comparing native thread limits

If a CI runner is short on memory, try limiting the Rayon and Tokio thread pools of Vite's Rolldown binding. Start with both variables unset, and compare on the same machine:

```sh
pnpm --filter @native-dom/bench bench:browser -- --project=preact --mode=native-dom \
  --memory --json=preact-default.json
pnpm --filter @native-dom/bench bench:browser -- --project=preact --mode=native-dom \
  --memory --env=RAYON_NUM_THREADS=1 --env=TOKIO_WORKER_THREADS=1 --json=preact-limited.json
```

Each `--env=KEY=VALUE` applies to the runner and its descendants; `bench:real` and `bench:real:raw` take it too. On Linux, `--memory` turns on the [peak memory sampler](#peak-memory). Compare `peakPssMB` and `wallMs` over several alternating runs with the same workers and caches, after checking that the tests passed. The report records the thread settings in `threadEnv`, and the shard merger rejects reports whose settings differ.

When wiring up another project:

- `nativeDomBrowser()` replaces a project's own `test.environment` unless it names native-dom's, so a config that sets `jsdom` still runs on native-dom. Check that one test sees Chromium's `navigator.userAgent`.
- Keep the project's `browser` block in the config the plugin sees: the plugin turns it off itself, and Solid's Vite plugin defaults the environment to jsdom when `browser.enabled` is missing.
- A testing library imported as an external CommonJS package loads its own copy of the framework through Node. base-ui-solid needs `@solidjs/testing-library` in `server.deps.inline`, or its components get no delegated events.
- A custom command that starts a Vite server in the worker needs Node's timers: the window timers return integer ids, which have no `unref()`.
- A file whose tests never finish takes the whole run with it. Bootstrap's `collapse.spec.js` overflows the stack on native-dom, so the harness leaves it out in both modes.

### Own cost

native-dom's real-world comparisons are on its own cost, not wall time, because Vitest's module loading takes most of the workers' CPU under every DOM and caps the wall-time ratio. A DOM library's own cost is Vitest's environment setup time plus the on-CPU time the library spends itself, both summed over workers. Test and app callbacks that the library runs from timers, microtasks and event dispatch count for their own code.

Every run reports `environmentMs`, the sum of Vitest's per-file `environmentLoad`, printed as "env med". `--own-cost` adds the CPU part: after each suite's timed runs, the harness runs it once more per environment (`--own-cost-runs=N` for more) with `--cpu-prof` and `src/realworld-cpu-prof-exit.cjs` preloaded, which makes each worker write its profile on Vitest's SIGTERM and holds back the SIGKILL that follows until it is written. `src/realworld-own-cost.ts` reads the profiles of the processes that ran test files, fails the run if a marked worker wrote none, and sums per environment:

- `workerCpuMs`: every sample except `(idle)`.
- `domCpuMs`: samples whose nearest JavaScript frame is the DOM library's, outside environment setup (already in `environmentMs`). Native code and Node builtins count for the JavaScript frame that called them. Setup is told apart by time: from the worker's start, or a sample under `setupBaseEnvironment` or `loadEnvironment`, until the first sample under the test runner. The library is the environment's package and the closure of its `dependencies`.
- `domSelfCpuMs`: the part of `domCpuMs` in the library's own JavaScript frames.
- `domStackCpuMs` (JSON only): samples with a library frame anywhere on the stack. It also charges listeners and callbacks the library runs, so it is for reference.
- `environmentSetupCpuMs` and `domInEnvironmentSetupCpuMs`: all samples, and library samples, before the runner starts, for reference.

Own cost is the median `environmentMs` of the timed runs plus the median `domCpuMs` of the profiled runs, which don't count toward wall times. Profiles are deleted after reading unless `--keep-profiles` keeps them under `tmp/realworld/cpu-prof/`. The JSON report puts the profiled runs and summaries under `ownCost`.

Jest reports no environment time, so for Jest suites samples with a frame of the environment package (`@native-dom/jest-environment`, `@happy-dom/jest-environment`, `jest-environment-jsdom`) on the stack go to `environmentCpuMs`, which stands in for `environmentMs`. Jest's own packages count for Jest. Jest workers are profiled through the inspector by `src/realworld-jest-cpu-prof.cjs`, in chunks every 20 s (`NATIVE_DOM_CPU_PROF_ROTATE_MS`), because Node loses a `--cpu-prof` profile past about 100 MB. The preload also defers jest-worker's SIGKILL by 30 s so recycled workers keep their profiles. `--jest-shards=N` splits each profiled Jest run into N consecutive `--shard` runs, so each worker profiles fewer files.

Tests that fail only under the profiler are a warning, listed in `failedTests`. A profiled run that crashes or loses a worker's profile is reported with `"failed": true`, marks its environment's own cost failing, and ends that environment's profiled runs. An environment whose timed run crashed, ran the wrong environment or timed out gets no profiled runs.

`bench:real:guard` prints an own-cost table with the happy/native and jsdom/native ratios and the gap to the aspirational `ownCostTarget.minHappyNativeRatio` (4x) in `realworld-baselines.json`. It does not fail on that target; the wall budgets are the regression gate.

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=tanstack-solid-query --compare --runs=3 --warmup=1 --own-cost --json=/tmp/realworld.json
pnpm bench:real:guard -- --report /tmp/realworld.json --suite tanstack-solid-query
```

### Library suites

Set up a suite with `bench:real:setup <checkout>`. Each is installed with its own lockfile and `--ignore-scripts`. tldraw, MUI, Lexical, VueUse, Ariakit, Mantine, React Hook Form, Radix UI, TipTap and Svelte are in the extended tier.

| Suite                                          | Checkout          | Repository and commit                      | Runs                                                            | Environments          |
| ---------------------------------------------- | ----------------- | ------------------------------------------ | --------------------------------------------------------------- | --------------------- |
| `tldraw-editor`, `tldraw-ui`                   | `tldraw`          | tldraw `9a831f6d`                          | `packages/editor`; `packages/tldraw` scoped to `src/test/ui`    | all three             |
| `nuxt-ui`                                      | `nuxt-ui`         | nuxt/ui `657697d`                          | the `vue` project (happy-dom upstream)                          | native-dom, happy-dom |
| `tanstack-react-query`, `tanstack-solid-query` | `tanstack-query`  | TanStack/query `635aad6`                   | typecheck off                                                   | all three             |
| `element-plus`                                 | `element-plus`    | element-plus/element-plus `d97102f4`       | Vitest 5, jsdom upstream                                        | all three             |
| `reka-ui-core`                                 | `reka-ui`         | unovue/reka-ui `0f0dfe60`                  | `packages/core`, Vitest 5, jsdom upstream                       | all three             |
| `mui-material`                                 | `mui`             | mui/material-ui `a26374c0`                 | `packages/mui-material`, with `TZ=UTC`                          | all three             |
| `lexical`                                      | `lexical`         | facebook/lexical `b753a6ad`                | the `unit` project, through a config                            | all three             |
| `vueuse`                                       | `vueuse`          | vueuse/vueuse `6680e578`                   | the `unit` project, through a config                            | all three             |
| `ariakit`                                      | `ariakit`         | ariakit/ariakit `5ad09adb`                 | the `dom`, `react` and `solid` projects, through a config       | native-dom, happy-dom |
| `mantine`                                      | `mantine`         | mantinedev/mantine `49e2bcbf`              | every Jest 30 test                                              | all three             |
| `react-hook-form`                              | `react-hook-form` | react-hook-form/react-hook-form `6d23cafa` | the `Web` Jest 30.4 project (`TEST_ENV=web`)                    | all three             |
| `radix-ui`                                     | `radix-ui`        | radix-ui/primitives `0c576f6a`             | the `unit` project, through a config, Vitest 4.1 moved to 5.1.2 | all three             |
| `tiptap`                                       | `tiptap`          | ueberdosis/tiptap `9d52ccb7`               | the package tests, on the Vitest 5.0.5 that vite-plus bundles   | all three             |
| `svelte`                                       | `svelte`          | sveltejs/svelte `a096d546`                 | its own tests through a config, Vitest 4.1 moved to 5.1.2       | all three             |

Known failures are grouped by reason in `benchmarks/realworld-known-failures/<suite>.json`: Chromium-correct, needs layout, test or environment issue, or native-dom bug, with happy-dom's and jsdom's own failures scoped by `doms`. Suite quirks a contributor runs into:

- tldraw uses jsdom upstream; the harness overrides it with `--environment`. Four `tldraw-ui` files assign `navigator.clipboard`, a getter-only property on happy-dom, so runs that include happy-dom leave them out.
- `nuxt-ui`'s snapshots were recorded under happy-dom. The [known failures](../../benchmarks/realworld-known-failures/nuxt-ui.json) include differences confirmed in the same Vue renders in Chromium. A `style` attribute that a CSSOM write creates joins the element's attribute list only when something reads it, so attributes set after that write can come before it. Assigning `hidden = "until-found"` preserves the keyword on collapsed regions.
- `element-plus` excludes the select and autocomplete files, which pin happy-dom in a docblock, and, in runs with happy-dom, the avatar and image files.
- `lexical` leaves out `packages/lexical-y` (jsdom docblocks) and `packages/lexical-devtools` (needs a postinstall tsconfig) in its config, since Vitest's `--exclude` does not reach projects. `LexicalElementNode.test.tsx` crashes happy-dom's worker on Node 22, so runs with happy-dom exclude it.
- `ariakit`, `tiptap`, `directus` and `element-web` run happy-dom with the suite's own happy-dom 21 (`ownHappyDom`). Ariakit has no jsdom command, since 196 tests rely on happy-dom. TipTap's setup adds its bundled Vitest and jsdom 27.4 at the root.
- Jest suites (`runner: "jest"`) use `@native-dom/jest-environment` from the install, the suite's `jest-environment-jsdom`, and `@happy-dom/jest-environment`, which `bench:real:install` installs into `$NATIVE_DOM_REALWORLD_ROOT/.happy-dom-jest-install`. Jest joins test names with spaces, `excludedFiles` become `--testPathIgnorePatterns`, and the env columns are empty, so use `--own-cost` (see [Own cost](#own-cost)). `react-hook-form` hoists Jest's packages and runs jsdom through its own `jest-fixed-jsdom`.
- `radix-ui` leaves out the `rsc` project, which runs in node.
- `svelte`'s setup turns its jsdom docblocks into a `// native-dom-realworld: dom` marker that the config reads; the compiler and parser suites stay on node. The config leaves out `runtime-xhtml` and `runtime-browser`.

### Applications

The `apps` tier holds large open-source applications. They run only when named with `--suite` or selected with `--apps`, so `bench:real`, `--extended` and `--ecosystem` don't select them. The harness clones them at test time; nothing is vendored.

| Suite         | Repository and commit             | License                             | Runs                                  | Runner, setup                                              | Environments      |
| ------------- | --------------------------------- | ----------------------------------- | ------------------------------------- | ---------------------------------------------------------- | ----------------- |
| `gitbutler`   | gitbutlerapp/gitbutler `996a89a6` | FSL-1.1-MIT                         | `apps/desktop` (Svelte 5)             | Vitest 3.2 moved to 5.1.2; jsdom upstream; Node 24.23      | all three         |
| `directus`    | directus/directus `d1ce52c6`      | MSCL-1.0-GPL                        | `app` (Vue 3)                         | Vitest 4.1 moved to 5.1.2; happy-dom 21 upstream           | all three         |
| `mattermost`  | mattermost/mattermost `6ef31b4b`  | Apache-2.0 (`webapp/`)              | `webapp/channels` (React 19)          | Jest 30.5; jsdom upstream                                  | native-dom, jsdom |
| `n8n`         | n8n-io/n8n `0aa1436b`             | Sustainable Use License             | `packages/frontend/editor-ui` (Vue 3) | Vitest 5.0.1; jsdom upstream                               | all three         |
| `element-web` | element-hq/element-web `2673d3f7` | AGPL-3.0 or GPL-3.0 (or commercial) | `apps/web` unit tests (React 19)      | Vitest 5.1.2; happy-dom 21 upstream                        | all three         |
| `chatwoot`    | chatwoot/chatwoot `829c3ab2`      | MIT (outside `enterprise/`)         | `app/javascript` (Vue 3)              | Vitest 3.0 moved to 5.1.2, Vite 6.4 to 7.3; jsdom upstream | all three         |

```sh
pnpm --filter @native-dom/bench bench:real:setup gitbutler directus mattermost n8n element-web chatwoot
```

Setup notes:

- `gitbutler` and `directus` move Vitest to 5.1.2 in their catalogs and build the workspace packages the app imports. GitButler's pnpm downloads Node 24.23; Directus turns `engine-strict` off.
- `n8n` and `element-web` have git-hosted dependencies whose `codeload.github.com` tarballs a cloud proxy can refuse, so `realworld-repos.json` lists each as a dep and the setup script points it at the clone (`file:`). n8n installs only the editor and the packages it imports.
- `mattermost` installs with npm 11.6.2 and runs its postinstall. It has no happy-dom command (`@happy-dom/jest-environment` fails 896 of its 1371 files), its profiled runs take 10 to 13 minutes per environment, and its native-dom workers peak at about 8.6 GB of PSS, so give it a 16 GB machine.
- `element-web` uses the same docblock marker as `svelte`, and `chatwoot` runs with `TZ=UTC` on Vite 7.3.3.

Each app's known failures are in `benchmarks/realworld-known-failures/<suite>.json`, checked against Playwright's Chromium 158. Apache Superset's frontend (`8a993124`) is not wired up: its Jest workers grow to 4-6 GB under jsdom too and were killed in a 16 GB container, so it would need sharding or `--workerIdleMemoryLimit`, plus a wrapper for its jsdom subclass.

### JSON reports

`--json=<path>` writes the report to that file, resolved against the directory the command started in. Bare `--json` prints it on stdout, but under `pnpm --filter` pnpm's banner makes a redirected file invalid JSON, so use `--json=<path>`. The report holds each run (`results`), per-suite summaries, the binding, the checkouts and `runnerArgs`.

### Runner arguments

`--runner-arg=<argument>` passes one extra argument to Vitest or Jest in every run of the invocation. Repeat it for several, as in `--runner-arg=--maxWorkers=2 --runner-arg=--logHeapUsage`. The report records them under `runnerArgs`.

`--pool=<threads|forks|vmThreads|vmForks>` sets Vitest's pool for every side. On a vm pool, native-dom runs in realm mode (`docs/design/realm-mode.md`), and happy-dom and jsdom copy in the Node globals the vm context lacks through `src/vm-pool-globals.ts`. A realm comparison's sides are `--dom=native-dom`, `--dom=native-dom --pool=vmThreads`, `--dom=happy-dom --pool=vmThreads` and `--dom=jsdom --pool=vmThreads`.

### Eligibility sweep

`pnpm --filter @native-dom/bench bench:real:sweep [--suite=a,b] [--sides=native-dom,realm,happy-dom-vm,jsdom-vm] [--out=<dir>]` runs each Vitest suite with happy-dom and jsdom commands once per side and writes `<out>/sweep.json` (default `tmp/sweep`) and a pass/fail table. A suite is eligible for a four-side comparison when every side passes with the same total and skipped counts. It reports no timing, and Jest suites are out of scope.

### Shards

`--shard=i/n` runs the i-th of n parts of each suite's test files through the runner's own `--shard`, so a large suite can run in n parallel jobs; `bench:browser` takes it too. With `--jest-shards=k`, shard i's profiled Jest run covers parts (i - 1) * k + 1 to i * k of n * k.

`bench:real:merge -- shard-1.json ... shard-n.json --json=merged.json` combines the reports: test counts and failures summed, peak memory the largest shard's. It refuses a missing or repeated shard. A merged wall time is a sum, not the time of a run, so the guard checks sharded or merged reports only with `--memory-only`.

### Paired timing

`bench:real:paired` times two native-dom installs against each other on one machine, for suites short enough to run several times in a CI job:

```sh
NATIVE_DOM_REALWORLD_INSTALL=/tmp/base-install pnpm --filter @native-dom/bench bench:real:install -- --tarballs=<base tarballs>
NATIVE_DOM_REALWORLD_INSTALL=/tmp/head-install pnpm --filter @native-dom/bench bench:real:install -- --tarballs=<head tarballs>
pnpm --filter @native-dom/bench bench:real:paired -- --suite=tanstack-react-query,vueuse --base=/tmp/base-install --head=/tmp/head-install --rounds=5 --json=/tmp/paired.json
```

`NATIVE_DOM_REALWORLD_INSTALL` replaces `$NATIVE_DOM_REALWORLD_ROOT/.native-dom-install`, so two installs share one set of checkouts. After one warmup round, each round runs base, head and head again (the A/A control) in a rotating order, each install with its own module cache. A suite is flagged, and the command exits 1, when its median head/base ratio is past `--threshold` percent (default 10), further from 1 than any round's A/A ratio, and on the same side of 1 in every round. [Regression checks](../../CONTRIBUTING.md#regression-checks) gives the thresholds the nightly runs use.

### Peak memory

Each run records `peakPssMB`, the largest PSS summed over its process tree, and `peakProcessPssMB`, the largest PSS of one process, printed as `peakPss=` and `peakProcPss=`. A separate sampler (`src/realworld-pss-sampler.mjs`) reads `/proc/<pid>/smaps_rollup` of the harness's descendants every 500 ms (`pssIntervalMs`), so shorter peaks can be missed. Off Linux the fields are absent.

`anonHugePagesAtPeakPssMB` (`anonHugeAtPeak=`) sums `AnonHugePages` in the sample with the highest tree PSS, which can explain why runs with similar heaps peak differently. Shared huge pages may count more than once, so never add it to or subtract it from PSS.

### Regression guard

Check JSON output with the root guard before treating a result as a regression:

```sh
pnpm --filter @native-dom/bench bench:real:raw -- --suite=nuxt-ui,tanstack-react-query --compare --runs=3 --warmup=1 --json=/tmp/native-dom-realworld.json
pnpm bench:real:guard -- --report /tmp/native-dom-realworld.json
```

Budgets are in [`../../benchmarks/realworld-baselines.json`](../../benchmarks/realworld-baselines.json), broad enough for local machine variance and narrow enough to catch obvious regressions. Each suite has `maxNativeWallMedianMs`, and optionally `minHappyNativeRatio` and `minJsdomNativeRatio`; the `baseline*WallMedianMs` fields record the medians the budgets came from. The guard prints peak PSS per environment and fails on memory only where a budget sets `maxNativePeakPssMB`, against native-dom's median. `--memory-only` checks only failing runs and peak memory, as the nightly CI run does.

### Shared baselines

Performance work compares a change against the main commit it starts from. Each measured main commit gets one baseline file, `<main-sha>.json`, kept with its raw reports outside this repository. A change based on a recorded commit times only its own side, interleaved with one round of the baseline side to confirm the machine matches. A number counts as that commit's only if the runtime, native-core and harness it ran are that commit's; a suite measured elsewhere goes under `reused` with its commit, or is left out.

The file holds the commit, date, machine, Node version, binding, and per-suite medians with an A/A control for own cost, browser mode and peak PSS. Compare only numbers from one machine: another container of the same kind can run 10% faster.

## Pitfalls

WPT and happy-dom upstream:

- The WPT runner needs `pnpm -w build` first. Without `dist`, every worker crashes, yet the run exits 0 and reports "0/N pass, 0 unexpected".
- Rebuild the release binding before WPT: the debug binding `pnpm -w test` leaves behind aborts on duplicate adopted sheets.
- The WPT runner takes options only as `--opt=value`; pass folders as `--folders=a,b`, using the manifest's folder names. Its `--report` is joined to `packages/bench`, even when absolute.
- Edit `tests/compat/wpt/pass-counts.json` with Node, not Python: it holds lone surrogates, which Python's `json` breaks.
- A killed or traced WPT run can leave a stopped `git sparse-checkout` holding `.cache/wpt/.git/index.lock`: kill the orphaned git process before removing the lock.
- The happy-dom upstream comparison needs a real copy of its `.cache` in each worktree; a symlinked `.cache` breaks it.

Real-world harness and timing:

- Behind a proxy that blocks codeload.github.com tarballs, lockfiles that pull git tarballs (n8n, Element Web) can't install as is. Clone the repository at the lockfile's pin and point the harness copy at it with a `file:` spec.
- Don't run a full real-world or browser-mode suite while the gate runs: the CPU contention makes timing-sensitive tests flake. Run them one after the other.
- A fresh container has no real-world suites: set them up with `bench:real:setup` and run `bench:real` once. It skips a missing suite ("skip <suite>: missing") and still exits 0, so check the log.
- A single-DOM `bench:real` run stops at the first failing suite, so when several may fail, run them one at a time. A run with more than one DOM (`--compare`, `--dom=a,b`) keeps going past a failing DOM and still exits 1 (see [DOM environments](#dom-environments)).
- `bench:real:install` wipes the per-suite install copies (`.native-dom-install/suites/<suite>`), so an ad-hoc Vitest run against one needs a harness run of that suite first.
- A pnpm Jest suite needs its Jest packages hoisted (`publicHoistPattern` `*jest*` in its setup), or the harness can't find `jest-environment-node` or the `@jest/*` peers.
- vite-plus bundles its own Vitest (5.0.5 in TipTap's pin): a setup that runs such a project on plain Vitest adds that version at the root so `pnpm exec vitest` finds it.
- `bench:real` refuses an install that differs from the checkout it was installed from, so the parent side of an A/B needs its own git worktree (built packages, copied binding). Install it with `bench:real:install -- --native-dom=<worktree>`, or pack it once with `--pack=<dir>` and install with `--tarballs=<dir>`.
- Each side of an A/B runs its own commit's harness, and since `ac2e89b` a run without happy-dom also runs the tests only happy-dom's known failures skip. Compare the test counts (the "N known failures" line) before bisecting the runtime.
- Two installs of one build can differ by tens of MB of peak PSS (38 MB on VueUse): add a second A/A install before you call a memory gap of that size real. Runs of one install vary too, by hundreds of MB on Vuetify browser mode and Directus. The first run in a fresh real-world root is about 30% higher, so discard it.
- When timing a commit from before the Stylo-only switch (`411344f`), strip the `bindingFeatures: ["stylo"]` tag from known failures on that side. Its binding has no `stylo` feature, so those entries aren't skipped and the two sides run different tests.
- Real-world suites installed with pnpm 11 keep their packages in its global virtual store, so editing an installed file in place (a Vitest patch) changes it for every install sharing the inode: write a new file and rename it over the original.
