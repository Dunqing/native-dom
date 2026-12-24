# t982: why realmPool was slow on Dify

## Answer

t978 ran `realmPool()` without the `nativeDom()` plugin, and in that setup every file got a new fork. `configureRealmPool()` is what turns isolation off so forks get reused, and only the plugins call it, from `configureVitest`. Without them, a custom pool keeps Vitest's default `isolate: true`. Vitest turns isolation off only for its own `vmThreads`, `vmForks` and `typescript` pools (`resolved.isolate = false`, vitest 5.1.2 `cli-api` chunk), and it fixes each task's `isolate` from the project config before any worker starts. So all 319 files started 319 forks, and each fork loaded the runtime, Vitest's worker and the module graph cold.

With the plugin added, and nothing else changed, realmPool was the fastest native-dom pool on the same 319 files: median 147 s against 230 s without the plugin, 171 s on `vmThreads` and 164 s on `vmForks`. The "1.7x slower than vmThreads" result doesn't hold for realmPool as the plugin configures it. Worker restarts at the memory shares, GC and concurrency explain little or nothing (below).

`packages/vitest/README.md` already says it, in one sentence under "Workers": "If you select `realmPool()` without a plugin, set `isolate: false` to reuse workers." t978's REPORT said the opposite: "Dify sets `environment` and `pool` itself, so the plugin would change nothing."

## Setup

| Item | Value |
| --- | --- |
| Project | langgenius/dify `2c39cc49af24`, `web/`, project `unit`, t978's 319-file set (`files-319.txt` = t978 `timing2-files.txt`) |
| native-dom | 0.0.15 from npm (published release binding), not main |
| Tooling | Node 24.24.0, pnpm 12.29.0, Vitest 5.1.2 through vite-plus 1.11.1, happy-dom 21.0.4 |
| Machine | Claude cloud container, 4 vCPU, 15 GB, Linux 6.18. Vitest's default worker count is 3, the same as `implicitWorkerLimit()` here, so the plugin left `maxWorkers` alone |
| Config | t978's `dify-config.diff`, plus `TEST_POOL=realmplugin`, which adds `nativeDom()` to the root plugins (`dify-vite.config.ts`) |
| Probes | `probe.cjs` (`NODE_OPTIONS=--require`: each process's start, exit, CPU, RSS and GC time) and `t982-file-probe.ts` (a setup file that logs pid, RSS and heap at each file's `afterAll`). They ran on every side. |
| Method | `rounds.sh`: 3 rounds of 7 sides, order rotated each round, one run at a time, `runm.py` for wall, CPU and peak tree RSS/PSS (PSS sampled every 300 ms) |

These are container numbers, and this container was slower than t978's: happy-dom threads took 250 s here against 193 s there. Compare sides within this run only.

## Timing (319 files, 3 rounds)

Medians, with the range in brackets. "vs happy threads" is the median wall over happy-dom on `threads`.

