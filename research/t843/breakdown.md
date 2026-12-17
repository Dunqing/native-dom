# t843: per-test cost of passing browser-mode tests, before any change

Measured on native-dom main f97a5d5, release binding (19,320,008 bytes, layout feature), Node 22.23.5, 4 vCPU cloud container. Chromium 158.0.8127.88 headless shell (linked as revision 1259 for Playwright 1.66).

## Whole-suite per-test cost

| Suite                                                | Tests passing on both | Chromium summed | native-dom summed | Ratio | Median per-test ratio |
| ---------------------------------------------------- | --------------------- | --------------- | ----------------- | ----- | --------------------- |
| Trilium 30d9a544 packages/ckeditor5 (forks, warm-up) | 3,251                 | 169.9 s         | 239.9 s           | 1.41  | 1.44 (2,291 > 20 ms)  |
| bits-ui 951affd8 (monitor harness, realm default)    | 1,603                 | 292.4 s         | 131.3 s           | 0.45  | 0.39 (1,364 > 20 ms)  |

Wall: ckeditor Chromium 84.7 s, native-dom 197.5 s (3,252 pass / 72 fail, t837's count). bits-ui Chromium 64.6 s, native-dom 30.7 s (1,609 pass).

t837 measured 1.70 on the same suite (one sample, first run). This first sample says 1.41. Single runs; the ratio moves with the run.

bits-ui is faster per test on native-dom: its tests are short and action-bound, and each Chromium action is an RPC round trip to Playwright. ckeditor's tests are CPU-bound (editor setup, model and view work, DOM mutation), so its cost is in the code the tests run.

## Where native-dom's worker time goes (ckeditor, 8 heaviest files)

CPU profiles of every Vitest worker (`--cpu-prof`, 1 ms sampling, with monitor-native-dom's `realworld-cpu-prof-exit.cjs`). Files: ai_assistant_ui, vim_editing, block_drag_handle, content_embed, slash_commands, math_ui, todo_list_multistate_toolbar, toolbar_group_menu (441 tests; summed test time 22.8 s Chromium, 43.6 s native-dom in the profiled runs).

Chromium: the renderer's CPU profile, taken per file through `cdp()` `Profiler.start/stop` in a setup file (`scripts/prof-setup.ts`). It doesn't include the Vite server or Playwright in the Node process.

| Bucket                                                                | native-dom worker   | Chromium renderer                                         |
| --------------------------------------------------------------------- | ------------------- | --------------------------------------------------------- |
| Test and library code (ckeditor, es-toolkit, test files)              | 22.2 s (41.2%)      | 16.3 s (65.6%, includes Vitest's in-page runner)          |
| Vitest runner and expect                                              | 1.3 s (2.3%)        | (in the row above)                                        |
| DOM work in native-dom's JS (runtime)                                 | 8.1 s (15.1%)       | Blink bindings 2.1 s + `(program)` 2.0 s (style, layout)  |
| Style and layout (stylo/layout bindings and their JS glue)            | 2.4 s (4.4%)        | (in the row above)                                        |
| Environment: undici guard on `Event`/`EventTarget`/`File` reads       | 2.7 s (5.1%)        | none                                                      |
| `crypto.getRandomValues` (Node's `randomFillSync`)                    | 1.6 s (3.0%)        | 0.2 s                                                     |
| Module loading and compiling (Vite module runner, `vm.Script`, ESM)   | 4.6 s (8.5%)        | mostly outside the renderer profile                       |
| GC                                                                    | 3.6 s (6.7%)        | 1.4 s (5.7%)                                              |
| Idle (timers, `expect.poll`/`expect.element` intervals, RPC to main)  | 4.5 s (8.4%)        | 3.0 s (12.0%)                                             |
| Locators (ivya), actionability, provider input                        | 0.5 s (0.9%)        | 0.03 s in page (actions run in Playwright)                |
| Other Node/native (microtasks, IPC writes, fs)                        | 2.2 s (4.1%)        | -                                                         |
| Total                                                                 | 53.9 s              | 24.8 s                                                    |

Same functions, self time, native-dom vs Chromium: ckeditor `listenTo` 0.93 vs 0.69 s, `fire` 0.98 vs 0.63 s, `getCallbacksForEvent` 0.39 vs 0.34 s, `set` 0.60 vs 0.46 s. ckeditor's own JavaScript runs about 1.2-1.5x slower in Node 22 (V8 12.4) than in Chromium 158; native-dom can't change that.

### Clear native-dom causes

1. **Undici guard, 2.7 s (5.1%).** `undiciGuardedAccessor` (`packages/vitest/src/node/environment.ts`) captures a call site on every read of `Event`, `EventTarget` and `File` until undici loads, about 1.8 us per read. Browser mode never loads undici, so every read pays it. Callers: es-toolkit's `cloneDeepWith` (1.28 s, `instanceof` checks per cloned value) and ckeditor's `listenTo`/`stopListening` (1.47 s, `instanceof EventTarget`). About 1.5 million reads in 8 files. Not specific to browser mode: any native-dom environment file that reads these globals often pays it.
2. **`crypto.getRandomValues`, 1.6 s (3.0%).** ckeditor's `uid()` calls `crypto.getRandomValues(new Uint32Array(4))` for every emitter and view. The window exposes Node's Web Crypto, whose `getRandomValues` costs about 1.6 us per call (`randomFillSync`, a synchronous binding call) against well under 0.2 us in Chromium.
3. **DOM runtime JS and layout, 10.4 s vs about 4.1 s.** A long tail: no runtime function above 1.1% of worker CPU. Largest: `readLayoutBox` 0.60 s, `layoutFragmentsOf` 0.49 s, `styloComputedStyleFor` 0.45 s, `flushPendingElementInit` 0.25 s, `#appendChild` 0.24 s, `#createHTMLElement` 0.21 s, `#setAttribute` 0.19 s.
4. **GC, 3.6 s vs 1.4 s.** The DOM's objects live on the JS heap here, and in Blink they don't.

### bits-ui (whole suite, native-dom workers, 242 s worker CPU)

Test and library code 27.7%, idle 16.3%, DOM runtime JS 13.9% (+4.5% under the provider's actions), module loading 11.0%, GC 4.6%, Vitest runner 3.9%, style and layout 3.6% (+1.5% under actions), Vitest's browser client and ivya 2.6%, provider actionability/locate/input 1.9%. The undici guard and `getRandomValues` don't appear.

### Not causes

- Locator resolution (ivya), actionability checks and their retry intervals: under 1% of ckeditor's worker CPU. Retry waits match Playwright's (0, 20, 100, 100, 500 ms; `commands/support.ts`).
- `expect.element`/`expect.poll` intervals: Vitest's own code with Vitest's defaults on both sides. Idle time is 8.4% on native-dom against 12.0% in the Chromium renderer.
- Vitest's browser-mode runner and RPC: Vitest's runner is 2.3%. The only main-process RPC in native-dom's mode is module fetching, inside module loading.
