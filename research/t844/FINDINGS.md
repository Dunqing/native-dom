# t844: P3 (shared resolution cache) on top of Vitest #12135

Decision: go for isolated forks only, as an upstream proposal once Vitest issues and PRs are allowed again. It gives 3% (native-dom) to 9% (happy-dom) on VueUse's forks. No-go for threads: the gain is within noise on Preact and base-ui-solid, and Element Web's peak PSS rose by about 1.4 GB in 4 of 5 runs. Fork branch: Dunqing/vitest `wip/perf-2-t844-p3` (`836933b`).

## Setup

- Machine: Claude Code cloud container, 4 vCPU, 15 GiB, Node v22.23.5.
- native-dom: main `f97a5d5`, release binding (19,320,008 bytes), packed and installed with monitor-native-dom `3822d58` (`scripts/build-native-dom.sh`, `bench:real:install --tarballs`).
- #12135 (`perf: share compile cache across forks on linux`) is merged upstream (`fbab752`, Vitest 5.2 betas). The fork's `main` (`158c4bb`) is an old v0.32-era branch, so the base is t835's v5.1.2 build with #12135 cherry-picked: `6d1cc97` (= `wip/perf-2-t835-instrument` `5ffc317` + #12135; instrumentation off).
- Sides, all overlaid on each suite's installed Vitest with t835's `overlay.sh` and `swap.sh`:
  - base: `6d1cc97`
  - aa: the same build again (A/A control)
  - head: `wip/perf-2-t844-head` `a0294f2` (t835's P3 prototype `3832efb` squashed onto `6d1cc97`)
  - p3: `wip/perf-2-t844-p3` `1e0ff6d` (the reworked P3, below; `836933b` changes only comments)
- Rounds: `scripts/rounds.sh` (t835's), one harness run per side and round, side order rotated each round. "Pooled" below compares head with the base and aa runs of the same rounds (both are the base build): per-round ratio head / mean(base, aa), and how many of the head-vs-base-build run pairs head wins (`scripts/pooled.py`).

## Results (head = t835's prototype on the #12135 base, unless marked p3)

| suite, pool, DOM | rounds | A/A wall per round | head wall per round (pooled) | head wall / CPU (ratio of medians) | pairs head faster | peak PSS MB, base build / head | passed (every side) |
| --- | ---: | --- | --- | --- | ---: | --- | --- |
| VueUse, forks, native-dom | 5 | 0.906-1.078 | 0.902-0.975 | 0.956 / 0.958 | 38/50 | 543 / 550 | 925/932 |
| VueUse, forks, happy-dom | 5 | 0.899-1.008 | 0.838-0.939 | 0.922 / 0.931 | 45/50 | 555 / 544 | 900/932 |
| VueUse, forks, native-dom, **p3** | 3 | 0.944-1.000 | 0.943, 0.947, 1.035 | **0.974** / 0.977 | 13/18 | 549 / 542 | 925/932 |
| VueUse, forks, happy-dom, **p3** | 3 | 0.987-1.059 | 0.887, 0.968, 0.856 | **0.907** / 0.914 | 18/18 | 556 / 572 | 900/932 |
| Preact, threads, native-dom | 5 | 0.809-1.054 | 0.862-1.047 | 0.985 / 0.979 | 24/50 | 327 / 328 | 1486/1497 |
| base-ui-solid, threads, native-dom | 3 | 0.996-1.051 | 1.032, 0.981, 0.922 | 0.973 / 0.972 | 14/18 | 1486 / 1474 | 10166/10644 |
| Element Web, threads, native-dom | 3 | 0.938-1.069 | 0.868, 1.040, 0.907 | 0.910 / 0.907 | 15/18 | 1703 / **3102** | 8297/8475 |
| Element Web, threads, happy-dom | 2 | (none) | 0.995, 0.917 | 0.954 / 0.957 | 4/4 | 1648 / 1686, **3034** | 8297/8475 |

Preact and base-ui-solid run only in the browser harness (`bench:browser`), which has no happy-dom mode. Their configs (`nativeDomBrowser()`) enable the client optimizer, so few dependencies load through Node and P3 has little to do. base-ui-solid passes 10166 here against t835's 10169 on native-dom `05113c3`; the count is equal on every side. Element Web happy-dom has no A/A side: it was cut to 2 rounds after native-dom's runs (time box), and the run that had started was stopped and not recorded.

Against t835 (P3 on v5.1.2 without #12135: VueUse forks 0.883 native-dom, 0.936 happy-dom), #12135 takes two thirds or more of P3's native-dom gain. It takes none of the happy-dom gain, as happy-dom's own modules resolve through Node in every worker.

Raw lines: `data/<suite>/summary.txt`; per-side tables: `data/<suite>/table.md`; pooled stats: `data/pooled-all.txt`, `data/vueuse-p3final/pooled.txt`.

## Element Web peak memory

t835's single 3,143 MB outlier recurs: head peaked at 3,122, 3,102 and 3,055 MB (native-dom) and 1,686 and 3,034 MB (happy-dom). The base build stayed at 1,553-1,896 MB in 8 harness runs. The peak is one process, the Vitest main process that holds the worker threads (`peakProcessPssMB` 3,001-3,068).

The cache's data doesn't explain it. The shared file held 5,227 entries in 2.18 MB (`data/cache-samples.txt`), so each thread's parsed copy is a few MB. A full Element Web run sampled every 0.5 s (`scripts/mem.sh`, `data/mem/full-*-30s.txt`) peaks in the first 30-60 s, while the pool starts its first workers, and then stays at 0.85-1.0 GB on both sides. In that sampled pair the peak didn't recur (head 1,993 MB, base 2,194 MB). On a 294-file subset (`src/components/views`), base, head and head with the cache off all peaked at 1.3-1.7 GB with the same mean PSS (726-766 MB). So the peak is a startup transient that P3 makes more frequent. What fills it wasn't identified within the time box: a heap snapshot of a thread at the peak is the next step if threads are wanted. Forks are not affected (VueUse peak PSS equal on every side).

## Correctness risks and how p3 handles them

Probes on Node 22.23.5 (`/home/user/t844/probe`, not kept):

- `require.resolve()` (with or without `paths`) doesn't run `registerHooks` resolve hooks.
- `require()` resolutions reach the hook with `format: undefined`, so P3 never caches them: only `import`/`import()` results are cached. In t835's prototype this was already true.
- A `registerHooks` hook runs before `module.register()` loaders (from `--import` or registered later) and before a patched `Module._resolveFilename`: its `nextResolve` includes both. A cache hit skips them.

| case | prototype (t835) | p3 | test (`test/e2e/test/resolve-cache.test.ts`) |
| --- | --- | --- | --- |
| a test writes or replaces a project file another file also resolves through Node (e.g. a `package.json` `type` change) | cached; served the old format: "Cannot require() ES Module" | only results under `node_modules` are cached | "files a test writes outside node_modules…": fails on the prototype, passes on p3 |
| watch mode: a dependency changes between reruns | the file lived for the project, so stale results were served | a new cache file per run, the previous one removed | "a watch-mode rerun resolves again": fails on the prototype, passes on p3 |
| `vi.mock` with a path or a factory | not involved: Vite resolves and mocks before Node; the native runner's hook is registered later, so it runs first and caches nothing of its own | same | "vi.mock in one file does not reach another" (module runner and native runner) |
| resolve conditions per project (`--conditions`, export conditions) | in the key; each project has its own file | same | "each project resolves with its own conditions" |
| aliases per project (`resolve.alias`) | not involved: Vite applies them before Node; Node gets an absolute path | same | covered by Vite, no test |
| a test patches `Module._resolveFilename` | not cached (no format for `require()`) | also bypassed while patched, in case a later Node gives `require()` a format | "a test that patches Module._resolveFilename…" |
| loaders that vary per test (quibble/testdouble, esmock) | cached by key | results with a query or hash aren't cached (a different module needs its own URL); `--loader`/`--experimental-loader` in execArgv or NODE_OPTIONS turns the cache off; a runtime `module.register()` loader that returns different plain `node_modules` URLs per file is not detected (documented, `VITEST_RESOLVE_CACHE=0`) | "--experimental-loader keeps the resolution cache off" |
| native addons | not cached (no format) | same | none (t835 found it) |
| concurrent writers | atomic rename; a lost race drops entries only | same | none |

Tests ran with the p3 build: `test/e2e` resolve-cache and compile-cache 20/20 (`data/e2e-p3c.log`); against the prototype's code 3 of the 12 resolve-cache tests fail (`data/e2e-proto.log`; one of them only because the prototype names its file differently); `test/unit --project forks` 216/220 files, the other 3 fail on the unbuilt `@vitest/web-worker` with the cache off too and 1 is skipped. `pnpm typecheck` reports no error in the changed files.

## What changed from the prototype (`wip/perf-2-t844-p3`)

- `packages/vitest/src/runtime/workers/resolveCache.ts`: cache only `file:` URLs under `node_modules` with a format and no query or hash; bypass while `Module._resolveFilename` differs from the worker's start; the reason and measurement at the top of the file.
- `packages/vitest/src/node/pool.ts`: `resolveCacheFile()` gives each run a new file and removes the previous one; off for threads, vm pools, `isolate: false`, `--loader`, and `VITEST_RESOLVE_CACHE=0`.
- `test/e2e/test/resolve-cache.test.ts`: 12 tests for the cases above.
