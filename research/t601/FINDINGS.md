# t601: directus, realm vs vmThreads pools (lower confidence)

Main 8f0f758db (includes b3254ee0e and t606's immediate cancel). Node v22.23.5, 4 CPUs, one machine. Directus app, Vitest 5, harness `--pool=vmThreads` for the vm sides. Attempt 2 (attempt 1 = eligibility only, `data/elig-*`, discarded as first runs in a fresh root).

Plan (reduced, suite wall > 5 min in default mode): 2 interleaved rounds of the four sides (order rotated), plus an A/A pair on realm (two extra realm runs). Each run is one `realworld.ts` invocation (single-DOM, so the harness doesn't drop failing sides); CPU = user+sys from bash `time` over the whole process tree; wall also from the harness. Only 2 samples per side, so treat ratios as indicative.

| side | exit | passed / failed / skipped | unhandled | wall s (r1, r2) | CPU s (user+sys) | peak PSS MB |
|---|---|---|---|---|---|---|
| native-dom default | 0 | 118878 / 0 / 30 | 0 | 211.9, 231.9 (9% spread) | 697, 765 | 2777, 2847 |
| realm | 1 | 118878 / 0 / 30 | 4 | 148.2, 143.8; A/A 146.1, 146.3 | 551, 536; A/A 545, 545 | 4423, 4339; A/A 4322, 4319 |
| happy-dom vmThreads | 1 | 118877 / 1 / 30 | 0 | 70.7, 73.2 | 223, 230 | 9666, 9991 |
| jsdom vmThreads | 0 | 118746 / 0 / 159 | 0 | 78.8, 78.9 | 252, 251 | 10137, 10813 |

Realm's A/A pair agrees with its rounds within about 2% wall, 1% CPU, 2% PSS.

Medians (all 6 realm runs for realm, 2 for the others): wall realm 146 s, default 222 s, happy-dom-vm 72 s, jsdom-vm 79 s. So realm is 0.66x default wall, 2.0x happy-dom-vm, 1.85x jsdom-vm. CPU: realm 545 s vs default 731 s (0.75x), happy-dom-vm 227 s (2.4x), jsdom-vm 251 s (2.2x). Peak PSS: realm ~4.35 GB vs default 2.8 GB (1.55x), happy-dom-vm and jsdom-vm ~9.8 and ~10.5 GB (realm is 0.44x and 0.42x of them).

Test sets: realm, happy-dom-vm and default run the same 118909 tests (30 skipped). jsdom-vm skips 159 (115 jsdom known failures plus an excluded file) and passes 118746, 0.11% fewer. Per passed test the jsdom-vm wall is 78.85 s * 118878 / 118746 = 78.9 s; no change to the ratios.

## Exceptions
- **realm**: all tests pass but the run exits 1 on 4 unhandled rejections: `TypeError: Cannot read properties of undefined (reading 'config')` at `@vue/runtime-core@3.5.43` `runtime-core.cjs.js:2698:42`, reported against `src/routes/login/login.test.ts`. Same 4 in every realm run (6 of 6). Its timings are those of a run that exited 1 on those errors only.
- **happy-dom vmThreads**: 1 failing test, `src/interfaces/input-rich-text-html/image-link-click.test.ts > clicking a linked image > a Cmd/Ctrl+click opens the link in a new tab exactly once` (both runs). Its timings are of a run with a failing test.

## Are the rejections the post-teardown class t606 fixed?
Probably the same class, but not the one t606's fix covers, and I haven't confirmed it. Line 2698 is `loader().catch(...)` in `defineAsyncComponent`'s `load`: Vue's async-component loader, i.e. a dynamic `import()` continuation, ran and then reads `.config` of an undefined value (an app/instance already gone). The vitest report shows only that one Vue frame, no timer, `setImmediate` or microtask frame, so I can't tell from the stack which scheduler resumed it. t606 cancels a realm's pending *immediates* at teardown, and these survived that fix (they occur on main with it), so they are not queued immediates: they are most likely a promise/module-import continuation resuming after the file's window and app were disposed. To confirm, log the async component's load in `login.test.ts` or run it alone with `--pool=vmThreads` and an `Error.captureStackTrace` in the loader; not done, per "do not fix".

Data: `data/elig-*` (attempt 1), `data/timed/NN-<side>.{json,time,log}` (order of runs; `.run.log` kept only where the harness wrote one, i.e. failing runs).
