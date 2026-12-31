# What real suites leave open in realmPool() workers (t985)

**Answer: real suites hardly do this.** Across 11 Vitest suites, 4,841 files ran on `realmPool()` workers. No file left a listening server, a client socket, a UDP socket, an fs watcher, a child process or a ref'd `node:timers` timer. No leftover caused a failure or an unhandled error in a later file, and no failure under `realmPool()` traces back to one. What files did leave:

- **Lexical:** an idle, unref'd worker thread from `@prettier/sync` (through `make-synchronized`) in 137 of 317 files.
- **Element Web and Trilium:** unref'd `AbortSignal.timeout` timers in 3 files.
- **native-dom itself:** its CSS animation-tick timer, which can fire after the realm's teardown.

Recommendation: don't add a teardown close. Change nothing in the pool, add a Known gaps note for libraries that keep a worker thread per module instance, and open one small native-dom fix task for the animation tick (see [Recommendation](#recommendation)).

## Setup

- native-dom `dab0f4b` (main at the start) with the unlanded measuring patch `packages/vitest/src/node/realm-t985.ts` on `wip/perf-2-t985`, built with a release binding and installed from packed tarballs by monitor-native-dom's harness (`76cb650`).
- Node 22.24.0, except n8n (Node 24.24.0, `/opt/node24`; n8n needs 24.9+ on vm pools) and GitButler (its pnpm `devEngines` runs Node 24.24.0).
- Each suite ran once on `realmPool()` (`--env=ND_COMPARE_POOL=realm`, with the patch) and once on `--pool=forks` (without the patch' effect: it only acts in `setupVM`), `--runs=1 --warmup=0`, known failures skipped as the harness does. 4 vCPUs, 15 GB.
- Suite pins are the harness's (`benchmarks/realworld-repos.json`): VueUse `6680e578` (Vitest 5.1.0), TanStack Query `635aad6` (5.0.5), Element Plus `d97102f4` (5.1.0), Lexical `b753a6ad` (5.0.1), Chatwoot `829c3ab2` (5.1.2), Trilium `11f3e3fe` (5.1.2), Directus `d1ce52c6` (5.1.2), Element Web `2673d3f7` (5.1.2), GitButler `996a89a6` (5.1.2), n8n `0aa1436b` (5.0.1).

### The measuring patch

`realm-t985.ts`, enabled by `NATIVE_DOM_T985_OUT=<dir>`, closes nothing. One `async_hooks` hook per worker records every timer, handle and worker-thread resource (`Timeout`, `TCPWRAP`, `TCPSERVERWRAP`, `PIPEWRAP`, `UDPWRAP`, `FSEVENTWRAP`, `STATWATCHER`, `PROCESSWRAP`, `WORKER`, `MESSAGEPORT`, `SIGNALWRAP`, `TLSWRAP`, `FILEHANDLE`, `DNSCHANNEL`, `Immediate` and others) created while a realm file runs, or by a callback of a finished file's resource. For each one it keeps the creation stack. Request wraps and promises aren't recorded; promises only carry a finished file's context forward.

At teardown (after `detector.finish`), and again 300 ms later so that handles a file closed in `afterAll` are gone, it logs:

- each recorded resource still alive: its kind, whether it's ref'd, its address, pid or delay, and its owner (the first stack frame outside Node, Vite, Vitest and native-dom: a package, or a project file and line);
- the `process._getActiveHandles()` diff against the file's start.

`before` hooks log when a finished file's resource runs a callback, and in which later file (or between files). `uncaughtExceptionMonitor` logs errors thrown from such callbacks. A per-worker log gives the file order, so whether another file ran after a leaving file is known. `net.Server.prototype.listen` is wrapped to keep the caller's stack, because a listening handle is created a tick later and its own stack names no caller.

These are classed as worker or Vitest infrastructure, never as a file's leftovers:

- stdio pipes: the file was the first to touch `process.stdin` or `stdout`, for example by importing `node:process`;
- undici/fetch keep-alive sockets and timers;
- DNS channels;
- Node's own HTTP internals (`resetCache`, `checkConnections`);
- `FileHandle`s waiting for GC;
- anything whose stack has no frame outside Node, Vite, Vitest or native-dom.

**Validation on the probe.** The probe is `research/t985/probe/`: the leftover probe's files plus a clean DOM file, a file that opens everything and closes it in `afterAll`, and a file with unref'd things. It ran in one worker. The patch reported every kind the probe leaves:

- the HTTP and TCP servers, with the owning test line;
- the client socket and the server-side socket;
- UDP, the child process, the worker thread and its ports, the FSWatcher and the `node:timers` interval;
- in the unref'd file: the unref'd server, the unref'd worker, the unref'd interval, the 5 s timeout, the `fs.watchFile` StatWatcher and the `MessagePort` with a listener.

It reported nothing of the file's own for the clean file. For the file that closes everything, it reported only undici's `onTick` timer and Node's `resetCache` timer. It logged a1's timer, socket, watcher and worker callbacks running in each later file, and c1's `late error from c1` thrown during c2. The window's timers don't show up: realm disposal clears them. Data: `probe/validation.jsonl`, `probe/validation-vitest.log`.

**Cost of the patch.** On Trilium, the realm side took 102 and 113 s with the patch against 95 s without it. The patch also made three timing-sensitive Trilium tests fail (`Button.spec.tsx`, `TaskDueDate.spec.tsx`, `TaskReminder.spec.tsx`). They pass without the patch and when run alone, so they are not counted as realm failures. Timings in this report come from patched runs, except where a row says otherwise, and are not a pool comparison.

## Results

Counts are per suite run. "Files run in realm" is native-dom files under `realmPool()`; both pools ran the same number of native-dom files (`ndSetups`). Files on the `node` environment are run by `realmPool()` in a fresh fork and aren't covered by the patch. Element Web has 116 such files (813 in all, per the harness catalog). The other suites run all their test files on native-dom.

"Left something" counts files that left a user-owned resource alive 300 ms after teardown, by kind. Every such file had another file run after it on the same worker, except one Lexical file. "Active later" counts leftovers whose callback ran during a later file. "Failures caused" counts failures or unhandled errors traced to a leftover.

| Suite                | Workers | Files run in realm | Files that left something       | Active later | Failures caused | realmPool vs forks (tests failed beyond known failures)                                 |
| -------------------- | ------: | -----------------: | ------------------------------- | -----------: | --------------: | --------------------------------------------------------------------------------------- |
| VueUse               |       3 |                131 | 0                               |            0 |               0 | same (0 / 0)                                                                            |
| TanStack React Query |       3 |                 24 | 0                               |            0 |               0 | same                                                                                    |
| TanStack Solid Query |       3 |                 13 | 0                               |            0 |               0 | same                                                                                    |
| Element Plus         |       4 |                168 | 0                               |            0 |               0 | same                                                                                    |
| Lexical              |      11 |                317 | 137: worker thread (unref'd)    |            0 |               0 | realm: 4 files fail to load (`SyntaxError: Unexpected token 'export'`, Node 22 vm loader) |
| Chatwoot             |       3 |                601 | 0                               |            0 |               0 | realm: 2 files fail to load (`Cannot use import statement outside a module`, Node 22)   |
| Trilium client       |       4 |                790 | 1: 10 unref'd 10 s timeouts      |            0 |               0 | realm: khroma `Cannot find module` (3 files), dynamic imports after teardown (see below) |
| Directus             |      12 |                395 | 0                               |            0 |               0 | same                                                                                    |
| Element Web          |  11, 18 |                697 | 2: unref'd 300 s timeouts        |            0 |               0 | same                                                                                    |
| GitButler            |       3 |                 56 | 0                               |            0 |               0 | same                                                                                    |
| n8n (Node 24)        |     478 |               1649 | 0                               |            0 |               0 | same                                                                                    |

Not in the table:

- **Handles that are always infrastructure.** Across all suites: stdio pipes (VueUse 1, Trilium 4, Element Web 2), undici keep-alive sockets and timers (VueUse), DNS channels (`cacheable-lookup` in Directus: 10, idle), and `FileHandle`s waiting for GC (up to 133 per run).
- **native-dom's own animation tick.** In Element Web's second run, its 16 ms host timer (`scheduleAnimationTick` in `packages/runtime/src/layout/rendering.ts`), scheduled by DOM mutations during the file's last cleanup, ran 8 times during the next file and 5 times between files. In n8n it ran twice between files. No error came from it. The first Element Web run counted these as "later file / timer: 6" before stacks were logged in activity events; the rerun's stacks show all of them are the animation tick.
- **What `_getActiveHandles()` saw.** Its diff saw only the stdio pipes and undici sockets. It saw none of Lexical's threads (unref'd) and none of the timers.

### Realm-only failures and where they come from

None comes from a host-handle leftover. No leftover callback threw and no port was taken (no `EADDRINUSE`). The causes:

- **Lexical, Chatwoot and Trilium (khroma): files that fail to load.** This is Vitest's vm loader on Node 22: CommonJS `require()` of an ES module, an ESM file outside a module scope, and a directory import. The same files load on forks. It is the known Node 24.9+ limit in `realm-mode.md`'s Known gaps, and native-dom's `NATIVE_DOM_REALM_REQUIRE_ESM` hint names it for Lexical.
- **Trilium: 27 unhandled `Vite module runner has been closed` rejections.** They come from `MermaidDiagram.spec.tsx` and `bulk_action.ts` dynamic imports that are still loading when the file ends. That is async work outliving its file, and it has no host handle: the import promise belongs to the realm. Vitest attributes the rejections to the file that started them. `realm-mode.md` (Realm teardown) already documents it, and the user's code should await the import.
- **Trilium: three `waitFor` timeouts.** They appear only with the measuring patch (see above).

### Who leaves what

- **`@prettier/sync` → `make-synchronized` (Lexical, 137 files: every file that imports `packages/lexical/src/__tests__/utils`).** The test utils call `prettier.resolveConfig()` at import. `make-synchronized` starts a worker thread for its module instance, unrefs it and keeps it for the life of the process; it never terminates it. Under forks, the thread dies with the file's process. Under `realmPool()`, each file's fresh module instance starts another thread, and 10 to 22 idle threads build up in each fork until realmPool retires the fork. An idle prettier thread costs about 23 MB of RSS (`prettier-threads2.mjs`: +99 MB for 4, +274 MB for 12). The threads are idle: no callback runs in a later file.
- **`AbortSignal.timeout()` in project code (Element Web `src/rageshake/submit-rageshake.ts:481`, 300 s; Trilium `antigravity_download.ts:46`, 10 s).** These timers are unref'd. When one fires, it aborts a signal whose listeners teardown already removed (`realm-host-handles.ts`).
- **native-dom's animation tick (Element Web, n8n).** native-dom's own: `scheduleAnimationTick` uses the worker's `setTimeout`, not the window's, and nothing cancels it when the realm is disposed. The callback checks its token and then runs a tick on the disposed document.

### The Lexical experiment: closing worker threads at teardown

`NATIVE_DOM_T985_CLOSE=worker`, in the measuring patch only, terminates the worker threads a finished file created (`node:worker_threads`'s `Worker` wrapped with a `Proxy`). These are two interleaved pairs on an otherwise idle machine, patch on in all four runs:

| Run    | Forks used | Wall | Peak PSS | Peak process PSS | Result                          |
| ------ | ---------: | ---: | -------: | ---------------: | ------------------------------- |
| keep   |         10 | 97 s |  2460 MB |          1380 MB | same 4 load failures as before |
| close  |          4 | 94 s |  2403 MB |          1361 MB | same                            |
| keep2  |         11 | 98 s |  2597 MB |          1377 MB | same                            |
| close2 |          4 | 97 s |  2606 MB |          1389 MB | same                            |

Closing removes 6 to 7 fork restarts. Wall time and peak memory stay within the runs' noise: `realmPool()`'s retirement of a fork that grows (the memory bar) already bounds the threads' cost.

## Handles a fix must never close

- **The worker's own:** the IPC channel to the main process, stdio pipes (also when a test file is the first to touch `process.stdin` or `stdout`; under `realmPool()` that happens inside a file, so a before/after diff counts them as the file's), and the native-dom and Vitest RPC.
- **Shared undici/fetch state:** keep-alive sockets in the global dispatcher's pool and their timers. The patch sees them created by a file's `fetch`, though another file can reuse them.
- **Node's process-wide singletons:** the DNS channel, HTTP's date cache timer, `FileHandle`s waiting for GC.
- **Timers and ports native-dom or Vitest create during a file** (window timers, which disposal clears; the realm's message ports, which teardown closes), and anything created between files.

## Recommendation

**Do nothing in the pool for servers, sockets, UDP, watchers, child processes and timers.** No suite leaves them. A teardown close would cost something in every file for a case the suites don't have:

- **A `_getActiveHandles()` diff** (about 1 µs per call with few handles, from the probe) sees only ref'd servers, sockets, UDP, watchers and children. Here it would have seen nothing but stdio and undici sockets, which must not be closed.
- **Tracking creation** costs more. The `async_hooks` route this patch uses adds 7 to 19% wall time on Trilium and changes timing enough to fail tests. Wrapping constructors (`net.Server.listen`, `Worker`, `fs.watch`, `child_process`, `dgram`, `node:timers`) costs a per-call wrapper. The `node:timers` wrapper was removed for exactly this reason.
- **Closing has risks:** closing a socket or stdio pipe shared with a later file, terminating a worker a library expects to reuse, and silently changing user code's effects (the reason the undo sweep was reverted, 49f91e9).

**Worker threads: don't close them; document it.** On Lexical, the one suite that leaves them, closing measured no wall or memory gain because realmPool's retirement already bounds them. Per the user's rule that user-side problems are documented, not absorbed: add to `realm-mode.md` Known gaps that a library which keeps one worker thread per module instance (`make-synchronized`, and through it `@prettier/sync`) starts one per file under `realmPool()`. The fixes are importing it once in a setup file, or terminating it in `afterAll`. A worker-thread line in `NATIVE_DOM_REALM_LEFTOVER` would need the `Worker` constructor tracked per realm, a per-file wrapper the numbers don't justify.

**Only warn: not now.** A warning based on `_getActiveHandles()` would print nothing in these suites once stdio and undici are excluded, and it can't see the unref'd kinds that do occur.

**A small native-dom fix task is worth it:** cancel a document's pending animation tick (`cancelAnimationTick`) when its window is disposed. It is native-dom's own leftover, the only one that ran code of a finished realm in a later file in these suites, and the fix is about one line. Its regression test: a realm file mutates styles in its last `afterEach`, and the next file on the same worker sees no callback from it (async-hook check as in the probe).

If the user wants a close by kind anyway, a regression test would cover:

- the probe's pattern in `realm-workers.test.ts`: a file leaves a server on a fixed port, a watcher, a worker and a `node:timers` interval, and the next file can bind the port and sees none of their callbacks;
- a control file that leaves stdio, a fetch keep-alive socket and an unref'd timer, all of which must survive.

## Notes

- **n8n under `realmPool()`** used 478 forks for 1,649 files: about 3.4 files per fork with the patch. The patch's records add memory too, so this isn't a retirement rate for the unpatched pool.
- **Files:** the measuring patch is `packages/vitest/src/node/realm-t985.ts` and its hook in `environment.ts` on `wip/perf-2-t985`. Per-suite data is under `data/<suite>/` (`summary.json` and the raw logs in `t985-logs.tgz`). Scripts: `analyze.py`, `run_suite.sh`, `realm_only.sh`; the Lexical thread cost script is `prettier-threads2.mjs`.
- **Suites not run:** none of those listed was skipped. Other monitor suites (Svelte, Radix UI, TipTap, Reka UI, antd) weren't added: these 11 already show the pattern, and each would cost a setup.
