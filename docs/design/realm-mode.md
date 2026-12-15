# Realm mode

Each native-dom file gets a fresh JavaScript context in a worker that can run many files. Vitest calls `setupVM` in `packages/vitest/src/node/environment.ts` for its `vmThreads` and `vmForks` pools and for native-dom's managed `realmPool()`.

The managed pool became the plugins' default in `001f02f`. The [realm benchmarks](../benchmarks.md#realm-mode) cover earlier configurations and the effect of releasing host handles at teardown.

In `packages/vitest/src/node/`, `realm.ts` creates the runtime, `realm-pool.ts` manages workers and `realm-host-handles.ts` releases host resources. The memory hints live in `realm-gc.ts` and native-core's `v8_hints.rs`.

## Managed forks

Both `@native-dom/vitest/config` and `@native-dom/vitest/browser` export `realmPool()`. The plugins select it when a native-dom project sets no pool. A CLI pool override takes precedence.

Files in one fork share `process` (including the environment, listeners other than a finished file's error listeners, and the working directory), Node built-ins and native addons. As with Vitest's `vmForks`, the VM has its own JavaScript constructors. A Node error can fail `instanceof Error` even when `isolate: true` gives the file a fresh process.

The plugins configure worker reuse after Vitest resolves overrides. For a single project, they cap the worker count at four when Vitest identifies the count as implicit. Vitest 5.0 lacks that information, and projects in one sequence group must agree on a count. Those cases keep Vitest's count.

Vitest resolves each file's environment before scheduling, including docblock overrides. For the built-in `node` environment, `realmPool()` starts a fresh `ForksPoolWorker` per file, even during collection or a batch with `isolate: false`. A VM would give the file a different `Error` constructor from Node built-ins. The pool prevents reuse across environments. Only the Node child sees `pool: "forks"` and `isolate: true`, so the project's scheduling settings stay intact.

For VM environments, Vitest's `VmForksPoolWorker` handles process creation, IPC, termination and streams. Vitest schedules the custom pool by name, but the child receives `vmForks` as its pool. Otherwise Vitest would defer worker fixture cleanup until process exit, keeping a callback from every realm alive. Replacement forks reuse the same start request.

Each run or collection request carries one file and an internal environment option. This selects a `DONT_CONTEXTIFY` context with Node globals, lazy loading and per-file shadowing. The context is its own global. The runtime loader, window disposal and worker rejection hook work the same as in Vitest's VM pools. Only the built-in VM pools use the memory hints below.

The worker reports RSS at native-dom teardown. Vitest reports used heap after running the file. Each fork gets a share of 600 MiB RSS and 400 MiB heap. Its usage is the larger fraction of the two, so 450 MiB RSS and 200 MiB heap use three quarters of a share. At one share, the pool checks the sum of the latest reports from live forks. If the sum is below one share per reporting fork, the busy fork can keep its compiled modules for another file. At 1.5 shares (900 MiB RSS or 600 MiB heap) it always retires. A single worker retires at one share.

Only forks reporting both metrics take part. An explicit `vmMemoryLimit` selects fixed per-fork limits of 600 MiB RSS and the specified heap size. Setting the default heap size explicitly still disables borrowing. An environment error also retires the fork. These checks happen between files. Workers can grow while running a file, and the parent process has its own memory cost. Vitest may start another worker before the old one exits, so the pool holds new starts during retirement. When Vitest batches files on one worker, the pool sends them one at a time and handles the stop and start handshakes within that batch. This gives each file a fresh context even at `maxWorkers: 1`, and a new process when the preceding file reached a threshold. The pool reports intermediate errors to Vitest before continuing.

Process exit releases Node and native memory together. It also discards the worker's module caches, so how often forks restart is a performance tradeoff. Larger shares (1,024 MiB RSS and 768 MiB heap) reduce restarts and helped Directus. They also took Base UI Solid from below Chromium's peak PSS to above it without cutting wall time beyond the variation between identical runs, so 600/400 stays the default (d859282). Neither threshold controls memory within a file.

Process-wide dependency hooks can root a finished realm too. The pool leaves per-file module exports, process listeners and DOM subclasses in place rather than undoing them, since undoing them changes what the file's code observes. Listeners for process error events (`uncaughtException`, `uncaughtExceptionMonitor`, `unhandledRejection`, `rejectionHandled`) are the exception: after Vitest's VM teardown, `realm-host-handles.ts` removes those whose function belongs to the finished realm, in every realm mode. Left in place, such a listener gets later files' errors, and Emscripten's handlers rethrow them. On Element Web (`2673d3f7b`, 131 files in one fork, native-dom `c22d906`), opus-recorder's encoder added one of each in 62 files, and each of those realms stayed alive until its fork retired. A late error from a finished file now reaches Vitest's own listener, which reports it against the file running then. Listeners for other events, `exit` included, stay, so a later file in the fork still sees them.

### Realm teardown

Vitest calls environment teardown after the file's tests and hooks finish, then closes the VM's module runner. A dynamic import can outlive both. The test that starts the import should await it. Calling `vi.dynamicImportSettled()` for every file would add at least one timer turn and a module graph scan, and a module waiting for an application signal could block teardown indefinitely. Vitest still reports late rejections.

Vitest reuses the worker's config object. To keep `vi.setConfig()` working, the browser client and `server.config` share a file-local copy of the browser settings, including the viewport. Disposal restores the original `config.browser` even after collection alone. Otherwise a guest object and settings such as action timeouts can survive into the next file. Disposal also releases the runtime's compiled selectors.

Node keeps listening message ports alive independently of their channel. The realm tracks both endpoints weakly, including new endpoints returned by its `structuredClone`. Teardown removes the realm's listeners before closing the ports because Node delivers close events asynchronously. It doesn't intercept imports from `node:worker_threads`, worker channels or ports received over messages.

A window's `AbortController` uses a Node signal so fetch and `AbortSignal.any()` can follow cancellation. The window handles script-dispatched events separately. A synthetic `abort` fires the window's listeners without canceling requests or removing DOM listeners registered with the signal. On cancellation, the window fires its event at the end of Node's source signal dispatch, after dependent signals have aborted and before their listeners run.

Node marks its protected abort listeners with a private option. native-dom reads that option's symbol once from Node's `addAbortListener` and recognizes it through wrappers. For ordinary one-shot listeners it checks the direct caller with `util.getCallSites`. Undici 6 and 7 also need a check for their forwarded `abort` callback. Registration leaves the page's Error hooks alone.

A synthetic Node event goes through Node's internal `kHybridDispatch` entry point with a separate listener name, so Node sets the original event's target and passive state without reaching any cancellation listener. Node clears `currentTarget` between callbacks, so each callback gets its own dispatch.

The window's `Request` exposes a dependent signal made with `AbortSignal.any()`. Undici keeps its own controller for fetch, and its event fires synchronously during the source's abort, too early for the browser's listener order. Copies and clones keep their own dependent signals.

Undici can retain the signal in a finalization cell. The signal keeps Node's prototype, and the window stores its listeners in a weak map. Teardown removes the configurable methods even if the page called `Object.preventExtensions()`.

The realm's `AbortSignal.timeout` factory tracks signals weakly. A single abort listener can hold a whole VM until the timeout fires. Teardown detaches the finished realm's callbacks where Node can list them. If that removes the last listener, a one-shot worker callback keeps the timeout alive for any dependent `AbortSignal.any()`. The timer and other realms' listeners keep working.

### Retention diagnostic

With the retention flag (`NATIVE_DOM_VITEST_RETENTION=1`, [options](../options.md)), the managed pool passes the dispatched file and project root with the environment options. Only that file's `setupVM` installs the diagnostic, after successful environment setup. It checks references after window and VM disposal, even on a teardown error, before Vitest closes its module runner. This is a point-in-time observation, not a liveness test. There is no GC, finalizer, heap snapshot, IPC interception or change to worker retirement. Vitest's `detectAsyncLeaks` tracks async resources, but a process listener or function stored on a shared object needn't keep the event loop alive at all.

`realm-retention.ts` looks for the fresh realm's `Function.prototype` in a short prototype walk, skipping proxies. The connection is the prototype chain itself, so it doesn't establish where the function was created. The observer holds the prototype and callbacks weakly. On `newListener` it records bounded registration metadata, not errors or stack objects. At teardown it removes only its own observer, checks raw listeners (including the data property on `once` wrappers) and groups those still connected to this file. Earlier realms aren't counted again. At most 256 string-event registrations are traced per file, with up to 100 frames per stack and six package names. Asynchronous imports, optimized bundles and callbacks registered at several sites can obscure attribution.

It also checks the own property descriptors of `process.cwd`, `chdir`, `emit`, `reallyExit`, `fs.close`, `closeSync` and the `graceful-fs.queue` symbol on `fs`, where real suites kept realms alive. This doesn't invoke getters or infer who owns a wrapper from another changed property. It misses closures behind host functions, replaced prototypes, nested objects, module caches, other shared properties and references added after teardown. Code that inspects process listeners can see the observer. Its output is best effort, never a reason to fail a file or suppress a teardown error.

## Pool compatibility

On Node 24.19.0 with Vitest 5.1.2, VueUse's four `useDateFormat` timezone tests pass on `forks` and `vmForks`. On `threads` and `vmThreads`, Vitest exposes the project's `test.env.TZ` to the test, but `Date` uses the timezone the process started with. Set `TZ` before starting Vitest when all projects use that timezone, or use `vmForks` for project-specific timezones.

Reka UI's three Popper bundle tests select Vitest's Node environment and invoke Vite's config bundler inside the worker. On both VM pools the bundler rejects its plugin options. The same failure reproduces without a DOM.

Directus's login tests can finish while a Vue async component is still importing its dependencies. Vitest 5.1.2 then tries to resolve an external module after removing the file's worker state. The four tests pass, but their loaders reject after the file finishes. A two-file reproduction also fails on both VM pools with the node, happy-dom and jsdom environments.

## Why a realm per file

Most of a small test file's time is Vitest loading its module graph again in a fresh worker ([Vitest integration](vitest-integration.md)). Reusing a worker and resetting its state (the removed `reuseWorkers` option; see [Running files in one worker](vitest-integration.md#running-files-in-one-worker)) couldn't match a fresh worker's isolation: Vuetify and base-ui-solid failed tests a fresh worker passes. A realm per file keeps the worker, its compiled code and native-dom's native core, and gives the file fresh JavaScript globals, built-ins and modules, so nothing a file leaves behind reaches the next one.

Per realm, `setupVM` runs native-dom's runtime script (compiled once per worker) in the context, so the file's DOM classes, errors, arrays and promises are the realm's own. The realm's imports of `@native-dom/runtime` get that same instance through the runtime's code-cache loader. The realm also gets its own `DOMException` (Node's still pass `instanceof`) and a `FinalizationRegistry` whose pending cells teardown drops, since a callback that runs while Node frees the worker aborts the process. On Node 22, whose V8 has no `Symbol.dispose` or `Symbol.asyncDispose`, the realm's `Symbol` gets the host's, because Node defines them only on the host's. Lowered `using` declarations and Node's own disposables then work in the realm. Teardown closes the realm's window, which frees its native documents at once.

