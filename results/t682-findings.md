# t682: independent review of native-dom main cd8b2b4c^..92a04782 and t680's docs

Reviewed at 92a04782. `cd8b2b4c^..92a04782` is 15 commits, not 14: cd8b2b4 (isolate), 3925078, bbeedad, 0c07e94, 2e468d1, 7fd298f, 91a0136, c379cb5, 943376a, 19d4b60, and t680's five docs commits 23ae62a..92a0478. The brief also names b72e402 (t657), 2fcde51 (t665) and 7006750 (t667), but all three land before cd8b2b4. They were in t669's range (f66428b7..cd8b2b4c), so this review doesn't cover them.

Totals: 0 important, 1 nit (code), 4 docs findings. One code finding was refuted.

## (a) Code: `/code-review` medium

The review ran on the whole range. It returned 2 findings, and I checked both against the code and against GitHub run data.

### Nit 1. A WPT run that a newer push cancels still starts its merge job
- Commit: c379cb5 "ci: run WPT on every push to main and cancel superseded runs". The condition dates from 4d9d2cc, and c379cb5 makes it fire on most landings.
- Where: `.github/workflows/wpt.yml:231` (`merge`: `if: always() && needs.plan.result == 'success'`)
- Defect: `always()` holds after a cancellation. When a run is cancelled after `plan` succeeded, `merge` still gets a runner and downloads whatever shard artifacts exist. The shard upload steps also use `always()`, at :220.
- Evidence: run 49610837944 (push 943376a) was cancelled by the next push at 18:18:44Z, with all 8 shards cancelled. Its "Merge and classify" job still ran from 18:39:27 to 18:39:55 and ended `failure`. The run kept a `wpt-timings` artifact. Run 49613274598 was cancelled during `plan`, so its merge was skipped.
- Failure scenario: two landings less than about 8.5 min apart. The superseded run waits for a runner and then runs a merge that fails, so a cancelled run shows a red job. Under the rule in AGENTS.md (report the branch run), nobody should read it, but it costs runner time and can mislead someone who opens it.
- Suggested fix (not applied): `if: ${{ !cancelled() && needs.plan.result == 'success' }}` on `merge`. Keep `always()` on the shard uploads only if partial timings are wanted.

### Refuted: `implicitIsolate()` and an inline project with `extends: "./other.config.ts"`
- Claim: `packages/vitest/src/node/realm-pool.ts:225` (cd8b2b4) doesn't compare the project's resolved `isolate` with the root's. An inline project whose string `extends` file sets `isolate: true` would therefore be switched to `isolate: false`.
- Why refuted: Vitest 5.1.2 lets an inline entry share the declaring server only when `extends` is absent or `true`, or when the string resolves to the declaring config file itself (`dist/chunks/index.6pLw0FLK.js:7288-7289`: "`extends` doesn't point to the declaring config"). In the scenario, `project.sharedViteServer` is false, so `implicitIsolate` returns false and the user's isolate stays. If `extends` names the declaring file itself, the project's isolate is the root's anyway.

The rest of the range had no findings: the `_childArray` copy in 19d4b60, the clippath map and `getElementsByTagName` in 943376a, the long-timeout budget in 0c07e94/2e468d1, and the GC hints in managed forks, the leftover detector, the hints reporter and its IPC in 3925078/bbeedad. The reviewer couldn't tell whether bbeedad moves a screen counter, so it didn't report a missing commit-message note. The CI screen on that push is where to check.

Skipped as already recorded: README `packages/vitest/README.md:143` "cap ... at four", and the happy-dom manifest's `connectNode` knownGaps entry (3 entries; `docs/compatibility.md:5` says 2 known gaps). Both belong to t681. Also skipped: t669's findings and its t670 correction, and t668/t671's known gaps (long-timeout margin, README run-time estimates).

## (b) Docs: t680's 23ae62ab..92a04782

