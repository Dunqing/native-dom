# Feedback: realm-leak tooling, LobeChat realm-pool runs (user, 2026-12-16 ~14:40 UTC)

native-dom 0.0.12, Node 22.24.0. Evidence and repro files are on the user's Mac (/Users/qing/ndtrial/leak, /Users/qing/ndtrial/tools); not reachable from cloud sessions.

**1. Bug: `AbortSignal.any` retains a realm permanently.** Minimal repro, run first in a single worker followed by a few allocating files:

```ts
const ac = new AbortController();
const any = AbortSignal.any([AbortSignal.timeout(5000), ac.signal]);
ac.abort();
```

The realm is still in memory after 20 GC-forcing files, and 8 s after the timeout fired, with an extra retired `Window` in the end-of-run heap snapshot. `AbortSignal.any([ac.signal])` plus an `'abort'` listener on the composite and then `ac.abort()` does the same. Plain `AbortController` + listener + `abort()`, `AbortSignal.timeout()` alone, and `AbortSignal.any(...)` without abort all release. In LobeChat this is three abort tests in `heterogeneousAgentExecutor.runFee.test.ts` (the leak path is `AbortSignal.any([timeout, abortSignal])` in `localRunFee.ts`), ~120 MB retained per worker that runs them, and a leak warning in 6 of 11 full runs. Plain DOM tests won't avoid `AbortSignal.any`, so this needs a teardown fix or at least a leak-corpus case.

**2. The leak warning is mostly false positives for this suite.** Every full run emitted 40–69 `NATIVE_DOM_REALM_LEAK` warnings, across 389 distinct files in 10 runs. I tested ~30 of the most frequent files by snapshotting after 5 GC-forcing files: only xlsx and runFee were still retained; the rest had been released. In a synthetic harness even a test that only calls `document.createElement('div')` triggers the warning. It fires at 3 files / 2 major GCs, but that is not enough for realms using `URL`/`Blob`/`File`/`Request`/`AbortController` (the two-mark-compact delay your own docs note). Two suggestions: raise the threshold or count more major GCs, and by default emit one end-of-run summary (or only warn when a realm survives many GCs) rather than per-file warnings. "At most 3 per worker" is also misleading here because the pool ran ~165 replacement forks per run, so 44–69 warnings came out.

**3. The retention diagnostic covers only part of the retainers.** `NATIVE_DOM_VITEST_RETENTION=1` was excellent for the xlsx leak: it named `tmp`'s `exit` listener and the `graceful-fs` patches exactly. For runFee and every transient warning file it printed nothing, which reads as "no retainer". Docs could say it covers process/fs references only, and the warning message could mention a heap snapshot when no record appears. A documented snapshot recipe would have saved most of my time: run the file, GC followers and a snapshot file in one worker, then count retired `Window` instances (the finished realm duplicates the prototype/global pair).

**4. Leftover warning advice.** For the `tmp` case the warning says "Mock tmp (vi.mock) or run in a project with pool forks". For files that use no DOM, pinning to `// @vitest-environment node` is simpler, and under `realmPool()` those run in a fresh fork anyway (`xlsx/model.test.ts` passes and the warning disappears). That should be the first suggestion.

**5. Docs mismatch.** The README says `realmPool()` ends with one warning listing up to 10 files; 0.0.12 printed one warning per file. Minor, but it made me expect 1–2 lines and get 60.

**Positive:** `NATIVE_DOM_REALM_LEFTOVER` and the retention records were precise and actionable; the node-environment pin works cleanly under `realmPool()`; and the leak-warning wording ("A later GC may reclaim it") accurately described most cases — the problem is only its frequency and threshold.