The worker loads the runtime to register the native core's pattern evaluator. The runtime loader keeps a weak reference to that compiled script. When the bundle hashes match, the first file takes a strong reference for the worker's remaining files. If the script was collected or the loader lacks this support, the worker compiles the source. Each file runs the factory in its own context. On a cache miss the first realm teardown writes the runtime's V8 code cache for later workers, since no window closes in the worker's own global.

Two worker-level references would keep every finished realm alive, and realm mode removes both:

- Vitest's vm executor reads `vm.SourceTextModule#namespace` from the worker's context, so V8 creates module namespaces there, with a map V8 never ages out once optimized realm code embeds it. `installRealmNamespaces` makes V8 create a realm module's namespace in the realm first (a helper module that imports it). Drop it once Vitest or Node creates namespaces in the module's context.
- Worker-wide native hooks: a realm's runtime doesn't replace the native core's pattern evaluator, and browser mode's command socket closes once idle instead of holding its module (and so the file's realm) for the rest of the worker.

On the realm-mode prototype (which predates `realmPool()`), wall time was 0.48-0.82x native-dom's default pool's on Preact, Umbraco.UI, VueUse and base-ui-solid, with the default's pass counts. A probe of 18 kinds of leftover state (globals, dependency module state, prototype patches, listeners, sheets, custom elements, timers, frames) saw none in the next file of the same worker.

## The memory bar

The bar: realm mode's peak PSS on each suite stays below Chromium browser mode's on the same machine, with realm mode's speed gain kept, through implementation changes only. That means no V8 flags or options, and no user configuration such as `vmMemoryLimit`. Low memory use is a priority for native-dom, so a mode that gives it up for speed would be the wrong trade. The hints below are V8 hints, not V8 flags: flags are process-wide settings that belong to the user.

Without help, realm mode misses it by far. On the prototype, before `realmPool()`, base-ui-solid peaked at 7.2-7.6 GB against Chromium's ~3072 MB. A finished realm is garbage V8 must find, and Node never tells V8 that a vm context has gone, as Blink does when a frame goes. V8 sizes its next mark-compact from the heap left after the last one, which includes the realm still running then, so dead realms pile up to 1-3 GB per worker.

## The memory hints

`realm-gc.ts` sends V8 hints at a realm's setup and teardown and from a GC observer. Each one is skipped where the binding or the runtime lacks what it needs, and none can fail a test. "Live heap" is the used heap when the last major GC's observer entry arrived.

1. **Dispose notification** (large heaps). At a teardown with the worker's used heap at least 256 MB and 32 MB over the live heap, native-core's `v8DisposeContext` calls `Isolate::ContextDisposedNotification` with the finished realm's context entered, as Blink does for a main frame. V8 empties the context's retained-maps list, resets the old-generation limit and wakes its memory reducer, so the next mark-compact comes soon and finds the realm dead. A notification per file instead cost 4x on a 400 MB live heap.
2. **Heap cap** (the fallback). Where `v8DisposeContext` can't reach V8's API it returns false (or the binding lacks it). At the same teardowns the cap then starts V8's regular incremental marking once the used heap is 1.25x the live heap, at most once per major GC. The marking comes from `v8StartMarking`: an external-memory report past V8's soft limit, taken back at once, through public N-API, so it works everywhere.
3. **Small-heap marking.** Below 256 MB the notification raises the limit V8 has tightened, so a teardown starts the same marking once the used heap is 48 MB over the live heap. V8 would otherwise wait 8-10 files per worker.
4. **Early marking.** A worker's peak comes inside its heavy files (10-24 s each on base-ui-solid), where teardown hints act too late. From the worker's first realm on, a GC observer starts the marking once the used heap is 1.5x the live heap and above 128 MB, at most once per major GC.
5. **Pool release.** V8 keeps the pages a mark-compact frees resident in its page pool until a memory-reducing GC, which a busy worker rarely reaches. A worker whose heap shrank after its heavy files kept its high-water mark resident. At a teardown, once the committed heap is 64 MB under its high-water mark since the last release, `v8MemoryPressure` sends moderate memory pressure, and V8 starts a reduce-memory marking that frees the pool. This hint is skipped while one of the markings above is pending, since V8 ignores it then.

Every external-memory report is checked against V8's hard limit, because a report past it runs a full GC at once. A report is made only with a heap limit of at least 1 GiB and the external memory plus three reports under half of it.

`v8DisposeContext` and `v8MemoryPressure` look up V8's C++ API in the running Node with `dlsym` (Itanium manglings, present in Node 22's and 24's exports on Linux; macOS uses the same lookup through `RTLD_DEFAULT`). Windows builds compile the lookup out, so there they return false and the cap stands in. A test binary isn't Node, so native-core's unit test checks the missing-symbol path. `@native-dom/vitest`'s tests check the decisions with a fake binding, including a dispose function that returns false or throws.

## Per-file setup

Each file's context runs the whole runtime script again. Every class, prototype and accessor table is the realm's own, so a file's prototype changes stay in its file and `instanceof` holds in the context. That is most of realm mode's setup, about 15 ms per file on Preact against happy-dom's 2 ms, because happy-dom shares its classes across a worker's windows. What is not per realm is done once per worker:

- Data that comes out the same in every realm is computed once per worker. The worker hands the runtime a cache under `Symbol.for("native-dom.realm-shared-data")` on the context's global while the runtime script runs, then deletes it. Values are JSON, copied in the worker's realm, so the cache keeps no finished file's context alive. It holds the CSS attribute table (property name and accessor names). Deriving those names with a regular expression was half of `defineStyleAttributes`. The loop indexes the cached rows and aliases directly. Each realm still builds its own getter and setter for each property.
- The environment reads only `Window` from the public entry point and the exports of `internal.js`. The loader resolves those names once per worker and populates that smaller object per file. Test imports still see the full export array on their own context.
- Vitest 5.0's read-only-global fix walks the worker's global for accessors with setters and looks up only those on the context's global, instead of every key through the context's interceptors.

These cut Vitest's per-file `environmentLoad` by about 11% on Preact and 6% on radix-ui (8f0f758, release binding with layout, before `realmPool()`), with whole-run wall and CPU within the noise. The rest of the setup is the runtime's own classes and accessors, built once per realm.

The accessors themselves can't be made lazy. Interface objects are data properties of the window, so a prototype is reachable before any instance exists, and a lazy install would show in `Object.getOwnPropertyNames` and in enumeration order. Skipping the global restore at a realm's teardown (about 0.15 ms per file) was rejected, because code that runs in the context after teardown would see a closed window's members.

## Unhandled rejections

A promise a listener or timer callback returns is reported at its window when it rejects unhandled (`unhandledrejection`, as in Chromium), by intercepting Node's `process.emit("unhandledRejection")`. The worker's process outlives every realm, so a wrapper the runtime made in a realm would be a function of that realm on the worker's process. Each file's runtime would wrap the previous file's wrapper, and the chain would keep every finished file's context alive. Realm mode instead installs one wrapper per worker, in the worker's realm (`node/realm.ts`), and hands each realm's runtime a port under `Symbol.for("native-dom.realm-rejections")` while its script runs. The runtime registers each returned promise with its report function through the port, and disposal drops that function. Keying the function by the promise alone isn't enough, because a returned promise can be the host's (`fetch`, `timers/promises`) and outlive the realm. The wrapper is never removed, so a library that wraps `process.emit` after it (signal-exit) keeps its own.

A returned promise that rejects after its realm's disposal goes to Node's listeners without running any of the finished realm's code. Vitest reports it as an unhandled error, which can name the file running at that point. A wrapper in the realm would throw there instead (the main window's members are gone from the realm's global by then), and the host would get a `TypeError`. A window that doesn't report to the host (a `new Window()` a test made) doesn't keep such a late rejection from the host.

## Effect of the hints

On base-ui-solid, the prototype with all five hints peaked at a median of 2614 MB of PSS over 13 runs (all at most 2834 MB), against Chromium's ~3072 MB, and Preact at 908 MB against ~1085 MB (release binding with layout, Node 22.23.5; before `realmPool()`). Without the dispose notification, base-ui-solid reached 3174-3976 MB, so the fallback alone doesn't meet the bar there. The early marking and pool release add about 0.5% wall and 1.8% CPU on base-ui-solid. The small-heap marking costs about 1-3% wall on Preact. Measurements, including later ones with `realmPool()`, are in [benchmarks](../benchmarks.md#realm-mode).

## Known gaps

- The fallback alone doesn't meet the bar on base-ui-solid (above). It applies on Windows, which wasn't measured, and on a Node whose V8 lacks the symbols.
- macOS wasn't run. The lookup is the same code path, and the release workflow's macOS smoke job prints whether `v8MemoryPressure` reaches V8 (`test:binding`).
- A marking V8 starts on its own can swallow a pool-release hint. That pool then waits for the next 64 MB drop.
- The GC observer runs when the event loop turns, so a long synchronous stretch inside a file isn't capped until it yields.
- `URL`, `Blob`, `File` and `Request` subclasses in a realm's runtime tie the worker's constructors to the realm's prototypes, which delays a realm's release by two mark-compacts. This is kept because the window's classes extend Node's so that Node's APIs accept their instances ([One Blob](environments.md#one-blob)).
- Host objects a file leaves open can keep its realm alive for the rest of the worker: an msw `BroadcastChannel` that is never closed, or an undici `Request` whose finalizer holds the realm's objects. On Supabase Studio no realm was freed and the suite ran out of memory. Since bda5712 the pool closes them at teardown, and the `NATIVE_DOM_REALM_LEAK` warning names a file whose realm still stays alive.
- About 700-800 MB of non-V8 anonymous memory (the mimalloc arena, glibc thread arenas) is flat over a base-ui-solid run and untouched here.
- Vitest's own vm pool caveats apply. Per its docs, Node built-ins and modules loaded outside the context are the worker's, so `instanceof` across the boundary can differ.
