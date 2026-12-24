# Diagnosing performance and memory regressions

Compare the same tests before and after the change. See [Performance tuning](#performance-tuning) for Node and V8 flags. The [benchmarks](benchmarks.md) give reference results, and monitor-native-dom's [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) lists the commands.

## Where to start

| What you see                                 | Start with                                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| A suite takes longer                         | [Paired timing](#timing-a-suite), then [own cost](#where-the-time-goes) to see whether native-dom's share moved |
| Every test file starts slower                | The screen's `env-setup` probe and `bench:load` ([the measurement screen](#the-measurement-screen))             |
| A change may allocate more                   | [The measurement screen](#the-measurement-screen)                                                               |
| Peak memory went up                          | [Peak memory](#peak-memory), then whether the growth is JS heap or native                                       |
| Workers grow from file to file in realm mode | [Realms that stay alive](#realms-that-stay-alive)                                                               |
| Jest workers grow from file to file          | The screen's `jest-file-cycle` probe ([Files kept alive](#files-kept-alive-in-jest-and-reused-workers))         |
| Much of the time is garbage collection       | [Garbage collection](#garbage-collection)                                                                       |
| A `NATIVE_DOM_REALM_ENVIRONMENT` warning     | [happy-dom or jsdom files in realmPool()](#happy-dom-or-jsdom-files-in-realmpool)                               |
| A `NATIVE_DOM_REALM_DOCBLOCK` warning        | [native-dom files outside realm mode](#native-dom-files-outside-realm-mode)                                     |
| A `NATIVE_DOM_REALM_PLUGIN` warning          | [realmPool() without a plugin](#realmpool-without-a-plugin)                                                     |

## Telling a change from noise

- **Use a release binding.** A debug build changes every native cost.
- **Interleave rounds and keep an A/A control.** Run the sides in turn within a round, rotate the order between rounds, discard a warmup, and run a second install of the same build as one more side. The A/A gap is the noise floor. On 4-vCPU cloud containers it was up to 7% in wall time and up to 9% in peak memory for the real-world suites, and up to 1.9x in peak memory between runs of element-web (2ea2d75). A gap smaller than the A/A gap is a tie.
- **Give each side its own install and module cache.** Vitest's `fsModuleCache` and Jest's cache hold transforms. A side that reuses another's runs faster for that reason alone.
- **Compare numbers from one machine.** The same suites ran 10% faster on another container of the same kind.
- **Compare pass counts first.** A run that fails or skips tests did less work, and a timeout spends its time waiting.
- **Report the commit** each number was measured at, with the binding's md5 when you can.

## The measurement screen

Measure an allocation change by the bytes allocated, not by heap snapshots. `node --heap-prof` drops the samples of collected objects, which are most of a hot path's allocations, so the screen's counters are the first check.

`pnpm --filter @native-dom/bench screen` answers in about a minute whether a change moved a cost, before any suite is timed. Each side is a built checkout (a worktree with `pnpm -w build` or the package builds and a binding). Each probe runs in its own `node --expose-gc` process, rotating sides:

```sh
pnpm --filter @native-dom/bench screen -- --sides=base=/path/to/base,head=$PWD --runs=3 --json=/tmp/screen.json
```

It reports counters, which repeat exactly or within about 1%:

- `dist`: bytes a browser-mode worker fetches through Vite (the static import closure of `@native-dom/vitest/browser`'s entries, and the source maps they name) and the runtime's dist.
- `import-runtime`: JS bytes allocated and retained by loading the runtime, which a worker pays when it loads the environment.
- `env-setup`: the Vitest environment's setup and teardown, first file and per file after it.
- `jest-file-cycle`: Jest files that leave mocks on shared interface members. A file kept alive shows as live contexts and retained bytes per file.
- `create-element`, `parse`, `style`, `layout`, `events`: JS bytes per call over a fixed call count. JS bytes allocated are heap growth plus what every GC freed, so they don't depend on when GCs run.

With `--sides=label=path@binding.node`, a binding built with `--features alloc-counter` adds Rust allocator calls per probe, which are exact. Times (`cpuMs`, `nsPerOp`, ...) are printed too, but they vary 15-130% between processes (JIT decisions make them bimodal), so the screen resolves only large time changes. A row is CHANGED when the sides' ranges don't overlap and the change exceeds twice the larger side's spread, and at least 1%.

The screen runs in CI on every push to `main`. `screen:side` builds each side from a commit in its own worktree, with an `alloc-counter` binding, and `--fail-on-changed` fails the run when a counter row (never a time row) is CHANGED by more than `--threshold` percent (2 by default). `--markdown=<file>` writes the changed rows for the job summary, and `--json` lists the blocking rows under `blocking`. Run it by hand to check a change before pushing. The push check and the nightly setup budget, which compares `main` with a fixed baseline, are in [CONTRIBUTING.md](../CONTRIBUTING.md#regression-checks).

The screen is enough to tell whether a change touched a cost it counts and how much, and to bisect one, since a side takes about 12 s to build when native-core is unchanged. It doesn't replace timing when a change claims a time or memory effect, when the cost lies in what Vite transforms or serves in the main process, or when the effect is a time change under 20%. In those cases, time the affected real-world suites, and report a microbenchmark as one, not as an end-to-end result.

## Timing a suite

The real-world suites run in [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom). Its Benchmark workflow times a native-dom ref against happy-dom, jsdom and Chromium with an A/A control. With `baseline` set, it times two native-dom refs on one runner: base, head and head again (the A/A control) in a rotating order. A suite is flagged when its median head/base ratio is past the threshold (10% by default), further from 1 than any round's A/A ratio, and on the same side of 1 in every round.

To time locally, build this checkout with a release binding and use the monitor's harness against it. Its [harness guide](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md) gives the commands for warmed runs, paired timing and the regression guard.

## Where the time goes

Most of a suite's wall time is Vitest loading modules, which costs about the same under every DOM (62-74% of worker CPU under native-dom, 1eb1fe0). So a wall-time change usually comes from the suite, Vitest or Node. Check native-dom's own share before you look inside it.

- **Own cost.** `--own-cost` adds a profiled run per environment and reports Vitest's environment setup time plus the CPU time the DOM library spends itself, summed over workers ([how it is counted](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md#own-cost)). If own cost didn't move, the change is outside native-dom.

- **Setup and teardown per file.** `NATIVE_DOM_VITEST_PROFILE=1` prints the environment's setup and teardown timings to stderr, in any project:

  ```sh
  NATIVE_DOM_VITEST_PROFILE=1 pnpm exec vitest run
  ```

- **Phases.** The harness prints Vitest's absolute per-phase times, which Vitest 5 shows only as percentages ([phase timings](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md#phase-timings)).
- **CPU profiles.** `--keep-profiles` keeps the own-cost run's V8 profiles under `tmp/realworld/cpu-prof/`, one per worker, to open in a profiler.

### Native profiling

A binding built with the `native-profiler` cargo feature samples its whole process with pprof-rs, driven by `setitimer(ITIMER_PROF)` and SIGPROF, so it needs no `perf_event` access. The feature is off by default and is never part of a published binding. When the binding loads with `NATIVE_DOM_NATIVE_PROF_DIR` set, each process writes `native-<pid>.folded` there as it exits (folded stacks, root first):

```sh
(cd packages/native-core && pnpm exec napi build --platform --release --features native-profiler)
# then, in monitor-native-dom:
pnpm bench:real:install --native-dom=/path/to/native-dom
pnpm bench:real:raw --suite=nuxt-ui --dom=native-dom --runs=1 --warmup=0 \
  --env=NATIVE_DOM_NATIVE_PROF_DIR=/tmp/native-prof \
  --env=NODE_OPTIONS=--require=$PWD/src/realworld-cpu-prof-exit.cjs
```

The preload makes Vitest's workers exit on SIGTERM, so they write their files. Don't combine the feature with `--cpu-prof`, since V8's profiler also uses SIGPROF. The kernel delivers at most one SIGPROF per tick, so the sampling rate is `CONFIG_HZ` (250 Hz on the cloud machines) whatever `NATIVE_DOM_NATIVE_PROF_HZ` asks for. JavaScript frames have no unwind info, so a sample taken in JavaScript has no frames, and one taken in Rust stops at the napi entry point. Split the samples into Rust, JS execution, compilers, GC and other V8 work by their leaf frames before ranking the binding's entry points. On Nuxt UI and Ariakit at 70eefa3, Rust was 1.1% and 3.2% of the worker processes' CPU, so own cost there is mostly the runtime's JavaScript and V8's per-worker compile.

## Peak memory

The harness records `peakPssMB`, the largest sum of PSS (proportional set size) over the runner's process tree, sampled from outside every 500 ms, and `peakProcessPssMB`, the largest PSS of one process. PSS splits shared pages between the processes that map them, so the sum counts each page once. Peaks shorter than the interval can be missed, and the fields exist only on Linux ([peak memory](https://github.com/Dunqing/monitor-native-dom/blob/main/docs/harness.md#peak-memory)). The monitor's regression guard checks memory alone with `bench:real:guard --memory-only`.

Peak memory is noisier than time, so read it over several rounds against the A/A install.

### JS heap or native memory

- **JS heap.** `process.memoryUsage().heapUsed` and a heap snapshot after a forced GC show what stays alive. Most growth that outlives files is a realm or a file's context kept by a reference, below.
- **Native memory.** Each document's node store reports an estimate of its native memory to V8, and `reportedExternalMemory()` on the document returns it. Node 22's `process.memoryUsage().external` doesn't include it. Stylesheets, the style engine and layout boxes aren't counted ([Reporting native memory to V8](design/memory.md#reporting-native-memory-to-v8)). Closing a window drops its style and layout engines.
- **Transparent huge pages.** On Linux, `anonHugePagesAtPeakPssMB` in the report can explain why two runs with the same heap have different peaks. Don't add it to PSS or subtract it.

### Realms that stay alive

In realm mode a worker runs many files, and a finished file's realm is freed only when nothing outside it still refers to it. A dependency that keeps a host object open for each file keeps every finished realm, and the worker grows by the realm's size each file. On Supabase Studio (0f0b83f, `vmForks`) a worker grew about 42 MB per file until the kernel killed it, because msw opens a `BroadcastChannel` at import that Node keeps alive until it is closed, and undici's `Request` keeps its parent signal's listeners, which reach the realm. native-dom closes those channels and removes those listeners at teardown (bda5712).

Three detectors cover what's left:

- **The leftover warning** is always on in realm mode and names what files leave on the worker's shared `process` and `fs`, with the change to make ([below](#listeners-and-patches-left-on-shared-objects)).
- **The leak warning** runs in realm mode (`vmThreads`, `vmForks` or `realmPool()`) and costs nothing to keep on. It counts a finished file's realm as retained if it is still in memory three files and three major garbage collections later, and prints only when retained realms cost memory: a worker keeps two or more, and its live heap has grown 192 MiB since it last kept none, or 96 MiB when `realmPool()` replaces it for memory ([why](design/realm-mode.md#leak-warning)). `NATIVE_DOM_VITEST_LEAKS=1` prints it for every retained realm, when you're chasing a leak. Under `realmPool()` the run ends with one `NATIVE_DOM_REALM_LEAK` warning listing those files and what made it print, leaving out any realm collected later; under `vmThreads` and `vmForks` each worker warns for at most three, and Vitest replaces a worker that reaches `vmMemoryLimit`, so a run can print more. When the leftover detector knows what holds a realm, the warning names it, such as a replaced shared member that couldn't be restored, or a function the file left on the worker's global. Hide it with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_LEAK`, or all four realm warnings with [`suppressRealmWarnings`](options.md#native-domvitest-and-vitest-environment-native-dom) ([details](../packages/vitest/README.md#realm-leak-warning)).
- **The retention diagnostic** is off by default, works with `realmPool()` only, and finds the process listeners and the functions on `process` and `fs` that hold a realm. It prints nothing for other holders; a [heap snapshot](#finding-what-holds-a-realm-in-a-heap-snapshot) finds those. Turn it on once the warning or a growing worker points at a file, and run a small selection that includes it:

```sh
NATIVE_DOM_VITEST_RETENTION=1 pnpm exec vitest run --maxWorkers=1
```

Each `[native-dom:realm-retention]` line on stderr names a test file whose realm the worker still referenced at teardown, with the process listeners grouped by where they were registered and the functions left on shared `process` and `fs` objects. The [`@native-dom/vitest` README](../packages/vitest/README.md#finding-references-to-finished-realms) explains each field. Leave it off for normal runs and benchmarks: it captures a stack for every listener added.

#### Finding what holds a realm in a heap snapshot

When the leak warning names a file and the retention diagnostic prints nothing for it, run that file and a snapshot file in one worker:

```js
// zz-snapshot.test.js
import { writeHeapSnapshot } from "node:v8";
import { it } from "vitest";

it("writes a heap snapshot", async () => {
  // Lets the earlier file's host timers fire.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  console.log(writeHeapSnapshot());
});
```

```sh
pnpm exec vitest run src/suspect.test.ts zz-snapshot.test.js --maxWorkers=1 --no-cache
```

Without recorded results Vitest runs the larger files first, so `--no-cache` puts the short snapshot file last. Run the snapshot file alone too, load both snapshots in Chrome DevTools' Memory panel and compare the `Window` count in the Summary view: each finished realm still in memory adds one `Window`. On `9bd788e` the snapshot file alone had 4, and 5 and 6 after one and two files that left a function on the worker's global. Select the extra `Window` and read its Retainers. Writing the snapshot runs a full GC, which doesn't keep a finished realm's maps ([Map retention](design/environments.md#map-retention)), so a realm in the snapshot is held by a reference, not by V8's map retention.

A setup file that adds a process listener or patches a shared object in every file is a common cause in the project itself; [Setup files that add process listeners](migration.md#setup-files-that-add-process-listeners) shows how to register it once instead.

### Listeners and patches left on shared objects

A realm-mode worker shares `process` and `fs` across the files it runs. A process listener a file adds and doesn't remove would run for later files' events and keep its file's realm in memory, and so would a `process` or `fs` method it replaces. On forks each file's process exits and takes them along, so a suite that moves to realm mode first finds them there. At a finished file's teardown native-dom removes every process listener whose function belongs to that file's realm, puts back process state (`process.env`, `argv`, `title`, `cwd`, `umask`) and restores the shared members on `process`, `fs`, `Buffer`, typed arrays, `util.inspect.defaultOptions` and `EventEmitter` it can, and puts back the worker's `process.emit` wrapper if a file replaced or deleted it; `process.exit` and a member a file made non-configurable stay, and `process.exitCode` isn't recorded; listeners Node creates for an API call (such as `events.once`) and proxy-wrapped callbacks aren't recognized as the realm's ([why](design/realm-mode.md#process-state)). The warning still reports what the file left, so a project can change code that adds it or relies on the cleanup. With `realmPool()`, the run ends with one Node warning, code `NATIVE_DOM_REALM_LEFTOVER`, a line per source:

```text
(node:12345) [NATIVE_DOM_REALM_LEFTOVER] Warning: Test files left listeners or functions on the worker's shared process or fs. ...:
  opus-recorder adds process "uncaughtException" and "unhandledRejection" listeners when imported; native-dom removed them at teardown. Pin the tests that import it and use no DOM to // @vitest-environment node, which run in a fork of their own; in the others, mock opus-recorder (vi.mock) where they don't use it, or run them in a project with pool "forks". (524 files, such as src/viewmodels/room-list/RoomListViewModel.test.ts)
```

That is Element Web's `apps/web` (`2673d3f7`). On n8n's editor (`0aa1436b`), whose shared setup file adds a filter per file:

```text
  ../../@n8n/vitest-config/dist/setup/frontend.js:260:9 adds a process "unhandledRejection" listener; native-dom removed it at teardown. Add it once for the run, or remove it in afterAll. (90 files, such as src/app/components/MainSidebarAccountMenu.test.ts)
```

What each line asks you to change:

- **A project file** (the file and line that called `process.on`, relative to the working directory, so a monorepo package's setup file starts with `../`): register the listener once for the run, or remove it in the setup file's `afterAll` ([Setup files that add process listeners](migration.md#setup-files-that-add-process-listeners)).
- **A dependency** (a package name): it registers the listener when a file imports it, and in realm mode every file imports it again. Under `realmPool()`, mark the tests that import it and use no DOM with `// @vitest-environment node`: they run in a fork of their own ([Managed forks](../packages/vitest/README.md#managed-forks)). In a LobeChat run, tmp's `exit` listener kept `xlsx/model.test.ts`'s realm; pinned to `node`, the file passed and the warning no longer named it. Mock the dependency with `vi.mock` in the other tests that don't need it, or run them in a project with `pool: "forks"`. Under `vmThreads` and `vmForks` a `node` file runs in the worker too, so the line asks only for the mock or the forks project.
- **A file replaces** `process.cwd`, `process.chdir`, `process.emit`, `process.reallyExit`, `fs.close` or `fs.closeSync`: native-dom puts these back at teardown where it can, including restoring the worker's `process.emit` wrapper when a file replaced or deleted it. Restore the original in `afterAll`, or replace it once for the run. graceful-fs and signal-exit do this on import; the line doesn't name the package, since replacing a property leaves no trace of who did it.
- **A file adds**, with no package or project file: the detector traces 64 listeners per file. Run the [retention diagnostic](#realms-that-stay-alive) to find where.

Under `vmThreads` and `vmForks`, each worker prints the warning once per source as it finds it. The warning lists up to ten sources. A function left on the worker's global (through `vm.runInThisContext("globalThis")`, say) isn't in it; the leak warning names that one. Hide the warning with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_LEFTOVER`, or all four realm warnings with [`suppressRealmWarnings`](options.md#native-domvitest-and-vitest-environment-native-dom).

### Test files that fail to load in realm mode

On Node before 24.9, `realmPool()` can't load a CommonJS package that `require()`s an ES module ([CommonJS packages that `require()` an ES module](migration.md#commonjs-packages-that-require-an-es-module)). When a test file fails to load with a `SyntaxError` on ES module syntax there, the run ends with a Node warning, code `NATIVE_DOM_REALM_REQUIRE_ESM`, listing those files and the two ways out: Node 24.9 or later, or a project with `pool: "forks"`.

native-dom already works around one cause: V8 keeps vm module namespace maps alive, which V8 fixed in `497c2e6a2434` (Node 26.14 and later).

### Files kept alive in Jest and reused workers

A Jest worker runs many files in one process, and so does `isolate: false`. A test that leaves a mock on a shared interface member, such as a spy on `HTMLElement.prototype` that is never restored, can keep its file's context alive. The screen's `jest-file-cycle` probe shows such a file as live contexts and retained bytes per file. The Jest environment already turns off V8's map retention ([Map retention](design/environments.md#map-retention)) and undoes nock's patches of `http` and `https` at teardown ([Jest workers](#jest-workers)).

## Garbage collection

In real suites most GC time is scavenges (83% on Nuxt UI), and scavenge time grows with the objects that survive, not with garbage, so cutting short-lived allocation doesn't lower GC time. What helps is allocating less that lives ([Garbage collection](design/performance.md#garbage-collection)). For a suite whose CPU profile shows heavy GC while files start, try a [larger young generation](#young-generation).

## happy-dom or jsdom files in realmPool()

`realmPool()` runs a file that selects happy-dom or jsdom, by a `@vitest-environment` comment or by the project's environment, in a VM realm like any other, with the caveats those environments have on Vitest's `vmThreads` and `vmForks`: a value they create, such as a `Blob`'s `ArrayBuffer` or a `structuredClone` copy, can fail `instanceof` or a constructor check. At the end of a run with any such file, it prints one Node warning with code `NATIVE_DOM_REALM_ENVIRONMENT`:

```text
(node:12345) [NATIVE_DOM_REALM_ENVIRONMENT] Warning: realmPool() ran 2 test files that select the happy-dom or jsdom environment in a VM realm, where values such as ArrayBuffers and structuredClone copies can fail instanceof and constructor checks, as on Vitest's vmThreads and vmForks. If one fails, give it native-dom's environment (remove its @vitest-environment comment, or change the project's environment), or run it in a project with a non-realm pool such as "forks":
  src/upload.test.ts
  src/editor.test.ts
```

Paths are relative to the project root. It lists the first ten files, then `and N more`. The warning doesn't mean a file failed. If one of the listed files fails only under `realmPool()`, give it native-dom's environment, or move it to a project with `pool: "forks"`. Hide the warning with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_ENVIRONMENT`, or all four realm warnings with [`suppressRealmWarnings`](options.md#native-domvitest-and-vitest-environment-native-dom). Why `realmPool()` keeps these files in a realm: [Other DOM environments](design/realm-mode.md#other-dom-environments).

## realmPool() without a plugin

Forks get reused only when `isolate` is off, and the plugins turn it off. A project with `pool: realmPool()` and neither `nativeDom()` nor `nativeDomBrowser()` keeps Vitest's default `isolate: true`, so every file starts a new process: on one suite, 319 processes for 319 files and 1.6x the wall time ([Without a plugin](design/realm-mode.md#without-a-plugin)). When a second file of such a project starts a process, `realmPool()` prints one Node warning with code `NATIVE_DOM_REALM_PLUGIN`:

```text
(node:12345) [NATIVE_DOM_REALM_PLUGIN] Warning: realmPool() starts a new process for every test file of project "app": without nativeDom(), Vitest's default `isolate: true` stays on, so realmPool() can't reuse its workers. Add nativeDom() to `plugins`, or set `isolate: false` (each file still runs in a fresh realm). To keep a process per file, set `isolate: true`.
```

An unnamed project reads `the root project`. Add `nativeDom()` to the project's `plugins` (it also limits the worker count to what memory allows), or set `isolate: false`. To keep a process per file, set `isolate: true` in the config or pass `--isolate`, which silences the warning. A run with a single file doesn't warn, nor do files on the `node` environment, which get a process each by design. Hide it with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_PLUGIN` or `realmPool({ suppressRealmWarnings: true })`.

## native-dom files outside realm mode

`nativeDom()` chooses `realmPool()` from a project's `environment`, before Vitest reads the test files. In a project whose environment isn't native-dom's and that sets no `pool`, a file that selects native-dom with a `// @vitest-environment native-dom` comment runs on Vitest's default pool, `forks`, outside realm mode. At the end of a run with any such file, the plugin prints one Node warning with code `NATIVE_DOM_REALM_DOCBLOCK`:

```text
(node:12345) [NATIVE_DOM_REALM_DOCBLOCK] Warning: 2 test files select native-dom with a @vitest-environment comment in a project whose environment isn't native-dom, so they ran on Vitest's default pool, not in realm mode: nativeDom() chooses realmPool() from the project's environment. For realm mode, give these files a project with `environment: "native-dom"` (realmPool() starts a fresh fork for each node file, so keep node files in another project), or set the project's `pool`, which also silences this warning:
  src/a.test.ts
  src/b.test.ts
```

Paths are relative to the project root. It lists the first ten files, then `and N more`. The files ran on native-dom; only the pool differs. For realm mode, move them to a project with `environment: "native-dom"` and keep the node files in another project. To keep them on `forks`, set the project's `pool`. Hide the warning with `NODE_OPTIONS=--disable-warning=NATIVE_DOM_REALM_DOCBLOCK`, or all four realm warnings with [`suppressRealmWarnings`](options.md#native-domvitest-and-vitest-environment-native-dom). Why the plugin warns instead of choosing `realmPool()`: [Environment by docblock](design/realm-mode.md#environment-by-docblock).

## Performance tuning

Start with the symptom you measured. Change one setting at a time and [compare matched runs](#timing-a-suite) for test outcomes, wall time, CPU time and peak memory. The Vitest plugins leave V8's heap sizing and map retention at their defaults.

| When to try it                                             | Node or V8 setting                                                                                                          | Measured effect and trade-off                                                                                                                                                                                    |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finished realms stay alive                                 | [`--retain-maps-for-n-gc=0`](../packages/vitest/README.md#trying-managed-forks-without-v8-map-retention) in `test.execArgv` | With one managed fork, peak RSS fell 10% on Bootstrap and 8% on Radix UI. Directus and Element Web showed no consistent savings (`7857ca9cc`).                                                                   |
| Managed forks use too much heap                            | [`--heap-growing-percent=60`](../packages/vitest/README.md#trying-a-smaller-v8-heap-growth-factor) in `test.execArgv`       | Base UI Solid's peak PSS fell about 8% in two pairs, with the same three failures. A repeat narrowed one result to 2% (`83cbb375b`). Median CPU time rose 7.8% on its utilities suite (`f70b1e22b`).             |
| GC dominates file startup                                  | [`--min-semi-space-size=32` and `--max-semi-space-size=64`](#young-generation) in `test.execArgv`                           | In forks, GC time fell 32% on Nuxt UI and 13-18% on Ariakit. Wall time fell about 3% and up to 5% respectively, at a cost of 90-130 MB more peak heap per worker (`251ebfe`).                                    |
| Browser tests spend time in startup GC                     | Try `--min-semi-space-size=4` or `8` in a fork's `test.execArgv`                                                            | Base UI Solid finished about 3.5% sooner (`126f186`). Umbraco.UI finished 1-4% sooner with 8 or 16 MB (`21efe7a`). Peak memory changes were within run-to-run variation.                                         |
| Workers repeatedly compile the same modules                | Set [`NODE_COMPILE_CACHE`](design/performance.md#code-caching) to a persistent directory before launching Vitest            | Wall time fell 3-10% across suites. Vuetify's peak PSS rose 5-7% (`1eb1fe0`). See the Node version caveat below.                                                                                                 |
| A custom runner keeps one window open for the entire suite | Start that runner with `node --max-old-space-size=1024`                                                                     | The VS Code subset's peak PSS fell from 1,397-1,571 MB to 910 MB with no clear change in wall time (`3f35001`). Avoid this cap for Vitest and Jest workers. Even a large assertion message can exhaust the heap. |

**Forks.** Check `node --v8-options` before using V8 flags. For a trial with `realmPool()`, run `pnpm exec vitest run --execArgv=--retain-maps-for-n-gc=0`. For an inline project, append the flag to its `test.execArgv`. Use the map retention and heap growth flags only with forked workers. Node rejects them in `NODE_OPTIONS` and in worker threads' `execArgv`.

**Worker crashes on Node 24.** If a worker exits with `SIGSEGV` and the crash stack includes `ClearStaleLeftTrimmedPointerVisitor` and `BaselineOutOfLinePrologue`, upgrade to Node 24.22.0 or later for the [V8 fix](https://github.com/nodejs/node/pull/65753).

**Heap growth.** A value of 60 requests a growth factor of 1.6 and sets no memory limit. On Directus, peak PSS fell 9.2% in one pair and rose 0.3% when the order reversed. All four runs had the same 30 failures and four unhandled rejections (`2e6b17e6b`).

The table shows median changes with `--heap-growing-percent=60` versus V8's default at `--maxWorkers=8`. Each suite ran four alternating pairs after warmup on release build `a3a93b09` (Apple M4 Max, 64 GiB). Preact, VueUse and Directus used Node 26.15.0. React Query and Solid Query used Node 24.22.1. Test outcomes matched in every pair. Peak RSS sums the coordinator and its descendants, sampled every 25 ms, and can count shared pages more than once.

| Suite               | Peak RSS | CPU time | Wall time |
| ------------------- | -------: | -------: | --------: |
| Preact              |   -12.1% |    +6.1% |     +0.4% |
| VueUse              |   -13.2% |    +7.1% |     +0.4% |
| Directus (78 files) |    -6.5% |    +9.8% |     -3.4% |
| React Query         |    +0.6% |   +10.0% |     +4.2% |
| Solid Query         |    -0.7% |    +5.8% |     +4.5% |

Preact, VueUse and both Query suites also ran with four workers. All four used less peak RSS with four workers at V8's default than with eight workers and the flag.

**Browser mode.** Start with the smaller semi-space sizes. On Vuetify the 32/64 MB settings raised peak PSS from 1,279 to 1,619 MB without changing wall time. On threads, set them [in the config](#young-generation) as for any thread pool. There they cut GC time by 22% on Nuxt UI (`251ebfe`).

**Compile cache.** On Node 26, try `NODE_COMPILE_CACHE="$PWD/node_modules/.cache/node" pnpm exec vitest run`. On Node 22 and 24, a [V8 bug](design/performance.md#code-caching) can miscompile cached classes with many private names. The cache applies to the whole process. Vitest disables it in workers when collecting V8 coverage.

### Young generation

Vitest starts each test file's worker with V8's default 1 MB young generation, so module loading causes many scavenges. These are V8 flags for the whole worker process, which trade memory for GC time, so native-dom leaves them to you ([Garbage collection](design/performance.md#garbage-collection)). To see whether they took effect, count scavenges, not new-space size.

Forks, `vmForks` and `realmPool()` (the plugins' default pool) pass `test.execArgv` to every worker they start:

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: {
    execArgv: ["--min-semi-space-size=32", "--max-semi-space-size=64"]
  }
});
```

Vitest reads `execArgv` per project. An inline project with `extends: true` (or no `extends`) inherits the root's. Give a project that doesn't extend the root, or one listed by file or glob, its own:

```ts
test: {
  projects: [
    {
      extends: false,
      test: {
        name: "dom",
        environment: "native-dom",
        execArgv: ["--min-semi-space-size=32", "--max-semi-space-size=64"]
      }
    }
  ];
}
```

Threads and `vmThreads` refuse V8 flags in `execArgv`, and `NODE_OPTIONS` refuses `--min-semi-space-size`. A worker thread's isolate reads the process's V8 flags when it starts, so set them in the config, which Vitest loads in its main process before it starts workers:

```ts
// vitest.config.ts
import { setFlagsFromString } from "node:v8";
import { defineConfig } from "vitest/config";

setFlagsFromString("--min-semi-space-size=32");
setFlagsFromString("--max-semi-space-size=64");

export default defineConfig({
  test: { environment: "native-dom", pool: "threads" }
});
```

The flags don't resize the main process's own heap, which already started.

### Vitest settings

These results came from real-world suites on four CPUs and Node 22. See [Vitest integration](design/vitest-integration.md) for the plugin defaults.

- Keep `fsModuleCache` on (the default since Vitest 5.1). Turning it off made suites 5-49% slower (`1eb1fe0`). Give each build its own `--fsModuleCachePath` when benchmarking.
- For a fresh worker per file, use Vitest's `forks` pool with isolation on. Switching to `threads` made react-query's tests about 10% slower.
- Raising `maxWorkers` above the core count helped small suites. With six workers on four cores, solid-query finished 12% sooner.
- Keep native-dom external. Adding it to `server.deps.inline` made VueUse 20% slower (`1eb1fe0`).

### Modules each realm loads

In realm mode, Vitest creates every ES module a test file imports again in that file's realm, `node_modules` included, because V8 doesn't share compiled modules between contexts. A dependency split into hundreds of files costs hundreds of module creations per test file. To see which packages these are, run once with `NATIVE_DOM_VITEST_MODULES=1`:

```sh
NATIVE_DOM_VITEST_MODULES=1 pnpm exec vitest run
```

`realmPool()` prints the modules per file by package at the end of the run. Under `vmThreads` and `vmForks`, each file prints its own line. The count turns on V8's debugger in each worker, which changes timing and memory, so don't time that run or act on its leak warnings.

Pre-bundling a package through `test.deps.optimizer.client` loads it as one module. native-dom's environment runs in Vite's client environment, so `ssr` alone changes nothing. List the package by the specifier the code imports:

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";

export default defineConfig({
  plugins: [nativeDom()],
  test: { deps: { optimizer: { client: { enabled: true, include: ["lodash-es"] } } } }
});
```

| Suite        | Pre-bundled                                                     | Modules per file | Wall time                |
| ------------ | --------------------------------------------------------------- | ---------------: | ------------------------ |
| Element Web  | lodash-es (imported as `lodash`), compound-design-tokens' icons |     1,290 to 438 | 0.896×, A/A 0.921-1.005× |
| Element Plus | lodash-unified, which re-exports lodash-es                      |       799 to 213 | 0.896×, A/A 0.979-1.025× |

Each row is the median of 3 interleaved rounds against an A/A control, on release builds, with the same tests passing on every side. Element Web ran on `04343e1` with `e5b1051` and `01929bd` (t832), Element Plus on `70c07b1`.

Pre-bundle leaf packages such as utility libraries and icon sets. Don't pre-bundle a package that shares state with code left unbundled, such as a component library whose React contexts the app also uses: the bundle carries its own copy. Pre-bundling `@vector-im/compound-web` split a React context that way, and 2 Element Web tests failed. Run the suite after each addition and compare the results.

### Native memory

- [Smaller native thread pools](../packages/vitest/README.md#trying-fewer-native-threads-in-ci) (`RAYON_NUM_THREADS=1 TOKIO_WORKER_THREADS=1`) cut Base UI Solid's peak memory by 9.6% and wall time by 2.4% in one pair with `realmPool()`. Preact's peak fell in only two of four pairs (`5e8fe1610`). Larger studies found no change beyond run-to-run noise ([worker count](design/realm-mode.md#worker-count)).
- On Linux, [`MIMALLOC_ALLOW_THP=0`](../packages/vitest/README.md#checking-linux-transparent-huge-pages) cut Base UI Solid's peak PSS by 17% in one pair, with 6% more wall time and 4% more CPU time (`5e8fe1610`). The binding now keeps its own heap out of huge pages without the variable ([Transparent huge pages](design/memory.md#transparent-huge-pages)), so that measurement predates the change and the variable now affects only V8 and other native tools.

### Jest workers

The Jest environment applies two settings.

- It turns off V8's map retention (`--retain-maps-for-n-gc=0`) once per worker. On full Mattermost this saves about 430 MB (8%) of peak PSS and 2% of wall time. Mantine shows no difference (1420438).
- It restores Node's `http` and `https` modules at teardown, so nock's per-file patches don't chain finished files together. On full Mattermost this saves about 1.3 GB (25%) of peak PSS with wall time within noise. Mantine shows no difference (measured against 1420438).

How native-dom frees nodes and reports native memory to V8 is in [design/memory.md](design/memory.md).
