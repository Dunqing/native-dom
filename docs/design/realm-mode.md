# Realm mode

Realm mode runs each test file in its own realm (a vm context) inside a worker that Vitest
keeps for many files, the way Chromium's browser mode gives each file a fresh iframe in one
page. Native-dom's environment implements Vitest's `setupVM` for Vitest's `vmThreads` and
`vmForks` and for the managed `realmPool()`. `nativeDom()` and `nativeDomBrowser()` make
`realmPool()` the pool of a native-dom project that sets none, and `@native-dom/vitest` adds
no option of its own: a pool the project sets opts out (user decision 2026-12-14, replacing
2026-12-11's opt-in landing). Code: `packages/vitest/src/node/environment.ts` (`setupVM`),
`realm.ts` (the per-realm runtime), `realm-gc.ts` (the memory hints) and native-core's
`v8_hints.rs`.

Vitest reuses the worker's config object across VM runs. `nativeDomBrowser()` keeps that
object in place for `vi.setConfig()` and gives the browser client and `server.config`
the same file-local `browser` settings, including a copy of the viewport. Realm disposal
restores the original `config.browser` even when a file only collects tests. Otherwise the
worker keeps the guest object and the next file inherits changes such as an action timeout.

## Managed forks

The experimental `realmPool()`, exported by `@native-dom/vitest/config` and
`@native-dom/vitest/browser`, is a Vitest 5 pool initializer. Set `test.pool` to
`realmPool()` alongside `nativeDom()` or `nativeDomBrowser()`, or let either plugin set it
when the project sets no pool. It started with browser mode, where a realm per file matches
Chromium's iframe per file; regular projects get the same isolation as Vitest's `vmForks`.
Files in one fork share the worker's `process` (env, listeners, `cwd()`), Node's built-in
modules and native addons. This keeps the choice on Vitest's pool setting. A CLI pool override takes
precedence. Either plugin enables worker reuse for this pool only, after Vitest resolves
overrides.
An explicit `isolate: true` still gives each file a new worker. For a single project,
when Vitest reports that the worker count was implicit, the plugin limits it to four.
Vitest 5.0 can't identify explicit worker counts, and projects in one sequence group
must have the same count, so those cases retain Vitest's count.

For Vitest's built-in `node` environment, `realmPool()` uses a fresh `ForksPoolWorker`
per file. A VM would give the file a different `Error` constructor from Node built-ins
such as `node:fs`. Vitest resolves the environment before scheduling, including file
docblocks. The pool refuses reuse across environments and replaces the Node fork even
between files in a single run or collection batch. Only the child sees `pool: "forks"`
and `isolate: true`; the project keeps its scheduling settings.

For VM environments the pool delegates process creation, IPC, termination and stream handling
to Vitest's `VmForksPoolWorker`. Vitest schedules the custom pool by its own name, but the
start request sent to the child identifies its actual pool (`vmForks`). This gives
worker-scoped fixtures file scope. With the custom name inside the worker, Vitest
defers their cleanup to process exit and keeps a callback from every realm alive,
even in files without worker fixtures. Replacement forks reuse the same request.
Each run or collection request carries one file and an internal
environment option. Under this option native-dom uses a `DONT_CONTEXTIFY` context
with Node globals, lazy loading and per-file shadowing as in Vitest's Node environment.
The context is its own global. The same runtime loader, window disposal and worker
rejection hook apply. The hints below remain confined to the built-in VM pools.

Node can keep a listening `MessagePort` alive even after the `MessageChannel`
that created it is gone. Track each endpoint weakly so unused ports can still
be collected during a file. A transfer creates a new endpoint, so the realm's
`structuredClone` reports ports it encounters while restoring prototypes. This
doesn't intercept worker channels, imports from `node:worker_threads` or ports
received over a message. Before closing the tracked ports, remove the disposed
realm's listeners. Node reports closure asynchronously, after the window is gone,
and other listeners still need that notification.

The worker reports RSS at native-dom teardown. Vitest reports used heap after
running the file. Each fork gets a share of 600 MiB RSS and 400 MiB heap. Its
usage is the larger fraction of the two, so 450 MiB RSS and 200 MiB heap use
three quarters of a share. At one share, the pool checks the sum of the latest
reports from live forks. If the sum is below one share per reporting fork, the
busy fork can keep its compiled modules for another file. At 1.5 shares (900 MiB
RSS or 600 MiB heap) it always retires. A single worker retires at one share.

Only forks reporting both metrics participate. An explicit `vmMemoryLimit` selects
fixed per-fork limits of 600 MiB RSS and the specified heap size. Setting the default
heap size explicitly still disables borrowing. An environment
error also retires the fork. These checks happen between files. Workers can grow
while running a file, and the parent process has its own memory cost.
Vitest may start another worker before the old one exits, so the pool holds new
starts during retirement. When Vitest batches files on one worker, the pool sends
them individually and handles the stop and start handshakes within that task. This
gives each file a fresh context even at `maxWorkers: 1`, and a new process when the
preceding file reached a threshold. The pool reports intermediate errors to Vitest
before continuing.

Process exit releases Node and native memory together. It also discards the worker's
module caches, which makes the frequency of restarts a performance tradeoff. The
[isolation study](https://github.com/Dunqing/native-dom/blob/299510aab/research/isolation-approach/FINDINGS.md)
motivated the initial thresholds. The [Node 26 budget sweep](https://github.com/Dunqing/native-dom/blob/8b31aa63e/research/realm-bytecode-node26/BUDGET.md)
identified 1,024 MiB RSS and 768 MiB heap as a candidate for reducing restarts.
Keep 600/400 as the default: larger shares helped Directus but took Base UI Solid
from below Chromium's peak PSS to above it without reducing wall time beyond the
variation between identical runs. Neither threshold controls memory within a file.

The [realm lifetime study](https://github.com/Dunqing/native-dom/blob/9e2a4bd8d/research/realm-first-major/FINDINGS.md)
found additional roots in process-wide dependency hooks. The pool keeps per-file module
exports, process listeners and DOM subclasses intact. The lifetime study's diagnostic
patches changed observable behavior.

### Retention diagnostic

With [the retention flag](../../packages/vitest/README.md#finding-references-to-finished-realms),
the managed pool passes the dispatched file and project root with the environment
options. Only that file's `setupVM` installs the diagnostic, after successful
environment setup. It checks references after window and VM disposal, even on a
teardown error, before Vitest closes its module runner. This is a point-in-time
observation, not a liveness test. There is no GC, finalizer, heap snapshot, IPC
interception or change to worker retirement. Vitest's `detectAsyncLeaks` tracks
async resources; a process listener or function stored on a shared object needn't
keep the event loop alive at all.

`realm-retention.ts` checks for the fresh realm's `Function.prototype` in a short
prototype walk, skipping proxies. The connection is the prototype chain itself;
it doesn't establish the function's creation site. The observer holds the
prototype and callbacks weakly. On `newListener` it records bounded registration
metadata, not errors or stack objects. At teardown it removes only its own
observer, checks raw listeners (including the data property on `once` wrappers)
and groups those still connected to this file. Earlier realms aren't counted
again. At most 256 string-event registrations are traced per file, with up to
100 frames per stack and six package names. Asynchronous imports, optimized
bundles and callbacks registered at multiple sites can obscure attribution.

The [lifetime observations](https://github.com/Dunqing/native-dom/blob/634fda13a/research/realm-balanced/FINDINGS.md) motivated
checking own property descriptors of `process.cwd`, `chdir`, `emit`, `reallyExit`,
`fs.close`, `closeSync` and the `graceful-fs.queue` symbol on `fs`. This doesn't
invoke getters or infer ownership of a wrapper from another changed property.
It misses closures behind host functions, replaced prototypes, nested objects,
module caches, other shared properties and references added after teardown.
The observer is itself visible to code inspecting process listeners. Its output
is best effort, never a reason to fail a file or suppress a teardown error.

### Controller signals

A window's `AbortController` keeps Node's signal so that fetch and
`AbortSignal.any()` can follow its cancellation. Its signal uses the window's
event listeners for script dispatch. A synthetic `abort` fires those listeners
without aborting requests or removing DOM listeners registered with the signal.
Node's own subscriptions stay on the underlying signal.

Node marks protected abort listeners with a private option. We obtain its
symbol once from Node's `addAbortListener` and recognize it through wrappers.
For ordinary one-shot listeners we check the direct caller with
`util.getCallSites`. Undici 6 and 7 also need a check for their forwarded
`abort` callback. Registration leaves the page's Error hooks alone.

For a synthetic Node event we use Node's internal `kHybridDispatch` entry
point with a separate listener name. This lets Node set the original event's
target and passive state without reaching any cancellation listeners. Node
clears currentTarget between callbacks, so each callback has its own dispatch.

The window registers its abort event as the last step of Node's source signal
dispatch. At that point the dependent signals are already aborted and their
listeners have yet to run.

The window's Request exposes a dependent signal via `AbortSignal.any()`.
Undici keeps its own controller for fetch. Its event fires synchronously
during abort of the source, too early for the browser's listener order.
Copies and clones keep their own dependent signals.

Undici can retain the signal in a finalization cell. Its prototype stays with
Node. The DOM listener table lives in a weak map and VM teardown removes the
configurable methods even if the page called `Object.preventExtensions()`.

### Timeout signals

Node keeps a timeout signal with abort listeners alive until it fires. Even the
runtime's one callback for DOM listeners registered with `{ signal }` keeps its
whole VM alive. Each VM gets a local `AbortSignal.timeout` that records weak
references to its signals. The factory closes over no VM objects: a library can
keep the factory after teardown.

Teardown removes callbacks belonging to the finished VM, not those of the worker
or another VM. If it removes the last listener, it leaves a one-shot worker
callback instead. Node can otherwise collect the timeout source before a live
`AbortSignal.any()` that follows it aborts. This keeps the original timer, not
the VM. Listener ownership is best effort: a revoked proxy, for example, can
prevent Node from listing a signal's listeners. That must not stop VM disposal.

## Pool compatibility

On Node 24.19.0 with Vitest 5.1.2, VueUse's four `useDateFormat` timezone tests
pass on `forks` and `vmForks`. On `threads` and `vmThreads`, Vitest exposes the
project's `test.env.TZ` to the test, but `Date` uses the timezone the process
started with. Set `TZ` before starting Vitest when all projects use that timezone,
or use `vmForks` for project-specific timezones.

Reka UI's three Popper bundle tests select Vitest's Node environment and invoke
Vite's config bundler inside the worker. On both VM pools the bundler rejects its
plugin options. The same failure reproduces without a DOM.
[Standalone pool controls](https://github.com/Dunqing/native-dom/tree/ee8e4812a/research/realm-exceptions)

Directus's login tests can finish while a Vue async component is still importing its
dependencies. Vitest 5.1.2 then tries to resolve an external module after removing the
file's worker state. The four tests pass, but their loaders reject after the file finishes.
The [two-file reproduction](https://github.com/Dunqing/native-dom/tree/34b266cc7/research/realm-exceptions/late-import)
also fails on both VM pools with the node, happy-dom and jsdom environments.

## Why a realm per file

Most of a small test file's time is Vitest loading its module graph again in a fresh worker
([Vitest integration](vitest-integration.md)). Reusing a worker and resetting its state
(`reuseWorkers`, removed: see [Engine defaults](defaults.md)) couldn't match a fresh worker's
isolation: Vuetify and base-ui-solid failed tests a fresh worker passes. A realm per file
keeps the worker, its compiled code and native-dom's native core, and gives the file fresh
JavaScript globals, built-ins and modules, so nothing a file leaves behind reaches the next
one.

Per realm, `setupVM` runs native-dom's runtime script (compiled once per worker) in the
context, so the file's DOM classes, errors, arrays and promises are the realm's own; the
realm's imports of `@native-dom/runtime` get that same instance through the runtime's
code-cache loader. The realm also gets its own `DOMException` (Node's still pass
`instanceof`) and a `FinalizationRegistry` whose pending cells teardown drops, since a
callback that runs while Node frees the worker aborts the process. On Node 22, whose V8 has
no `Symbol.dispose` or `Symbol.asyncDispose`, the realm's `Symbol` gets the host's (Node
defines them on the host's only), so lowered `using` declarations and Node's own disposables
work in the realm. Teardown closes the realm's window, which frees its native documents at
once.

Vitest calls environment teardown after the file's tests and hooks finish, then closes
the VM's module runner. An application that starts a dynamic import without returning
its promise can still be running at either step. Tests that need that work await it
before teardown. The environment doesn't drain imports for every file. Vitest's
`vi.dynamicImportSettled()` waits at least one timer turn and scans the module graph,
and a module can wait indefinitely for an application signal. Rejections from late
work still belong in Vitest's error report.

The worker loads the runtime to register the native core's pattern evaluator.
The runtime loader keeps a weak reference to that compiled script. When the
bundle hashes match, the first file takes a strong reference for the worker's
remaining files. If the script was collected or the loader lacks this support,
the worker compiles the source. Each file runs the factory in its own context.
On a cache miss the first realm teardown writes the runtime's V8 code cache
for subsequent workers, since no window closes in the worker's own global.

Two worker-level references would keep every finished realm alive, and realm mode removes
both:

- Vitest's vm executor reads `vm.SourceTextModule#namespace` from the worker's context, so
  V8 creates module namespaces there, with a map V8 never ages out once optimized realm
  code embeds it. `installRealmNamespaces` makes V8 create a realm module's namespace in
  the realm first (a helper module that imports it). Drop it once Vitest or Node creates
  namespaces in the module's context.
- Worker-wide native hooks: a realm's runtime doesn't replace the native core's pattern
  evaluator, and browser mode's command socket closes once idle instead of holding its
  module (and so the file's realm) for the rest of the worker.

Measured on the realm-mode prototype (research branch `wip/perf-2-t556`, 923b30e; Node
22.23.5, 4 vCPU, 8 interleaved rounds, base-ui-solid 3), wall time against native-dom's
default pool: Preact 0.54x, Umbraco.UI 0.63x, VueUse 0.48x, base-ui-solid 0.82x, with the
default's pass counts (VueUse passes one test more, as in Chromium). Isolation: a probe of
18 kinds of leftover state (globals, dependency module state, prototype patches, listeners,
sheets, custom elements, timers, frames) saw none in the next file of the same worker.

## The memory bar

The bar (user decision 2026-12-10): realm mode's peak PSS on each suite stays below
Chromium browser mode's on the same machine, with realm mode's speed gain kept, through
implementation changes only: no V8 flags or options, and no user configuration such as
`vmMemoryLimit`.

Without help, realm mode misses it by far: base-ui-solid peaked at 7.2-7.6 GB against
Chromium's ~3072 MB. A finished realm is garbage V8 must find, and Node never tells V8 that
a vm context has gone, as Blink does when a frame goes; V8 sizes its next mark-compact from
the heap left after the last one, which includes the realm still running then, so dead
realms pile up to 1-3 GB per worker.

## The memory hints

`realm-gc.ts` sends V8 hints at a realm's setup and teardown and from a GC observer. Each
one is skipped where the binding or the runtime lacks what it needs, and none can fail a
test. "Live heap" is the used heap when the last major GC's observer entry arrived.

1. **Dispose notification** (large heaps). At a teardown with the worker's used heap at
   least 256 MB and 32 MB over the live heap, native-core's `v8DisposeContext` calls
   `Isolate::ContextDisposedNotification` with the finished realm's context entered, as
   Blink does for a main frame. V8 empties the context's retained-maps list, resets the
   old-generation limit and wakes its memory reducer, so the next mark-compact comes soon
   and finds the realm dead. A notification per file instead cost 4x on a 400 MB live heap.
2. **Heap cap** (the fallback). Where `v8DisposeContext` can't reach V8's API it returns
   false (or the binding lacks it), and at the same teardowns the cap starts V8's regular
   incremental marking once the used heap is 1.25x the live heap, at most once per major
   GC. The marking comes from `v8StartMarking`: an external-memory report past V8's soft
   limit, taken back at once, through public N-API, so it works everywhere.
3. **Small-heap marking.** Below 256 MB the notification raises the limit V8 has
   tightened, so a teardown starts the same marking once the used heap is 48 MB over the
   live heap; V8 would otherwise wait 8-10 files per worker.
4. **Early marking.** A worker's peak comes inside its heavy files (10-24 s each on
   base-ui-solid), where teardown hints act too late. From the worker's first realm on, a
   GC observer starts the marking once the used heap is 1.5x the live heap and above
   128 MB, at most once per major GC.
5. **Pool release.** V8 keeps the pages a mark-compact frees resident in its page pool
   until a memory-reducing GC, which a busy worker rarely reaches: a worker whose heap
   shrank after its heavy files kept its high-water resident. At a teardown, once the
   committed heap is 64 MB under its high-water since the last release, `v8MemoryPressure`
   sends moderate memory pressure; V8 starts a reduce-memory marking that frees the pool.
   Not while one of the markings above is pending, since V8 ignores the hint then.

Every external-memory report is checked against V8's hard limit (a report past it runs a
full GC at once): only with a heap limit of at least 1 GiB and the external memory plus
three reports under half of it.

`v8DisposeContext` and `v8MemoryPressure` look up V8's C++ API in the running Node with
`dlsym` (Itanium manglings, present in Node 22's and 24's exports on Linux; macOS uses the
same lookup through `RTLD_DEFAULT`). Windows builds compile the lookup out, so there they
return false and the cap stands in. A test binary isn't Node, so native-core's unit test
checks the missing-symbol path; `@native-dom/vitest`'s tests check the decisions with a
fake binding, including a dispose function that returns false or throws.

## Per-file setup

Each file's context runs the whole runtime script again: every class, prototype and
accessor table is the realm's own, so a file's prototype changes stay in its file and
`instanceof` holds in the context. That is most of realm mode's setup, about 15 ms per file
on Preact against happy-dom's 2 ms (t609); happy-dom shares its classes across a worker's
windows. t611 cut what is not per realm:

- Data that comes out the same in every realm is computed once per worker: the worker hands
  the runtime a cache under `Symbol.for("native-dom.realm-shared-data")` on the context's
  global while the runtime script runs, then deletes it. Values are JSON, copied in the
  worker's realm, so the cache keeps no finished file's context alive. It holds the CSS
  attribute table (property name and accessor names); deriving those names with a regular
  expression was half of `defineStyleAttributes`. The loop indexes the cached rows and
  aliases directly. Each realm still builds its own getter and setter for each property.
- The environment reads only `Window` from the public entry point and the exports of
  `internal.js`. The loader resolves those names once per worker and populates that smaller
  object per file. Test imports still see the full export array on their own context.
- Vitest 5.0's read-only-global fix walks the worker's global for accessors with setters and
  looks up only those on the context's global, instead of every key through the context's
  interceptors.

Measured on `8f0f758` against the change, release `--features layout` binding, 3 interleaved
rounds and an A/A side: Vitest's per-file `environmentLoad` fell about 11% on Preact (33.6 to
29.9 ms mean; A/A 0.95) and 6% on radix-ui (31.3 to 29.3 ms; A/A 0.99). Whole-run wall and
CPU didn't move beyond the noise. Realm mode stays behind happy-dom on vmThreads: Preact 1.17x
wall and 1.33x CPU, radix-ui 1.06x and 1.09x (1.07x CPU per passed test). The rest of the
setup is the runtime's own classes and accessors, built once per realm.

The accessors themselves can't be made lazy: interface objects are data properties of the
window, so a prototype is reachable before any instance exists, and a lazy install would
show in `Object.getOwnPropertyNames` and in enumeration order. Skipping the global restore
at a realm's teardown (about 0.15 ms per file) was dropped: code that runs in the context
after teardown would see a closed window's members.

## Unhandled rejections

A promise a listener or timer callback returns is reported at its window when it rejects
unhandled (`unhandledrejection`, as in Chromium), by intercepting Node's
`process.emit("unhandledRejection")`. The worker's process outlives every realm, so a
wrapper the runtime made in a realm would be a function of that realm on the worker's
process: each file's runtime wrapped the previous file's wrapper, and the chain kept every
finished file's context alive (t620). Realm mode instead installs one wrapper per worker, in
the worker's realm (`node/realm.ts`), and hands each realm's runtime a port under
`Symbol.for("native-dom.realm-rejections")` while its script runs. The runtime registers each
returned promise with its report function through the port, and disposal drops that
function: a returned promise can be the host's (`fetch`, `timers/promises`) and outlive the
realm, so keying the function by the promise alone isn't enough. The wrapper is never
removed, so a library that wraps `process.emit` after it (signal-exit) keeps its own.

A returned promise that rejects after its realm's disposal goes to Node's listeners without
running any of the finished realm's code: Vitest reports it as an unhandled error, which can
name the file running at that point. Before, the realm's own wrapper ran and threw (the
main window's members are gone from the realm's global by then), so the host got a
`TypeError` instead. A window that doesn't report to the host (a `new Window()` a test
made) no longer keeps such a late rejection from the host.

## Measurements

Peak PSS of the whole Vitest process tree, release `--features layout` binding, Node
22.23.5, 4 vCPU; pass counts were the default's on every run (base-ui-solid 10163 passed
and 6 failed, Preact 1485).

| Suite         | Side                         | Peak PSS                                      | Code (research branch)    |
| ------------- | ---------------------------- | --------------------------------------------- | ------------------------- |
| base-ui-solid | Chromium browser mode        | ~3072 MB                                      | reused baseline           |
| base-ui-solid | realm, no hints              | 7.2-7.6 GB                                    | `wip/perf-2-t571` (a1)    |
| base-ui-solid | realm, all hints             | 2614 MB median (2473-2759), 13 runs ≤ 2834 MB | `wip/perf-2-t578` 6f5a2e0 |
| base-ui-solid | realm, without hints 4 and 5 | 2833 MB median (2633-3002)                    | `wip/perf-2-t578` 6f5a2e0 |
| base-ui-solid | realm, hints 2-3 only (no 1) | 3174-3976 MB                                  | `wip/perf-2-t576` eb25b8c |
| Preact        | Chromium browser mode        | ~1085 MB                                      | reused baseline           |
| Preact        | realm, all hints             | 908 MB median (max 967)                       | `wip/perf-2-t578` 6f5a2e0 |
| Preact        | realm, hints 2-3 only (no 1) | 926 MB median (909-950)                       | `wip/perf-2-t576` eb25b8c |

Costs: hints 4 and 5 add about 0.5% wall and 1.8% CPU on base-ui-solid (173.5 against
172.6 s median) and nothing measurable on Preact (6.9 s both); the small-heap marking costs
about 1-3% wall on Preact. base-ui-solid's mean PSS fell 25% with hints 4 and 5 (1840
against 2437 MB). Wall times on that machine were about 20% above earlier runs, so compare
within a row's run only.

Umbraco.UI met the bar before the hints (1352 against Chromium's 1486 MB, t556 prototype);
VueUse has no Chromium memory number yet.

## Known gaps

- The fallback alone doesn't meet the bar on base-ui-solid (above). It applies on Windows,
  which wasn't measured, and on a Node whose V8 lacks the symbols.
- macOS wasn't run: the lookup is the same code path, and the release workflow's macOS
  smoke job prints whether `v8MemoryPressure` reaches V8 (`test:binding`).
- A marking V8 starts on its own can swallow a pool-release hint; that pool waits for the
  next 64 MB drop.
- The GC observer runs when the event loop turns, so a long synchronous stretch inside a
  file isn't capped until it yields.
- `URL`, `Blob`, `File` and `Request` subclasses in a realm's runtime tie the worker's
  constructors to the realm's prototypes, which delays a realm's release by two
  mark-compacts (user decision 2026-12-10: kept).
- About 700-800 MB of non-V8 anonymous memory (the mimalloc arena, glibc thread arenas)
  is flat over a base-ui-solid run and untouched here.
- Vitest's own vm pool caveats apply (its docs: Node built-ins and modules loaded outside
  the context are the worker's, so `instanceof` across the boundary can differ).
