# t829: a test file as a page load (template realm per worker)

## Answer

- **No-go for the template realm.** Sharing evaluated dependencies across a worker's realms breaks tests at the language level, and neither V8 nor Node can clone a context. P1 already meets the brief's stop rule: node_modules dependency evaluation plus setup files take 0.5-13.5% of realm worker CPU on the four suites, under 15% everywhere.
- **What a perfect template could save, at most.** Dependencies, setup files, Vitest's own in-realm runtime, native-dom's in-realm modules and `setupVM` together take 9-33% of worker CPU (table below). Nothing measured here can get at that share without breaking isolation.
- **P2 (share everything but evaluation) is mostly already in Vitest.** Vitest 5.0.0, 5.1.0 and 5.1.2, the versions these suites use, share each inlined module's compiled `vm.Script` across a worker's contexts and keep a V8 code cache for externals. The per-worker transformed-text map is the one piece left; it is open upstream as vitest-dev/vitest#12322 (`perf(vm): read each module file once per worker`, 60ac6f4), the same change as the prototype measured here. It cut Element Web's wall time by 9% (paired 0.918, 0.924 and 0.892 against A/A 1.016, 1.012 and 0.970, same tests, no peak-memory change). On the three browser projects it was within noise (0.99-1.00 against an A/A spread of 0.97-1.09).
- **P3(a) shared instances:** realm-bound free globals break 5 Preact tests (flaky), 103 VueUse tests and 8,211 base-ui-solid tests, and make 693 of Element Web's 697 files fail. **P3(b) startup snapshot:** blocked three ways on Node 22.23.5. **P3(c) context clone:** no such API exists in V8 or Node.
- **P4.** realmPool's context global is not the Window object. native-dom installs the window's members on a fresh `DONT_CONTEXTIFY` global, and `window`/`self`/`top`/`parent` return that global. The install costs about 1.3-1.5 ms per file, which caps the saving from making the window the global. It doesn't change instanceof across the Node boundary. Not worth it for speed.
- **Worth pursuing instead** (all in Vitest; estimates are wall time): the per-worker text map (-9% on Element Web; vitest-dev/vitest#12322) and t694's other loader fixes (worker-wide `require.resolve` cache, no `codeCache.store` on a cached script). The three together measured -2 to -7% on TanStack Query and Radix UI. Then an experiment: evaluate Vitest's realm-independent runtime (chai, expect, snapshot) once per worker. Its ceiling is 1.7-9.4% of worker CPU.

## Setup

- **Machine.** Claude Code cloud container: 4 CPUs, 15 GiB RAM, Node v22.23.5.
- **native-dom.** main `daf4918`, release binding built with `napi build --platform --release`: 19,298,200 bytes, md5 `13b87c7a4d6f504edda5a74557200161`. Release was confirmed because the binary lacks the overflow-check panic text ("attempt to add with overflow"); the harness's binding check passed. Installed with `bench:real:install --native-dom=<checkout>`.
- **Harness.** monitor-native-dom `b097b6d`, plus one local print of the Vitest command (not pushed). All sides run realmPool:
  - browser projects through `bench:browser --mode=native-dom --env=ND_COMPARE_POOL=realm --memory`, as the Benchmark workflow runs them;
  - Element Web through `bench:real:raw --dom=native-dom --env=ND_COMPARE_POOL=realm`.
- **Preact needs the realm switch.** Its config sets `pool: 'threads'`, so a plain `bench:browser` run of Preact is not realmPool: 105 workers, one per file.
- **Suites (Vitest version):**
  - Preact `05d9e9bf` (5.0.0), browser project;
  - VueUse `6680e578` (5.1.0), browser project;
  - base-ui-solid `7110af2c` (5.1.0), browser project;
  - Element Web `2673d3f7` (5.1.2), jsdom-style Node suite: 697 files.
- **Prototypes.** Local, env-gated patches to each suite's installed Vitest. Off by default, so one install serves every side (`scripts/`):
  - `patch-share-deps.py` (P3a, `T829_SHARE_DEPS=1`);
  - t694's `patch-vitest.py` (P2 text map, `T694_TEXT=1`; also `T694_RESOLVE`, `T694_STORE`);
  - `patch-worker-entry.sh` plus `fork-hook.cjs` (CPU profiles in 15 s chunks; the forks got the harness's `NODE_OPTIONS` without a `--require` passed through `--env`).
- **Rounds.** `scripts/rounds.sh`: sides base, share, aa (base again, the A/A control) and text, in a rotating order. 3 rounds for the browser projects. Element Web had 2 rounds of all four sides plus a third of text, base and aa. One extra shared run kept its Vitest log. One harness invocation per side and round. Raw logs and the per-round summary are in `data/rounds/`; `scripts/summarize.py` builds the tables.

## P1. Cost breakdown

### Wall time, Vitest's per-file phases

Medians of base and aa runs, as shares of the summed per-file durations. Vitest's "setup" covers the setup files and the in-realm runtime they pull in. "import" is the test file's graph, "transform" is waiting on module fetches, and "worker" is the file's start-up wait.

| Suite                       | Wall s (min-max) | Passed       | environment | transform | setup | import | tests | worker |
| --------------------------- | ---------------: | ------------ | ----------: | --------: | ----: | -----: | ----: | -----: |
| Preact                      |   4.8 (4.5-5.2)  | 1486/1497    |         13% |       12% |   17% |     5% |   23% |    32% |
| VueUse                      |   6.8 (6.8-7.1)  | 741/749      |          8% |        2% |   16% |     8% |   59% |     9% |
| base-ui-solid               | 113.5 (112-115)  | 10169/10644  |          2% |        2% |    8% |     6% |   80% |     3% |
| Element Web                 | 205.5 (201-209)  | 8297/8475    |          2% |        5% |   28% |    29% |   36% |      - |

Element Web's row comes from the harness's phase sums of its base and aa rounds (medians, in s): environment 11.2, transform 28.1, setup 156.9, import 164.2, tests 199.6. The harness reports no worker phase. Setup plus import is 57% of summed file time there, but the CPU split shows most of it is loader work, GC and project modules. The first, cold-cache smoke run had transform 44.8 s and 225 s wall.

### Worker CPU, by kind of code

One profiled realmPool run per suite (`data/split-*.json`). 0.5 ms sampling in every realm worker, written in 15 s chunks. The classifier is `scripts/prof-split.mjs`. A sample counts as module evaluation when its stack holds a module top-level frame (an anonymous function at line 0: a `SourceTextModule` body, the CommonJS wrapper or Vitest's inline wrapper). The innermost such frame decides between:

- dependency: under `node_modules`, but not Vitest, Vite or native-dom;
- setup file;
- Vitest's own runtime;
- native-dom's in-realm modules;
- project module.

Samples in Vitest's fetch, compile and link functions count as loader work. Percentages are of busy (non-idle) worker CPU.

| Category                                                          | Preact | VueUse | base-ui-solid | Element Web |
| ----------------------------------------------------------------- | -----: | -----: | ------------: | ----------: |
| busy worker CPU, s                                                |   11.1 |   11.2 |         271.7 |       532.5 |
| module fetch and transform reads, outside module bodies           |    5.8 |    5.7 |           2.4 |         8.5 |
| compile and link, outside module bodies                           |    6.4 |    6.3 |           3.8 |         8.6 |
| evaluation of node_modules dependencies (with their loader share) |    0.3 |   12.1 |           4.7 |        12.7 |
| evaluation of setup files                                         |    0.2 |    0.0 |           0.0 |         0.8 |
| evaluation of Vitest's in-realm runtime                           |    9.4 |    7.0 |           1.7 |         2.8 |
| evaluation of native-dom's in-realm modules                       |    3.2 |    4.2 |           0.8 |         0.2 |
| native-dom `setupVM`                                              |   12.4 |    9.2 |           2.2 |         2.1 |
| evaluation of project modules                                     |    1.3 |    1.5 |           0.9 |         3.7 |
| test bodies (DOM, project, dependency code, Vitest's runner)      |   24.1 |   17.3 |          42.9 |        21.5 |
| teardown                                                          |    2.0 |    1.1 |           0.3 |         0.4 |
| garbage collector                                                 |   16.3 |   16.1 |          12.4 |        21.1 |
| other (Vitest RPC and bookkeeping, Node internals)                |   18.5 |   19.5 |          27.8 |        17.8 |
| **dependencies + setup files**                                    |  **0.5** | **12.1** |       **4.7** |    **13.5** |
| everything a template would hold (the five evaluation rows above, without project modules) | 25.5 | 32.5 | 9.4 | 18.6 |

- **Stop rule.** Dependencies plus setup files are under 15% on all four suites.
- **What a template would hold.** The broader "template" row assumes the template also kept Vitest's runtime, native-dom's in-realm modules and the window. It still leaves loader work outside module bodies (6-17%), GC (12-21%) and the test bodies. A template would cut some GC, since each realm's re-evaluation is garbage at teardown, but the profile can't attribute GC to its source.
- **Where the larger costs are.** On these suites the loader outside module bodies and GC are each larger than dependency evaluation.
- **Preact.** Its dependencies are its own `src/` (project modules), so a template holds almost nothing of the project there.

## P2. Share everything except evaluation

- **Code cache.** Already upstream in every Vitest these suites use (5.0.0, 5.1.0, 5.1.2): `vmInlineScriptCache` in `module-evaluator.js` shares each inlined module's compiled `vm.Script` per worker and Vite environment, and `CodeCache` in the vm chunk keeps V8 cached data for externals. A `vm.Script` shared in memory already skips the parse and compile that `cachedData` would save, so there is nothing to add or measure separately.
- **Per-worker transformed-text map** (t694's `T694_TEXT`, the same change as `wip/perf-2-realm-workers`' patch):

| Suite         | base wall s | aa / base (per round) | text / base (per round) | text median / base | PSS base / aa / text MB |
| ------------- | ----------: | --------------------- | ----------------------- | -----------------: | ----------------------- |
| Preact        |         4.8 | 1.000, 1.089, 1.021   | 0.981, 1.067, 0.979     |              1.000 | 808 / 831 / 814         |
| VueUse        |         6.8 | 1.044, 0.972, 0.985   | 1.000, 0.915, 1.000     |              1.000 | 625 / 639 / 633         |
| base-ui-solid |       113.5 | 0.995, 1.051          | 0.980, 1.004            |              0.991 | 2259 / 2279 / 2137      |
| Element Web   |       205.5 | 1.016, 1.012, 0.970   | 0.918, 0.924, 0.892     |              0.909 | 2372 / 2461 / 2502      |

Pass counts were equal on base, aa and text in every round.

- **Wall time.** The text map is within the A/A spread on all three browser projects. Their fetch-and-read share is 2-6% of CPU.
- **PSS.** base-ui-solid's text side was the lowest median, by 5%. Its aa runs spread over 2133-2347 MB, so it isn't established.
- **Element Web.** Wall dropped 9% (median 186.8 s against 205.5 s), below every A/A ratio in all three rounds, with equal test counts. The suite's fetch-and-read share is 8.5% of CPU, the largest of the four. `wip/perf-2-realm-workers` measured instructions -7-10%, system time -25-31% and peak -1-2% under realmPool.
- **Element Web peak PSS.** No change: medians 2,502 MB with the text map against 2,372 (base) and 2,461 (aa). One text run peaked at 3,915 MB, but the other two (2,502 and 2,398 MB) sat inside the base and aa range (2,297-2,681 MB), so that run is treated as noise.

## P3. Template realm

### (a) Evaluate node_modules once per worker, share the instances

`scripts/patch-share-deps.py` gives every realm after the first the first realm's instance of each `node_modules` module, except Vitest, Vite and native-dom. Three paths are covered:

- externals: the namespace from `ExternalModulesExecutor.import`;
- CommonJS: `module.exports` from `loadCommonJSModule`;
- inlined `node_modules` modules: the export descriptors are copied in `_runInlinedModule`.

Setup files and project modules are evaluated per realm.

| Suite         | base wall s | share wall s | share / base | Passed base → share         | Tests whose result changes |
| ------------- | ----------: | -----------: | -----------: | --------------------------- | -------------------------: |
| Preact        |         4.8 |          5.1 |  1.06 (noise) | 1486 → 1481-1486 (flaky)   |                          5 |
| VueUse        |         6.8 |          5.6 |         0.82 | 741 → 638                   |                        103 |
| base-ui-solid |       113.5 |         57.5 |         0.51 | 10169 → 1958                |                      8,211 |
| Element Web   |       205.5 |         68.8 |         0.33 | 8297 → 1184-1353            |  693 of 697 files fail     |

- **Failing tests.** Every changed test went from pass to fail. The lists are in `data/share-failures-<suite>.tsv` (test name, rounds it failed in; tests with the same full name collapse, so base-ui-solid's list has 8,056 lines for the harness's 8,211 failures); for Element Web, `data/share-failures-element-web.txt` lists the failing files.
- **The speed numbers are not a speed-up.** Failing tests stop early: base-ui-solid's "0.51" is 8,211 tests that no longer run their bodies. The honest upper bound for sharing is the P1 share above: 0.5-13.5% of CPU for dependencies and setup files.
- **Freezing.** The brief's frozen sharing changes nothing here: the failures don't come from mutation.

The failures have three causes. The first two would come with any sharing of evaluated instances, not just this prototype:

1. **Free globals resolve in the realm that evaluated the function.** A shared dependency's functions keep reading the first realm's `window` and `document`, even when they read them lazily at call time. That realm's globals are stripped at its teardown.
   - VueUse: 81 × `ReferenceError: document is not defined`, 20 × `window is not defined`.
   - base-ui-solid: 4,506 × `TypeError: Cannot read properties of undefined` from Solid's delegated events and its testing library, 60 × `document is not defined`.

   - Element Web: 389 files fail with `IndexedDB not available` and 11 with `ImageDecoder is not defined`.

   Only re-evaluating the module binds it to the new global. A browser does the same: each iframe or page evaluates its modules again and keeps only the code cache.
2. **Per-file mocks no longer reach shared dependencies.** A `vi.mock` of a dependency applies to the realm that first evaluated it. On Element Web this gives `cryptoApi.checkKeyBackupAndEnable is not a function` (12 files) and similar errors.
3. **Shared modules keep the first realm's project modules.** On Preact, `preact-render-to-string` (shared) hooks `options` of the first realm's `preact` (a project module, evaluated per realm), so `useId` in the next realm reads null hook state. The failures appear in 2 of 3 rounds, depending on which file ran first.

### (b) Node startup snapshot of a loaded worker

Blocked on Node 22.23.5 (`data/snapshot-probes.txt`, probe scripts in `scripts/snap-*.js`):

- **Loading the addon.** The snapshot builder's `require` resolves only built-in modules: `require(<native-core .node>)` fails with `MODULE_NOT_FOUND`.
- **Serializing it.** Loading the addon with `process.dlopen` works, but the snapshot then aborts: `global handle not serialized: [JS_EXTERNAL_OBJECT_TYPE]`. napi's external handles, and so native-dom's native core and its Stylo state, can't be serialized.
- **Holding a realm.** A builder that creates one `vm` context (a realm) aborts in `node::Environment::Serialize` with `Assertion failed: (contexts_.size()) == (1)`. A snapshot can hold the main context only, so it couldn't hold a realm even without the addon.
- **What it would save at best.** Process start-up, which realmPool already pays once per worker, not per file.

### (c) An API that clones a context

None exists. V8 can create a context only:

- fresh (`Context::New`);
- from a snapshot blob written by `SnapshotCreator` before the isolate starts (`Context::FromSnapshot`).

Node exposes the second only as the startup snapshot from (b), with one context. `node:vm` has no clone or fork of a context, and ShadowRealm creates empty realms.

## P4. The realm is the window

- **The global is not the window.** realmPool (`packages/vitest/src/node/realm-context.ts`) creates a `vm.constants.DONT_CONTEXTIFY` context, so the context is a real V8 global without Node's interceptors. It copies Node's host globals onto it as lazy accessors.
- **Then the window is built and its members installed.** `setupVM` evaluates native-dom's runtime in that context (`loadRealmRuntime`) and builds a separate `Window` (`environment.ts`, `new r.Window`). `installWindowGlobals` installs the window's members on the global, and `window`, `self`, `top` and `parent` return the global, so `globalThis === window` holds (`realm.test.ts`).
- **Cost of the install.** Element Web: `ndPopulate` 0.93-1.04 s of `ndSetup` 4.1-4.3 s over 697 files, so about 1.3-1.5 ms per file of about 6 ms of native-dom setup. That is about 0.15% of Element Web's per-file time.
- **What a prototype would need.** Putting the `Window`'s private state on the context's global object, for example with a base class whose constructor returns the global, so `#fields` land on it. That is a runtime-wide change.
- **instanceof across the Node boundary stays the same.** It comes from each realm having its own intrinsics and native-dom's interface classes, not from the window being a separate object.
- **Not prototyped.** At most 1.5 ms per file, with an unchanged instanceof picture, against a large runtime change.

## What each idea needs, and what it is worth

| Idea                                                             | Estimated end-to-end gain                                                       | Needs                                                                                                                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Template realm with shared dependency instances (P3a)            | none usable: breaks 103-8,211 tests per suite                                   | a language change (functions bound to a new global), not available                                                                                    |
| Startup snapshot per fork (P3b)                                  | none per file; start-up only                                                    | Node: multi-context snapshots and snapshottable napi externals                                                                                         |
| Context clone (P3c)                                              | up to the "template" row (9-33% of CPU)                                         | V8: a context copy API; none exists or is proposed as far as known                                                                                     |
| Per-worker transformed-text map (P2)                             | -9% wall on Element Web; within noise on the three browser projects             | Vitest: vitest-dev/vitest#12322 (a per-worker `Map` in `startVitestModuleRunner`)                                                                             |
| Worker-wide `require.resolve` cache, no `store` on cached script | -2 to -7% wall (t694: React Query -7%, Radix -2%, Solid Query -2%)               | Vitest: in the vm chunk's `CommonjsExecutor`; drop the cache on file changes in watch mode                                                            |
| Vitest's realm-independent runtime once per worker               | ceiling 1.7-9.4% of worker CPU; not measured                                    | Vitest: decide which of its runtime modules read no realm globals (chai, pretty-format, snapshot), evaluate those in the worker and pass them in |
| Window as the context global (P4)                                | at most about 1.5 ms per file (about 0.15% on Element Web)                      | native-dom runtime redesign; no upstream need                                                                                                         |

## Upstream proposal draft (not filed)

Item 3 below is already open as vitest-dev/vitest#12322; this session's Element Web numbers (P2) are evidence for it. Items 1 and 2 and the closing question are not filed.

> **vm pools: what each test file still pays after the shared compiled-script cache**
>
> Vitest 5 already shares compiled scripts of inlined modules and a V8 code cache for externals across a vm-pool worker's contexts. We profiled four real suites on a vm-forks pool (Preact, VueUse, base-ui-solid in browser mode, Element Web; Node 22.23.5; Vitest 5.0.0-5.1.2) to see what each file still pays. Per-file evaluation of node_modules dependencies plus setup files is 0.5-13.5% of worker CPU. Loader work outside module bodies (fetching and reading module text, linking, `require.resolve`) is 6-17%. Evaluating Vitest's own runtime in every context is 1.7-9.4%.
>
> We tried sharing evaluated dependency instances across contexts. It breaks tests (VueUse 103, base-ui-solid 8,211), because a function resolves free globals such as `document` in the context that evaluated it, so per-context evaluation is required for isolation. Neither V8 nor Node can clone a context. So the remaining wins are in the loader:
>
> 1. Cache `require.resolve` results per worker in the vm executor. Today it passes options, which skips Node's own relative-resolve cache and walks `package.json` files for every call.
> 2. Skip `codeCache.store` for a script taken from `cjsScriptCache`, which copies and compares the module text on every context.
> 3. Keep the transformed module text per worker instead of reading the fs module cache file again for every context.
>
> Item 3 alone cut Element Web's wall time by 9% on a vm-forks pool, with the same test counts. Items 1-3 together measured -2 to -7% on TanStack Query and Radix UI. A further question for the team: could the parts of Vitest's runtime that read no context globals (chai, pretty-format, the snapshot client) be evaluated once per worker and passed to each context?

## Addendum: per-realm warm-up of native-dom's code

Question: does each realm run native-dom's DOM code cold, because V8 keeps feedback and optimized code per function per realm? `scripts/warmup-bench.mjs` builds realms as `createRealmContext` does (t778's factory bench) and runs one fixed, test-like DOM workload: markup, about 40 list items with attributes, classes and inline styles, a style sheet, listeners and dispatch, selectors, computed style, layout reads, focus, removal. Four rounds of it per run, in three modes:

- **realm:** a fresh realm per run, as realmPool gives each file;
- **window:** one realm, a fresh Window per run, so the classes are shared as happy-dom shares them;
- **same:** one realm and one Window.

Setup: main `daf4918`, release binding (md5 `13b87c7a`), Node 22.23.5, `--no-compilation-cache` as Vitest's vm workers set it. 6 interleaved processes per mode, 60 runs each, the first 10 dropped.

| Mode                                               | Workload ms, median per process        | Median | vs same | Setup ms |
| -------------------------------------------------- | -------------------------------------- | -----: | ------: | -------: |
| realm                                              | 14.63, 14.39, 14.11, 13.97, 15.00, 14.36 |  14.38 |    1.93 |     8.68 |
| realm, workload code warm (made once in the host)  | 14.14, 13.59, 14.18, 14.13, 14.39, 15.05 |  14.16 |    1.90 |     8.67 |
| window                                             | 7.95, 8.79, 7.96, 8.97, 7.30, 8.95       |   8.37 |    1.12 |     0.37 |
| window (A/A)                                       | 7.37, 8.71, 8.55, 8.30, 8.28, 8.04       |   8.29 |    1.11 |     0.38 |
| same                                               | 7.23, 7.62, 7.19, 7.83, 8.25, 7.30       |   7.46 |    1.00 |        - |

- **The cold part is native-dom's code.** A fresh realm runs the same DOM work 1.72x slower than a fresh Window in a reused realm, 6 ms on this workload. Keeping the test code itself warm doesn't change it.
- **A new Window is not the cost.** It takes 0.4 ms in an existing realm, against 8.7 ms for a new realm, the same as t796's setupVM.
- **A realm warms slowly.** Repeating the workload inside one realm (`data/warmup-curve`, medians of rows 11-30 over 3 processes):

  | Repetition | 1    | 2    | 3    | 4   | 6   | 8   | 10  | 12  |
  | ---------- | ---- | ---- | ---- | --- | --- | --- | --- | --- |
  | realm      | 14.4 | 10.8 | 10.3 | 9.6 | 9.9 | 9.2 | 9.2 | 9.1 |
  | window     | 7.6  | 6.0  | 6.3  | 6.0 | 6.2 | 6.2 | 6.0 | 6.2 |

  After 12 repetitions a fresh realm is still 1.5x slower, so a test file pays the tax for most of its life, not only its first test.
- **The gap is V8 warming up in each realm, not native-dom's caches.** `scripts/gap-diff.mjs` diffs the workload's per-function CPU (50 µs samples, 60 runs per mode) between realm and window mode; the groups are in `data/gap/gap-groups.txt`.
  - **Interpreter only** (`--no-opt --no-maglev --no-sparkplug`): the gap is 5.0 ms per run. 4.4 ms of it is spread over nearly every runtime function, each 5-40% slower. That is V8's per-function inline caches and feedback, which start empty in each realm, since each realm has its own closure of every runtime function. Only 0.6 ms sits in functions whose time is mostly extra, like caches rebuilt per realm; the largest is `compileAndCacheSelector`, 0.08 ms per run.
  - **Default tiers:** the gap is 6.3 ms. 2.8 ms is concentrated in hot constructors and setters (`Element`, `Node`, `CSSStyleDeclaration`, `setAttribute`, `MouseEvent`), which run optimized in a reused realm and unoptimized in a fresh one.
  - **So:** moving per-realm caches and tables to the worker would save about 0.1-0.6 ms of the 6 ms. Not worth a task.

What it means:

- **Superseded on real suites.** `DESIGN-warm-runtime.md` measured a warm runtime on the four suites: no measurable wall-time gain, and about -7% of native-dom's own test-time CPU on base-ui-solid in one profiled pair. The estimate below came from the synthetic workload and overstates it.
- **Estimated share of real suites.** If native-dom's test-time code ran at the reused realm's speed, its slice of worker CPU would shrink by roughly 35-40%. That slice is 5-21% (P1), so this is about 2-8% of worker CPU. It's an estimate from a synthetic workload, not measured on a suite.
- **It is native-dom-specific.** happy-dom shares its classes, so it doesn't pay this; Chromium's DOM is C++ and doesn't either. Only native-dom pays it today.
- **Only lever: run less per-realm JavaScript on hot paths.** V8 offers no way to share feedback or optimized code between closures of different realms. Two designs fit:
  - **Shared Rust core.** Move hot DOM paths (style, layout reads, selector matching, event dispatch) into it. Rust is never cold, and setupVM shrinks too. The calls across napi have to be coarse.
  - **Shared JavaScript implementation, per-realm bindings,** as Blink splits C++ from its bindings. The DOM implementation is evaluated once in the worker and stays warm across files; each realm gets only thin interface classes that forward to it. Values a test can see (arrays, plain objects, exceptions) must still be made in the file's realm, so the boundary has to be strict.

  Both are large refactors of the runtime's structure. The estimated payoff is the 2-8% of worker CPU above, plus part of setupVM.
