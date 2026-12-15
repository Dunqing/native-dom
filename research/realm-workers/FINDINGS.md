# Why realmPool() workers cost so much memory and CPU

Apple M4 Max, 16 cores (12 performance + 4 efficiency), 64 GiB RAM, macOS 27.0
(26A428), AC power, Node 26.15.0 (V8 14.6.202.34-node.58), pnpm 10.28.0. Suites
are monitor-native-dom `a4e7833`'s real-world checkouts and browser-mode
projects: Preact (`05d9e9bf`, Vitest 5.0.0, Vite 8.2.2, Rolldown 1.2.7),
Directus (`d1ce52c6`, Vitest 5.1.2, Vite 8.1.6, Rolldown 1.1.8), Element Web
(`2673d3f7`, Vitest 5.1.2, Vite 8.4.0, Rolldown 1.3.4), n8n (`0aa1436b`, Vitest
5.0.1, Vite 8.3.7, Rolldown 1.2.18), Vuetify (`9a5ca3b9`, Vitest 5.1.2, Vite
7.3.6, Rollup 4.55.1).

Native-dom measurement base: `54d80d6f3` for Step 0, Step 1 fixed counts and
prototypes A/C (release binding with stylo + layout, sha256 `5a5232252d1f…`).
After t640 landed on main during the study, n8n was re-measured with main
`537cb8824` (includes `762597689` "Reject a realm's fetch with the realm's
TypeError" and `44c1d2ad8` "Keep the Vitest environment working after a page
replaces process"). Full details in `data/environment.json`.

Method: 2 interleaved rounds plus A/A per comparison. The lab machine was shared
with another session's benchmark sweeps for part of the day; every run records
foreign CPU (`data/README.md`, `foreign_mean`/`foreign_max` columns). Runs with
`foreign_mean` 100–350 overlapped load and are labelled below; footprint and
instruction counters do not depend on load, wall and CPU seconds do. Element Web
is noisy: identical configurations ranged 31.2–41.9 s quiet and CPU 425–582 s.
This report uses the full CSVs in `data/`.

## 1. Root cause

### Memory: each worker grows to its recycling budget, and dead realms are most of it

- Worker startup is small (RSS ~67 MiB, heap used 7 MiB, footprint ~22 MiB, 12
  threads with 80 MiB of stacks virtual / 368 KiB resident). Peaks come inside
  test files.
- At Element Web's 10th finished file in a 15-worker run (probe worker 87111,
  `ew.diag.probe`): RSS 713 MiB, V8 used heap 407 MiB, physical heap 496 MiB, 9
  native contexts (the worker's plus 8 realms), external 32 MiB, code 15 MiB
  metadata + 11 MiB bytecode. `vmmap`: footprint 689.6 MiB = App-Specific Tag 16
  (V8 heap) 526.9 MiB + malloc zone 107.5 MiB resident (75.1 MiB allocated, 31%
  fragmented) + stack 0.4 MiB resident + shared `__TEXT`.
- After a forced GC at that point: used heap 129 MiB, physical 168 MiB, contexts 3. So **278 MiB of 407 MiB used (68%) was dead realms awaiting a major GC**.
  Across 83 forks of `ew.diag`, median used-heap growth was +56 MiB per file
  and native contexts rose 2, 3, 4 … 9 over the first files; median last-file
  RSS 671 MiB (max 1248 MiB), used 385 MiB (max 1031 MiB).
- Managed forks skip the realm-gc hints (`environment.ts`: `managed ? undefined
  : nodeRealmGc()`, documented in `docs/design/realm-mode.md` "Only the built-in
  VM pools use the memory hints"). V8 sizes its next mark-compact from the heap
  left after the last one, so finished realms pile up until V8's growth limit or
  the pool's recycling share stops the fork: 600 MiB RSS / 400 MiB heap, retire
  always at 1.5 shares. Element Web ran 83 forks for 697 realm files (median 8
  files/fork, 1–18); Preact 15 forks for 105 files (median 7). That budget is
  effectively the per-worker peak.
- What is live after GC (`snapcat.py`, Element Web 168 MiB snapshot self size):
  strings 57.2 MiB (230k, mostly module source chunks, e.g. 4.37 MiB chunks),
  ArrayBuffer data 22.2 MiB (a 16 MiB Wasm memory), arrays 22.1 MiB, code 33.8
  MiB (14.4 metadata + 4.0 bytecode + other), shapes 13.2 MiB, closures 8.9 MiB,
  objects 8.5 MiB, module records 0.77 MiB (2731 ModuleWrap, 2576
  SourceTextModule). **DOM & JS runtime objects are only 0.31 MiB** (NodeList
  662, Attr 729, HTMLDivElement 462, Text 159…), module records native
  ContextifyScript 0.22 MiB. Preact's 33.4 MiB snapshot: strings 15.1, code 4.8,
  shapes 3.1, closures 2.1, arrays 2.6, ArrayBuffer 0.62, DOM 0.01 MiB. The
  per-realm cost is Vitest/Vite's module graph, module sources and compiled code
  for the file, not native-dom's DOM objects.
- Scaling is linear in workers (~520 MiB peak footprint per worker on Element Web
  plus ~0.3–0.5 GiB main at peak; at peak Vitest briefly has maxWorkers + 1
  forks alive because a replacement starts before the retiring fork exits):

  | Suite                                       |         4 |         8 |        12 | 15 (default) |         16 |
  | ------------------------------------------- | --------: | --------: | --------: | -----------: | ---------: |
  | Element Web peak footprint MiB              | 3444–3678 | 5578–6131 | 7627–7991 |    9227–9405 | 9974–10086 |
  | Preact peak footprint MiB                   | 1378–1464 | 2038–2085 | 2641–2675 |    2600–2796 |  2857–2938 |
  | Directus peak footprint MiB                 | 3836–4645 | 5385–5750 | 7765–8026 |            – |          – |
  | n8n shard 1/8 peak footprint MiB, 537cb8824 |      4583 |      6859 |     10254 |  11612–11678 |          – |
  | Vuetify peak footprint MiB                  | 2731–3163 | 5314–5343 | 6704–6771 |            – |          – |

  Main process footprint at peak was 307–349 MiB; it later grew to 1.7–1.9 GiB
  while workers exited (Element Web), so peak tree footprint = active workers ×
  ~520 MiB + ~0.3 GiB.

### CPU: fixed per-worker cost matters only on short suites; long suites repeat per-file compile work in every fork

- Preact (105 files, 15 vs 8 workers, `--cpu-prof` worker profiles,
  `data/cpu-phases-preact.txt`): total sampled wall 21.04 s (15 workers) vs
  10.21 s (8). Non-idle JS-thread time 8.17 s vs 5.20 s → fitted fixed cost per
  worker 0.424 s sampled. Per-worker components (15w / 8w): compile 1.997 /
  1.031 s, native load (dlopen) 1.228 / 0.693, realm setup 0.637 / 0.556, GC
  0.609 / 0.352, test run 0.425 / 0.361, module resolve/fetch 0.267 / 0.251,
  evaluate 0.229 / 0.158, VM executor 0.135 / 0.089, other 2.580 / 1.669.
  Instructions: 94.1–95.7 G at 15 workers, 80.6–80.8 G at 8, 89.1–89.9 G at 12,
  73.1–73.4 G at 4 → ~1.9–2.2 G instructions (~0.5 s CPU) fixed per worker on
  top of ~66 G of shared work. Wall hits its floor at 8 workers (1.55 s);
  4 workers take 1.80 s, 12–16 take 1.55–1.59 s. So for short suites halving
  workers from 15 to 8 cuts instructions 15% and wall slightly while saving 0.6
  GiB.
- Element Web (697 realm files; 98 worker profiles, 539 s sampled; main not
  profiled — cpu-prof at 15 workers hangs at exit): idle 26.8%, other 25.4%
  (runMicrotasks 5.2 s, parseChannelMessages 3.5, internalModuleStat 2.6),
  compile 12.6% (`Script[node:vm]` 14.5 s self, `Module` 21.4,
  `createCachedData` 4.5), VM executor 9.2%, GC 8.8%, module resolve/fetch 7.3%
  (mostly `fetchModule` reading files), evaluate 4.3%, test run 3.5%, realm
  setup 1.0% of worker CPU, native load 0.2%. Realm setup is negligible here (1%);
  native-dom's own runtime cost is not the bottleneck. Vitest already keeps
  worker-wide compile caches (`CodeCache` 6.3 MiB and `FileMap` 4.3 MiB retained
  in the snapshot; inline script cache), but they are per worker process and
  rebuilt in every fork: Element Web churned 83 forks (median 8 files each), so
  worker bootstrap/compile is paid 83 times rather than 15.
  Total instructions are flat across worker counts (3.23–3.37 T at 4, 8, 12, 15
  and 16 workers), so fixed per-worker startup is <1% of a long suite's work.
- Why CPU seconds still fell at low worker counts on long suites despite equal
  instructions: E-core use and frequency. P-core share was 99.7% at 4 workers,
  85–95% at 8, 81–86% at 12, 78–85% at 15–16; E cores run at ~2.6 GHz-equivalent
  against 3.5–3.9 GHz on P cores, and P frequency drops under load. Directus
  4 workers: 334 s CPU, 3.40 T instructions; 15 workers in the scale sweep:
  425–438 s CPU, 3.26–3.31 T — same work, slower cores.

## 2. What can be fixed, and measured effect

No change inside native-dom removes most of the per-worker cost while keeping
speed. Three prototypes were built and measured (patches in `prototypes/`,
results `data/runs-prototypes.csv`, `data/runs-rule.csv`):

1. **Hints in managed mode** (`prototypes/hints-in-managed.patch`, one line in
   `environment.ts` enabling `nodeRealmGc()` for managed forks). This restores
   all five realm-gc hints. Element Web: forks 83 → 20 (median 44 files/fork),
   leak warnings 105–113 → 50–65, native contexts at file end 8 → 3, per-file
   used-heap growth 56 → 6.7 MiB. Peak footprint 9265/9384 → 8607/8494 MiB
   (−7–8%); Preact 2826/2643 → 2607/2666 MiB (−8% to 0). Wall Element Web
   31.22 → 32.67 s (+4.6%) and 41.86 → 41.61 s (−0.6%); Preact 1.58 → 1.59 s.
   Instructions Element Web −1.2% to −2.8%, Preact +0.6% to +1.0%; CPU seconds
   Element Web 427 → 457 s and 582 → 595 s. Probe totals: major GCs 379 → 869
   (8.8 → 30.7 s), minor 5195 → 4499 (34.1 → 47.1 s). Verdict: small memory cut
   and 4× fewer fork restarts, no speed gain, more GC CPU; does not remove the
   linear per-worker cost (peak comes from concurrent heavy files' live heap).
2. **V8 `Isolate::SetMemorySaverMode`** (`prototypes/hints-and-memory-saver.patch`
   = hints + a new native-core export `v8MemorySaver` resolved by `dlsym` like
   the existing V8 hints, called at `RealmGc.setup`). This is a V8 hint API, not
   a flag. It cuts V8's heap growing factor and lowers its incremental-marking
   limit. Element Web peak footprint 4861/4682 MiB (−48–50%), leak warnings 1;
   Preact 1634/1627 MiB (−42%). But wall doubled on Element Web (69.41/91.72 s
   vs 31.22/41.86) and instructions doubled (6.89–7.00 T vs 3.27–3.36 T;
   GC-heavy); Preact wall +13% (1.75/1.76 vs 1.58/1.55), instructions +29–31%.
   Verdict: rejected as a default; V8's aggressive memory mode trades the realm
   speed gain for memory.
3. **Worker-count rule** (`packages/vitest/src/node/realm-pool.ts`, commit `4b5e90430`, see section 3): the only change that produced a usable gain while
   keeping or improving speed.

Related measurements from a sibling native-dom lab on the same Mac (native
24de314e4, Node 26.15.0, 4 workers, paired interleaved blocks, peak = tree RSS
sampled every 20 ms; `results.md` in its lab) agree and add one caveat: hints
in managed forks (its arm K = prototype A) saved 12–25% peak RSS with wall
−0.6% to +1.3% and CPU +1.7% to +8.7% on Preact, Umbraco.UI, React Query and
VueUse browser, but regressed a 78-file Directus subset by +18–20% wall and
+20–23% CPU with no RSS gain. The cause was hint 4 (early marking): on the
worker running the large translation file, major GCs went 4 → 7, committed
heap 1.36 → 2.21 GB and RSS 1.61 → 2.55 GB; across workers majors 23 → 45 and
major pause 288 → 780 ms. Its 4-worker quiet sweep confirmed arm X (hints
without early marking): wall +0.2–1.5%, RSS −13.7% to −25.6% on Preact,
Umbraco.UI, VueUse and React Query and −0.9% on Directus (+0.7% wall), CPU
+2.8% to +11.8%; K's Directus wall regression stayed +16.4%. At 15 workers
(6 blocks, saturated) X's memory saving nearly vanished as it did in our
Element Web run: wall −0.7% to +0.9%, CPU +0.3% to +3.8%, RSS only −6.4%
VueUse, −5.6% Directus, −4.2% Umbraco.UI, −1.1% Preact, +0.1% React Query,
while K's Directus wall regression was +13.4%. On a constrained
runner (3 workers and the coordinator confined to 4 efficiency cores with
`taskpolicy -b`), X's CPU cost became wall time: +2.6% Preact, +2.8% VueUse,
+3.4% Umbraco.UI, +8.1% Directus, +8.2% React Query, for RSS −13.9% to
−29.6% (Directus −3.0%); two X runs failed timing-sensitive tests that A/Z
passed. So if hints are ever enabled in managed forks, early marking should
be dropped or guarded first; at high worker counts or on runners without
spare cores they buy little memory for a wall or CPU cost. It also found worker memory outside the V8 heap is
34–41% of a worker at its peak and the coordinator is 9–30% of the tree peak
(Preact coordinator 389 MiB peak, 36–61 MiB live after major GCs).

A follow-up found one cost that Vitest can remove (section 5): every realm reads
the transformed text of all its modules again. Sharing it per worker cuts
Element Web's instructions 7–10% but its peak footprint only 1–2%.

Other options ruled out or upstream-only: cross-worker V8 compile cache
(Vitest already caches within a worker; sharing across workers needs upstream
Vitest/Node; Node's `NODE_COMPILE_CACHE` was already rejected as a default in
`docs/diagnostics.md` for +56–65 MiB PSS and Node 22/24 miscompiles); lazier
native-dom runtime setup (realm setup is 1% of Element Web worker CPU, 5–6% of
Preact's fixed cost); smaller realm state (DOM objects are 0.01–0.31 MiB per
realm vs 33–168 MiB of Vitest module graph/sources/code). Fewer GC threads per
isolate is a V8 flag (`--v8-pool-size`), which belongs to the user, not
native-dom.

## 3. Worker-count rule

A rule is still needed. Best fixed count per suite from `data/runs-step1.csv`
and `data/runs-scaling.csv` (quiet rows; contentions marked):

| Suite                                 | Current default                   | 4                        | 8                        | 12                       | 15/16                          | Best fixed                       |
| ------------------------------------- | --------------------------------- | ------------------------ | ------------------------ | ------------------------ | ------------------------------ | -------------------------------- |
| Preact                                | 15: 1.57 s / 2.6–2.8 GB           | 1.80 s / 1.4 GB          | 1.55 s / 2.06 GB         | 1.56 s / 2.65 GB         | 16: 1.59 s / 2.86 GB           | 8                                |
| Vuetify                               | 4 (cap): 40.6 s / 2.7–3.2 GB      | 40.8–42.7 s / 2.8–3.1 GB | 30.8–31.3 s / 5.3 GB     | 30.9 s / 6.7 GB          | –                              | 8                                |
| Directus                              | 4 (cap): 23.9–26.2 s / 3.9–4.6 GB | 21.6–26.1 s / 3.8–4.2 GB | 14.4–16.9 s / 5.4–5.8 GB | 12.3–17.2 s / 7.8–8.0 GB | –                              | 12 (untested 15/16)              |
| n8n shard 1/8 (main with t640, quiet) | 15: 22.7–23.0 s / 11.6–11.7 GB    | 38.7 s / 4.6 GB          | 24.7 s / 6.9 GB          | 22.7 s / 10.3 GB         | –                              | 12 (8 saves 3.4 GB for +8% wall) |
| Element Web                           | 15: 31.2–39.2 s / 9.2–9.4 GB      | 75.6–75.7 s / 3.4–3.7 GB | 47.9–50.5 s / 5.6–6.1 GB | 41.0–44.7 s / 7.6–8.0 GB | 16: 41.0–46.8 s / 10.0–10.1 GB | 15 (wall), 12 (memory)           |

Observations: Preact and Vuetify reach their wall floor at 8 workers; 12 adds
1.4–2.6 GB with no wall gain. Directus is hurt badly by the current four-worker
cap (23.9–26.2 s at 4 vs 10–17 s at 12). Element Web keeps getting faster to 15
but 16 adds no wall gain over 15; 12 costs ~5–10% wall for 16% less memory.
n8n shard 1/8 needs only 8–12; its 15-worker default uses 11.5–11.8 GiB. Every
suite's peak scales ~520–650 MiB per worker, so with no user option the cap
must come from the machine.

**Prototype rule** (`implicitWorkerLimit()` in `configureRealmPool`, commit
`4b5e90430`):

```
limit = max(1, min(availableParallelism() - 1,
                   performance cores (macOS hw.perflevel0; Linux max cpu_capacity),
                   floor((constrainedMemory || totalmem) / 4 / 590 MiB)))
```

It applies only when Vitest says the worker count was implicit
(`providedOptions.maxWorkers === false`), and for multi-project runs only when
every project is implicit (Vitest requires projects in a sequence group to agree
on `maxWorkers`). An explicit CLI or config `maxWorkers` still wins: Element Web
with `--maxWorkers=16` ran with 16 workers' 10.07 GB peak and 16-worker
instruction profile (vs the rule's 12 workers, 7.5–7.8 GB). On this Mac the
limit is 12 (12 P cores; RAM/4 ÷ 590 MiB = 27). On a 4-CPU/16 GB CI runner the
formula gives min(3, 4, 6) = 3, the same as Vitest's default; the current cap
of 4 never binds there (arithmetic only — not run under a CPU-limited VM).

Measured effect (`data/runs-rule.csv`, quiet machine, 54d80d6f3 packages plus
this rule):

| Suite                         | Default                   | Rule                    | Change                                 |
| ----------------------------- | ------------------------- | ----------------------- | -------------------------------------- |
| Element Web (15 → 12 workers) | 31.2–39.2 s, 9.2–9.4 GB   | 34.2–34.7 s, 7.5–7.8 GB | wall +0–10% (within spread), peak −17% |
| Directus (4 → 12)             | 23.9–26.2 s, 3.9–4.6 GB   | 10.3–13.9 s, 7.5–9.7 GB | wall −47% to −61%, peak +1.9–3.5 GB    |
| Vuetify (4 → 12)              | 40.6 s, 2.7–3.2 GB        | 30.9–33.0 s, 6.3–6.4 GB | wall −19% to −24%, peak +3.4 GB        |
| Preact (5.0.0, unchanged)     | 1.57–1.64 s, 2.6–2.8 GB   | 1.64 s, 2.8 GB          | unchanged; Vitest 5.0 lacks the flag   |
| n8n (5.0.1, unchanged)        | 21.5–23.1 s, 11.5–12.0 GB | 23.1 s, 12.0 GB         | unchanged; Vitest 5.0 lacks the flag   |

The rule with 12 workers gives Vuetify the same wall as best-fixed 8 but 1.1 GB
more memory, and Preact (if it could apply) would also prefer 8 with 0.6 GB
less; a tighter cap (8) would add ~20% wall to Element Web. A good next step,
not prototyped here, is a browser-mode cap of 8 alongside the 12-worker node
cap, or Vitest exposing the implicit flag on 5.0 so Preact/n8n get the rule too.

## 4. Proposed docs/design/realm-mode.md section, upstream drafts, limitations

Replace the paragraph "The plugins configure worker reuse after Vitest resolves
overrides. For a single project, they cap the worker count at four when Vitest
identifies the count as implicit. Vitest 5.0 lacks that information, and
projects in one sequence group must agree on a count. Those cases keep Vitest's
count." with:

> The plugins configure worker reuse after Vitest resolves overrides. When
> Vitest chose the worker count itself, they cap it at the smaller of the
> machine's performance cores and a quarter of memory at the 600 MiB fork share
> (12 on a 16-core 64 GiB Mac; 3 on a 4-core 16 GiB runner, unchanged from
> Vitest's default). Each worker's peak footprint grows about 520 MiB with the
> files it runs, dominated by V8's dead realms and module graph, so the cap
> keeps peak memory linear in performance cores rather than in every logical
> core; workers above the performance-core count spill onto efficiency cores
> without reducing wall time on short suites. An explicit `maxWorkers` from the
> command line or config is never changed. Projects in a sequence group all
> receive the same cap when every project is implicit. Vitest 5.0 does not
> report whether the count was implicit, so those projects (Preact, n8n) keep
> Vitest's count; Vitest 5.1 reports it through `providedOptions.maxWorkers`.
>
> The hints below are disabled in managed forks: workers there are retired at a
> fixed 600 MiB RSS / 400 MiB heap share instead. Enabling them cuts fork
> restarts about 4× and peak footprint about 8% on Element Web, but costs ~5–7%
> CPU and does not change peak (the peak is live heap inside heavy files).
> V8's `Isolate::SetMemorySaverMode` cuts peak footprint by 42–50% but doubles
> Element Web's wall time, so it is not used.

One upstream draft is in section 5 (Vitest, not filed). Otherwise: Vitest 5.0's
`captureProvidedOptions` does not record `maxWorkers`, so plugins cannot tell an
implicit count from an explicit one and must not cap 5.0 projects; Vitest 5.1
records it. A cross-worker V8 compile cache would need Vitest/Node support (a
worker process rebuilds its Vitest/Vite compile caches; Node's
`NODE_COMPILE_CACHE` remains rejected per `docs/diagnostics.md`).

Limitations:

- Element Web exits 1 with 16 failing tests (8308 passed, 151 skipped) in every
  run, identical to the pre-existing probe baseline; harness accepts one more
  known failure. n8n's shard passed all 3185 tests but exited 1 on most runs
  from the late dynamic-import rejection above (one on 54d80d6f3 too); Vuetify
  reports 1452 passed / 39 failed consistently; Directus 118865 passed, 0
  failed.
- Foreign benchmark load overlapped many directus/n8n/scale runs
  (`foreign_mean` in the CSVs); wall and CPU seconds there are noisy — the
  Element Web 15-vs-8-vs-12 quiet rows and Preact/Vuetify rows are clean,
  Element Web's own spread is ±10 s between identical quiet runs.
- This study did not run Chromium side by side; the memory bar references
  `docs/benchmarks.md` (Preact Chromium ~1067 MB PSS, realm mode ~1198 MB at the
  old 4-worker cap). Best-fixed 8 on Preact (2.06 GiB footprint) is above that
  bar; only memory-saver mode gets closer while costing wall, so a worker rule
  alone does not meet the Preact bar.
- t640 (`762597689`) and `44c1d2ad8` landed during the study; n8n was
  re-measured on main `537cb8824` (`data/runs-t640.csv`: 4w 38.7 s, 8w 24.65 s,
  12w 22.66 s, 15w 22.7–23.0 s; instructions 1.91–1.97 T flat; peak 4.6 GB at 4
  to 11.7 GB at 15). n8n still exits 1 in the 8/12/15 runs on that base with
  "Vite module runner has been closed" unhandled rejections from a late dynamic
  import in `WorkflowPreviewsAboveAssistant.test.ts` (all 3185 tests pass; the
  4-worker run had none), so it is not the realm `fetch` TypeError t640 fixed.
  Other suites were measured on `54d80d6f3`.
- Footprint is macOS `ri_phys_footprint` summed over the process tree, not PSS;
  Linux CI arithmetic for the rule is unverified; Linux P-core detection via
  `cpu_capacity` was not exercised here.
- Prototype C was not probed (GC statistics inferred from instructions/wall);
  Element Web's main-process profile is missing because cpu-prof at 15 workers
  hangs at exit; heap snapshot retained-size per realm could not be isolated
  with dominators because synthetic roots hold the context.

## 5. Follow-up: every realm re-reads its modules' text (Vitest)

**Sharing the transformed module text across a worker's realms is worth
proposing to Vitest for CPU. Under `realmPool()` it does not lower
peak memory. On Vitest's built-in vm pools it lowers both ("Without native-dom"
below).** Measured on
native-dom main `537cb8824` (release binding), Vitest 5.1.2, default worker
counts, same machine and Node as above, no foreign load (`foreign_max` 0 in
every run), rounds in opposite order (`data/runs-shared-text.csv`):

| Element Web, 15 workers | Control round 1 / 2 / 3 | Shared text round 1 / 2 / 3 | Change per round       |
| ----------------------- | ----------------------- | --------------------------- | ---------------------- |
| Instructions, G         | 3280 / 3354 / 3359      | 3060 / 3131 / 3033          | −6.7% / −6.6% / −9.7%  |
| Cycles, G               | 1468 / 1487 / 1475      | 1337 / 1349 / 1304          | −9.0% / −9.3% / −11.6% |
| System time, s          | 57.7 / 62.6 / 66.1      | 43.1 / 43.0 / 46.7          | −25% / −31% / −29%     |
| User + system, s        | 449.5 / 480.8 / 499.1   | 423.4 / 423.4 / 482.1       | −5.8% / −11.9% / −3.4% |
| Wall, s                 | 32.54 / 36.00 / 37.06   | 31.81 / 31.07 / 35.73       | −2.2% / −13.7% / −3.6% |
| Peak footprint, MiB     | 9307 / 9315 / 9337      | 9137 / 9193 / 9168          | −1.8% / −1.3% / −1.8%  |
| Processes over the run  | 80 / 93 / 99            | 75 / 84 / 69                |                        |
| Realm-leak warnings     | 129 / 101 / 106         | 82 / 88 / 96                |                        |

All six runs passed 8,308 tests, failed the same 16 and skipped 151. Wall is the
noisy row: the three controls alone span 32.5–37.1 s and the core frequency fell
from round to round (3.46 → 3.06 G cycles per CPU second on control), so read the
instruction and cycle rows first. Directus at its default worker count, two rounds: wall 19.53 /
19.50 → 18.35 / 18.76 s (−6.0% / −3.8%), instructions 1071 / 1052 → 1010 / 1032 G
(−5.6% / −1.9%), 118,865 tests passed in all four; its peak footprint moved more
between the two controls (4539 / 3819 MiB) than between arms (3856 / 5089 MiB).

What the realms repeat:

- Externalized files already share one source string per worker. In the Element
  Web file-10 snapshot (`data/heap-snapshot-module-text.txt`), one 0.60 MiB
  Vitest chunk is held by `FileMap`, by its `CodeCache` entry and by both live
  realms' scripts.
- Inlined modules share their compiled script (`vmInlineScriptCache`, keyed by
  environment and module id), but `fetchModule` in `startVitestModuleRunner`
  still runs `splitSourceMap(readFileSync(tmp, 'utf-8'))` for every module of
  every context, and the module node keeps that text while the realm lives. The
  same snapshot holds a 4.37 MiB module text twice, once per live realm.
- Size, from a preload that counts `fs.readFileSync` in the forks
  (`scripts/readprobe.cjs`, `data/module-text-reads.txt`): an Element Web test
  file reads a median 963 cache files and 24.2 MiB of text (p90 24.5, max 36.5),
  while a fork sees only 1,008 distinct files and 25.0 MiB over its whole life.
  83% of the reads and 84% of the bytes had already been read by the same fork:
  315,037 reads, 8.5 GiB and 13.3 s on the forks' main threads in one run.
  Directus reads a median 2.7 MiB per file (p90 23.5), 58% of it repeated
  (151 MiB, 0.24 s). Preact (Vitest 5.0.0, fs module cache off) repeats the reads
  on tmp copies instead: 1,542 reads, 78% of them repeats (89 of 108 MiB).

Prototype (`prototypes/vitest-shared-module-text.patch`, applied to the
installed Vitest by `scripts/patch-vitest.py` and switched on with
`RW_TEXT_CACHE=1` so both arms run the same files): a worker-wide map from the
cache path to `{ code, sourceMap }`, used only in vm pools. Element Web's cache
reads fell from 380,548 (10.1 GiB) to 42,282 (1.0 GiB) with no repeats left, and
the forks started fell from 65 to 40 in that diagnostic pair.

Why the peak stays: a worker grows to the pool's recycling share whatever it
allocates (section 1), so 9 GiB less allocation shows up as fewer fork restarts
and less system time, not as a lower ceiling. The worker-count rule in
section 3 is unchanged by this.

Limits: three rounds on Element Web and two on Directus. Vuetify was not
patched. Preact and n8n run Vitest 5.0.x, whose module runner has the same reads
in a shape the patch script does not match, so they were not timed.
Watch mode was checked on a one-file fixture (`scripts/watch-check.py`,
`data/watch-mode.txt`): with the patch on, editing a dependency to 2 and then 3
under `vmForks` and `vmThreads` (fs module cache on and off) and under
`realmPool()` (on and off) started a new worker on each rerun (a new fork PID on
`vmForks` and `realmPool()`, a new worker thread on `vmThreads`), and the test
saw each new value, so the map never served stale text. That matches the
existing comment next to the code, that a worker is recreated when a module is
invalidated. Each
worker keeps one copy of the text it has read, 25.9 MiB on Element Web. Upstream
`main` still reads per context (checked 2026-12-15, latest release v5.1.2).

### Without native-dom: Vitest's built-in vm pools

The reads are Vitest's own, so the same patch was timed with native-dom out of
the run: happy-dom 21.0.4 (the environment Element Web's and Directus's files
pick upstream) on `--pool=vmForks` and `--pool=vmThreads`, Vitest 5.1.2, default
worker count (15), same machine, three rounds in alternating order
(`data/runs-builtin-pools.csv`). Element Web's own pool is `threads`; the vm
pools were chosen with `--pool`.

| Element Web, happy-dom          | Control round 1 / 2 / 3 | Shared text round 1 / 2 / 3 | Change per round         |
| ------------------------------- | ----------------------- | --------------------------- | ------------------------ |
| `vmForks` wall, s               | 33.60 / 34.21 / 36.60   | 31.01 / 31.04 / 32.93       | −7.7% / −9.3% / −10.0%   |
| `vmForks` instructions, G       | 3422 / 3365 / 3327      | 3028 / 3031 / 3020          | −11.5% / −9.9% / −9.2%   |
| `vmForks` system time, s        | 37.8 / 40.9 / 41.3      | 21.8 / 21.7 / 23.0          | −42% / −47% / −44%       |
| `vmForks` peak footprint, GiB   | 29.5 / 30.5 / 29.3      | 26.9 / 26.8 / 26.7          | −8.6% / −12.2% / −8.7%   |
| `vmThreads` wall, s             | 54.28 / 40.74 / 58.08   | 31.24 / 33.64 / 32.34       | −42.4% / −17.4% / −44.3% |
| `vmThreads` instructions, G     | 3783 / 3542 / 3879      | 3213 / 3207 / 3166          | −15.1% / −9.5% / −18.4%  |
| `vmThreads` system time, s      | 148.9 / 77.1 / 170.8    | 37.0 / 37.4 / 31.0          | −75% / −52% / −82%       |
| `vmThreads` peak footprint, GiB | 44.5 / 42.0 / 48.8      | 31.8 / 33.9 / 35.2          | −28.5% / −19.4% / −27.9% |

- The repeat share is higher than under `realmPool()` because the forks live
  longer: 11 forks ran 811 files, and 96% of their module reads were repeats
  (377,100 of 392,039; 10.0 of 10.3 GiB; 23.4 of 24.4 s of read time). A test
  file reads the same median 963 files and 24.2 MiB.
- Peak memory falls here and not under `realmPool()`. The likely reason, not
  tested: these pools do not retire a fork at a 600 MiB share, so allocating
  less lowers the ceiling instead of the number of restarts.
- The `vmThreads` control is unstable (40.7–58.1 s) and peaks at 42–49 GiB on a
  64 GiB machine. Paging was not measured, so memory pressure may be part of
  its wall and system time. The patched runs stay at 31.2–33.6 s.
- Test results are not identical between runs in either arm: `vmForks` runs
  passed 8,293–8,296 and failed 4–6, `vmThreads` runs passed 8,272–8,278 and
  failed 7–8, with 151 skipped throughout. Which tests flip was not compared.
  One patched `vmForks` run (round 1) overlapped a burst of other load
  (`foreign_mean` 55); the rest had none.
- Directus on `vmForks` shows no reliable change: wall 14.39 / 9.86 / 10.17 →
  9.61 / 9.34 / 12.63 s and instructions 1115 / 973 / 971 → 938 / 934 / 983 G.
  Round 1's control was the first run of that configuration, with no warmup.
  Only system time fell in every round (14.9 / 12.9 / 13.2 → 9.3 / 9.3 / 10.3 s).
  All six runs passed 118,864 tests and failed one. Its test files read a median
  2.7 MiB of module text against Element Web's 24.2 MiB.
- `fsModuleCache` is not required. It is on by default in 5.1.2 (off in 5.0.0),
  and then every pool's workers get a cache path to read. With it off, the fork
  pools still get a tmp copy of each module (`ForksPoolWorker.cacheFs`, which
  `VmForksPoolWorker` inherits) and read it the same way; that is the Preact
  case above. `vmThreads` with the cache off receives the code over its message
  channel and was not measured.
- Pools without vm contexts are untouched by the patch and were not measured.

### Draft for vitest-dev/vitest (not filed)

**Title** vm pools read every module's text from disk again for each test file

In vm pools every test file runs in a new context with a new module graph. For
each inlined module of each context, `fetchModule` in `startVitestModuleRunner`
runs `splitSourceMap(readFileSync(tmp, 'utf-8'))`, although the compiled script
is already shared per worker through `vmInlineScriptCache`. Workers get a `tmp`
path whenever `fsModuleCache` is on (the default in 5.1.2), and in the fork
pools also when it is off, from the tmp copies made for them.

Measured on Element Web's unit tests (811 test files, happy-dom 21.0.4, Vitest
5.1.2, Node 26.15, 16-core M4 Max with 64 GiB, 15 workers). With
`--pool=vmForks` a test file reads a median 963 module files and 24.2 MiB, and
96% of the reads (377,100 of 392,039; 10.0 of 10.3 GiB in one run) were of files
the same fork had already read.

Keeping the split result per worker, keyed by `tmp` and only when a vm context
is in use, gave these results over three runs of each side in alternating order:

| Element Web, happy-dom       | Before             | Shared text        | Change       |
| ---------------------------- | ------------------ | ------------------ | ------------ |
| `vmForks` wall, s            | 33.6 / 34.2 / 36.6 | 31.0 / 31.0 / 32.9 | −8% to −10%  |
| `vmForks` instructions, G    | 3422 / 3365 / 3327 | 3028 / 3031 / 3020 | −9% to −12%  |
| `vmForks` peak memory, GiB   | 29.5 / 30.5 / 29.3 | 26.9 / 26.8 / 26.7 | −9% to −12%  |
| `vmThreads` wall, s          | 54.3 / 40.7 / 58.1 | 31.2 / 33.6 / 32.3 | −17% to −44% |
| `vmThreads` instructions, G  | 3783 / 3542 / 3879 | 3213 / 3207 / 3166 | −10% to −18% |
| `vmThreads` peak memory, GiB | 44.5 / 42.0 / 48.8 | 31.8 / 33.9 / 35.2 | −19% to −29% |

Peak memory is the largest sampled sum of physical footprint over the process
tree. The `vmThreads` runs without the change reached 42–49 GiB on this machine,
so part of their wall time may be memory pressure; I did not measure paging. A
few tests are flaky under the vm pools on both sides (4–6 failures of 8,300 on
`vmForks`, 7–8 on `vmThreads`), and I did not compare which tests flip. A
second project, Directus, whose test files read a median 2.7 MiB of module text,
showed no reliable wall or instruction change over three runs; only its system
time fell (22–37%).

The worker keeps one copy of the text it has read (about 26–32 MiB here). The
existing comment "if module is invalidated, the worker will be recreated" is
what makes a per-worker key safe, and watch mode agrees: editing a dependency
under `vmForks`, `vmThreads` and native-dom's `realmPool()`, with
`fsModuleCache` on and off, restarted the worker each rerun and picked up the
new code. Reading the text lazily when the script cache already has the module
would save more, and I have not tried it.