I checked every added commit reference. Each one resolves to a commit, on `main` or on the named `wip/` branch: 0d93c83, 0ef3782, 1d8836c, 7b4de7e, 7eecb62 and aea8de1 exist on GitHub, and 58a8c9b is on `Dunqing/vitest` as the docs say. I also spot-checked numbers against their commits' messages, and they match: b2a9dd4, 5b58e62, d9af9b5, 4b5990a, 2cbd394, ee561f0, fa6816b, 126f186 (21%), 6331f26 and 1e8b44d. Code facts I checked and found correct:
- `LINK_SLOTS` 8, `LINK_CHUNK_NODES` 1024 (`link_mirror.rs:23-24`)
- 256-slot wrapper chunks (`document.ts:277`)
- `FLAT_TABLE_KEYS` 8 (`type-table.ts:8`)
- `STALE_LOCK_MS` 60 s (`build/code-cache-loader.js:178`)
- `BYTES_PER_TEXT_BYTE` 6 + 256 (`stylo/sheets.rs:252-258`)
- `COMPILED_SELECTOR_LIMIT` 1024, `MATCH_SLOTS` 2048
- `LINEAR_SLOT_LIMIT` 16 (`slots.rs:47`)
- parser cache 16 entries and 64 KB (`parser/cache.rs:19-20`)
- `implicitWorkerLimit()` and its 600 MiB / 4 share, which equals options.md's "one worker per 2,400 MiB" (`realm-pool.ts:21,177-183`)
- the four remaining `[...childNodes]` copies
- `shadow-dom/declarative` as the only shadow-dom manifest folder
- happy-dom totals 5,066 / 397 / 0 (`upstream-report.json`)

On trims: the removed dialog-popover "Not done" item (Tab navigation skipping inert elements) is done. `sequentialFocusNavigation` (`html-interaction.ts:1485`) filters through `canFocus`/`isDisabledOrInert` (:227, :415). The undo-sweep reasons cut from realm-mode.md's leftover detector are still in Managed forks (`realm-mode.md:33`). No other useful content was lost.

### D1. Two relayout numbers cite measurement builds as if they were the change
- Where: `docs/design/incremental-layout.md:11`
- Claim: "the next geometry read takes 32 us … 1.9 ms with 2,000 (126f186). Any style or class change and a geometry read cost about 220 us in a 600-element document … (59b7b5d)."
- Evidence: in this doc a parenthesized SHA names the change commit (b2a9dd4, 80f6f63, b4f4c66). Here 126f186 is "perf(vitest): install window accessors without running their getters", and 59b7b5d is a README docs commit. Neither changed layout. They are the builds that t518 and t546 measured on: t546's profile is "main 59b7b5d, release --features layout binding". The same paragraph's "Native style and layout together are under 2% of base-ui-solid's CPU" has no commit or build at all.
- Suggested correction: "(measured on 126f186, release layout binding, t518)" and "(measured on 59b7b5d, release layout binding, t546)". Give the base-ui-solid share's build, or drop the number.

### D2. selector-engine.md describes a removed cache in the past tense with no "before"
- Where: `docs/design/selector-engine.md:44`
- Claim: "Native code parses a selector string passed without a handle on every call. It kept one parse per distinct string for the document's life, about 1 KB per `:target` fragment (0cec478)."
- Evidence: 0cec478's message says the cache kept a parse per distinct string and that it was removed. Read cold, "It kept" can mean the code still keeps one.
- Suggested correction: "… on every call. Until 0cec478 it kept one parse per distinct string for the document's life, about 1 KB per `:target` fragment."

### D3. The two descriptions of 2cbd394 list different events
- Where: `docs/design/performance.md:16` ("clicks, pointer, key and focus events") against `docs/design/shadow-dom.md:21` ("clicks, pointer, mouse, key, focus and input events")
- Evidence: 2cbd394's message: "Clicks, pointer, mouse, key, focus and input events are composed". performance.md also gives only the click figure, and shadow-dom.md repeats the whole mechanism.
- Suggested correction: make performance.md's list match, or cut performance.md's sentence to one clause that links to shadow-dom.md:21. AGENTS.md says to point to a decision rather than restate it.

### D4. getting-started.md names only one of the three worker limits
- Where: `docs/getting-started.md:103`
- Claim: "unless you set `maxWorkers` it runs no more workers than the machine's performance cores"
- Evidence: `implicitWorkerLimit()` (`realm-pool.ts:177`) takes the smallest of CPUs − 1, performance cores and memory / 2,400 MiB. options.md and realm-mode.md say so. The sentence is true as an upper bound, but on a 4-CPU, 16 GiB runner the binding limit is CPUs − 1. It is also stated in the getting-started guide as a feature, when the limit applies only if Vitest chose the count.
- Suggested correction: "… it limits the worker count Vitest picks to the machine's performance cores and memory ([Worker count](…))."

Not findings: t-ids and `wip/` branch references are the docs' existing convention.