| Side | Wall s | CPU s | Peak PSS MB | vs happy threads | Tests pass/fail |
| --- | --- | --- | --- | --- | --- |
| happy-dom, `threads` (Dify's own) | 250 [242-286] | 770 | 1,479 [1,451-1,491] | 1.00x | 2,824/0 |
| happy-dom, `vmThreads` | 142 [127-152] | 426 | 6,611 [6,538-6,661] | 0.57x | 2,818/6 |
| native-dom, realmPool, no plugin (t978's setup) | 230 [222-256] | 680 | 1,580 [1,551-1,746] | 0.92x | 2,733/91 |
| native-dom, realmPool + `nativeDom()` (6 runs, both A/A sides) | 147 [135-157] | 423 | 2,162 [1,949-2,512] | 0.59x | 2,733/91 |
| native-dom, `vmThreads` | 171 [141-187] | 508 | 2,184 [2,153-2,272] | 0.68x | 2,733/91 |
| native-dom, `vmForks` | 164 [147-169] | 485 | 2,393 [2,290-2,521] | 0.66x | 2,733/91 |

The table below divides each side's wall time by realmPool + plugin's in the same round. The second realmPool + plugin side is the A/A control.

| Round | no plugin | A/A | `vmThreads` | `vmForks` | happy `vmThreads` | happy `threads` |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 1.65 | 1.01 | 1.10 | 1.09 | 0.99 | 1.85 |
| 2 | 1.41 | 0.88 | 1.19 | 1.04 | 0.81 | 1.54 |
| 3 | 1.69 | 0.99 | 1.03 | 1.08 | 1.04 | 1.83 |

The A/A spread is up to 12%, so sides within about 10% of each other here are a tie. The no-plugin gap (1.41-1.69x) is far outside it. realmPool + plugin was ahead of `vmThreads` and `vmForks` in every round, by 3-19%, which is at the edge of the noise. All native-dom sides had the same test outcomes. happy-dom on `vmThreads` was within noise of realmPool + plugin, at three times the peak PSS.

t978 measured realmPool at 0.95x and `vmThreads` at 0.56x of happy-dom threads. The same setups here give 0.92x and 0.68x.

## Causes, ranked by the time they account for

### 1. A fork per file (realmPool without `nativeDom()`): about 80 s of 230 s, all of the gap

- Forks: 319 forks for 319 files in all 3 no-plugin runs, each running 1 file. With the plugin: 4-7 forks for the same files. One of them is the node-environment file's own fork (1 file, 106 MB), which `realmPool()` starts by design.
- Per-phase worker time, summed over files from each module's `diagnostic()` (`t982-reporter.ts`, one run each, seconds):

  | Pool | environment | prepare | import | setup | tests | total |
  | --- | --- | --- | --- | --- | --- | --- |
  | realmPool, no plugin | 62.7 | 28.2 | 173.3 | 100.7 | 250.5 | 615 |
  | realmPool + plugin | 9.9 | 12.7 | 70.1 | 29.2 | 248.1 | 370 |
  | `vmThreads` | 14.9 | 15.2 | 68.5 | 41.2 | 261.4 | 401 |

  Test time is the same. A cold fork costs about 245 s of extra worker time over 319 files, about 0.77 s per file. That is 82 s of wall across 3 workers, before process spawn, which `diagnostic()` doesn't count. The largest parts are import (+103 s) and the setup files (+71 s), where Vitest's worker-side module caches and V8's compiled code start empty in every fork. Next comes environment (+53 s), where the runtime script, native binding and undici load again. The measured wall gap was 65-101 s per round.
- Concurrency: on average 1.92 of the 3 workers had a file in flight (setup file to `afterAll`) without the plugin, against 2.42-2.48 with it and on `vmThreads` and `vmForks`. Without the plugin, about a third of the run is worker startup between files.
- Peak PSS is lower without the plugin, 1.58 GB against 2.16 GB, since a fork per file keeps no module graph between files.

### 2. Worker restarts at the memory shares (with the plugin): under 1%

Realm forks retired 0-3 times per run over 319 files. Each retired at 601-680 MiB RSS, with used heap at most 314 MiB, so the RSS share retired them after borrowing was refused. At about 0.77 s of worker time per fresh fork (cause 1), 3 restarts cost about 2.3 s of worker time, under 1 s of wall. I didn't run a no-restart variant, because the bound already sits far inside the 12% A/A spread.

### 3. GC and the memory hints: not a difference between pools

In forks that exited cleanly (about a third: Vitest kills the rest, which then log no exit), GC took about 4-5% of fork CPU under both realmPool + plugin (for example 10.9 s of 121 s, and 18.1 s of 249 s) and `vmForks` (8.6 s of 162 s, and 15.7 s of 277 s). Major GC was about half of that. The probe can't see worker threads' GC, so there is no `vmThreads` figure. realmPool + plugin was already the fastest native side, so I ran no hints-off what-if.

### 4. Forks against threads: no measurable cost

`vmForks` and `vmThreads` were within noise of each other (164 against 171 s), so process-based workers cost nothing measurable here when they're reused.

### Unexplained

Nothing of the original gap. The rest is run-to-run spread: the same side varied by up to 25% across rounds (for example `vmThreads` 141-187 s), larger than in t978.

## Proposed fixes

None of these was applied. The user decides.

1. **Warn when `realmPool()` runs without a plugin under implicit isolation.** In `createPoolWorker`, when the project's `config.isolate` is true, `providedOptions.isolate` isn't set, and `configureRealmPool()` never saw the project, emit one Node warning. It would name the cost and the two fixes: add `nativeDom()`, or set `isolate: false`. A user who wants a fork per file sets `isolate: true`, which silences it.
   - Expected gain: with the plugin added, a Dify-like project goes from 0.92x to 0.59x of happy-dom threads here (230 to 147 s).
   - Peak memory: the warning itself costs nothing. Following it raises peak PSS from 1.58 to 2.16 GB on this set, the documented cost of reusing forks. I didn't measure Chromium browser mode's peak on Dify, so the memory bar is unchecked for this project. Dify's config has a browser project (`browserTestPattern`), so running that project's files on Chromium and native-dom with `realmPool()` would check it.
   - Risk: low. Files: `packages/vitest/src/node/realm-pool.ts` and its tests, and `docs/diagnostics.md`.
2. **Let `realmPool()` reuse its forks under implicit isolation without the plugin.** When Vitest stops a worker that ran with implicit isolation, the pool would park the child process in the `realmPool()` closure and hand it to the next worker, keeping the budget, retirement and cancellation rules.
   - Expected gain: the same as fix 1, with nothing for the user to do.
   - Peak memory: the same as fix 1.
   - Risk: medium. It changes what `isolate` means for this pool behind Vitest's back, and the fork's lifecycle code in `realm-pool.ts` (retiring set, budget, park and resume for node files) gets a second path. I recommend fix 1 plus fix 3 instead.
3. **Docs.** Move the README's "If you select `realmPool()` without a plugin, set `isolate: false`" from the Workers paragraph into the Managed forks example, and add it to `docs/agents.md`, where a project that already sets `pool` and `environment` (as Dify does) is most likely to skip the plugin. Separately, correct t978's REPORT line "the plugin would change nothing", the t978 timing numbers for realmPool (the board's backlog entry), and the monitor recommendation for Dify: add `nativeDom()` or `isolate: false`.

Other projects: any config that sets `pool: realmPool()` without `nativeDom()`, `nativeDomBrowser()` or `isolate: false` has the same problem. A project that adds the plugin, as the docs' examples do, doesn't. monitor-native-dom's harness adds `nativeDom()` next to `realmPool()` (`src/benchmark-pool.ts` at `76cb650`), so its numbers aren't affected. To check a project, compare the number of forks with the number of files: with `probe.cjs`, or with Vitest's opt-in `experimental.diagnostics.isolate` summary. That summary didn't print in this run (the CLI flag may not reach it), which I didn't investigate.

## Confirming on GitHub's runners

A process start costs more or less on GitHub's runners than in this container. The per-fork cost (0.77 s of worker time here) and so the size of the gap would need a run there: the same `rounds.sh` sides, `realm` and `realmplugin` only, on a 4-vCPU runner. The direction of the result won't change, because the plugin removes 300+ process starts.

## Files

| File | Contents |
| --- | --- |
| `t319/` | 21 timed runs: `times.jsonl`, each run's JSON report, `procs.jsonl` and `files.jsonl` (gzipped) |
| `breakdown/` | Duration-summary logs and the per-phase sums (`*.phases.json`) |
| `probe/` | The 40-file fork-count probe |
| `run.sh`, `rounds.sh`, `runm.py`, `probe.cjs`, `file-probe.ts`, `t982-reporter.ts`, `analyze.py`, `summarize.py`, `push.sh` | Tools |
| `dify-vite.config.ts` | Dify's test config as run (t978's diff plus the `realmplugin` side) |
