# Regression CI: three tiers

Status (2026-12-09): tier 1 and tier 2 are drafted, not enabled (see "Enabling"). The
harness parts they use are on `main`. The thresholds proposed below for the screen, paired
timing and memory budgets are adopted (see "Adopted thresholds"); the user left the choice
to the coordinator of the ecosystem-harness sessions, which adopted them as proposed. Calibration numbers below were measured on
`0c51efb` in a Claude Code cloud container (4 vCPU, 15 GiB).

The regression check this replaces timed whole real-world suites one after another on one
machine. It took hours, so it ran rarely, and wall times on one machine moved by more than
the regressions it was meant to catch. The three tiers split it by what each signal needs:
exact counters on every push, pass counts and memory every night, and timing only where a
paired, controlled measurement can resolve it.

| Tier | When                       | Where                                  | Wall           | Blocks                               |
| ---- | -------------------------- | -------------------------------------- | -------------- | ------------------------------------ |
| 1    | every push to `main`       | native-dom CI (`screen` job, CodSpeed) | about 5-10 min | a counter CHANGED past the threshold |
| 2    | nightly                    | monitor-native-dom (matrix workflow)   | about 15 min   | nothing; alerts                      |
| 3    | weekly or before a release | a quiet machine, by hand               | hours          | nothing; recalibrates the budgets    |

## Tier 1: every push

Two jobs, both on push to `main`:

- **Measurement screen** (`screen` in `ci.yml`): the push's base commit (`github.event.before`,
  or the parent for a new branch) against its head, with `--fail-on-changed`. Each side is
  built by `screen:side` (`packages/bench/src/screen/side.ts`): a detached worktree, a
  release binding with `layout,alloc-counter`, and the runtime, Vitest and Jest packages.
  The built files are cached by commit (`screen-side-<sha>`), and each run saves its head,
  so the next push finds its base in the cache and builds only its head. Both sides are
  built the same way, so a difference in build flags can't show up as a change. The probes
  and their counters are in `performance.md`, "Measurement screen".
- **CodSpeed** (`codspeed.yml`, already running): instruction counts of the microbenchmarks
  under simulation, which CodSpeed compares with the base itself.

A screen row is CHANGED when the sides' ranges don't overlap and the change exceeds twice
the larger side's spread and 1%. The job fails only on a counter row (not a time row)
CHANGED by more than `--threshold` percent. Time rows are printed and never block: they
vary 15-130% between processes. A change that moves a counter on purpose says so in its
commit message; the job's summary lists the rows.

### Thresholds

Six A/A runs with `--runs=3`, the two sides built separately from the same commit with
`screen:side` (36 counter rows and 23 time rows each):

- No counter row was CHANGED in any run. 26 of the 36 counters were identical on both
  sides in every run, the Rust allocator counts among them. The largest counter
  differences were `layout/jsBytesPerOp` (up to 2.8%, but its spread within a side is
  25%, so it can't be CHANGED) and `jest-file-cycle/retainedBytesPerFile` (1.4%); the
  rest stayed under 0.4%.
- Time rows were CHANGED in 3 of 138 row-runs, with deltas up to 54%, which is why
  time rows never block.
- A positive control, 40 KB of comment appended to one side's runtime `dist/index.js`,
  failed the run as it should: `runtime:index-closure` +237%, `runtime:dist-js` +2.4%.

Adopted: block on a counter row CHANGED by more than **2%** (`--threshold=2`, the default),
with `--runs=3`. On the A/A, no counter got within the CHANGED rule, and only the one
noisy counter (which the spread rule excludes) went past 2%. Revisit after the first
weeks of CI runs. If a counter flakes on the runners, exclude it with `--ignore`
rather than raising the threshold for all of them.

### Cost

Measured in the container: a side builds in about 2.5 min with cold Cargo dependencies
and 45 s with them cached, and the screen itself takes about 35 s at `--runs=3`. With
the Cargo cache and the base from the cache, a push pays one side's build plus install
and the screen: about 3-5 min locally, and 5-10 min on a standard runner. A cache miss on
the base (the first push, or a push after the cache was evicted) adds one more build.

## Tier 2: nightly

A scheduled workflow in monitor-native-dom (`nightly.yml`), on native-dom's `main`:

1. **Plan:** resolve `main` to a commit, and pick last night's packed build (the newest
   `nightly-packed-*` cache). Skip the paired timing when the commit is the same.
2. **Build:** one job builds and packs native-dom (release binding with `layout`, then the
   packages: `scripts/build-native-dom.sh`), cached by commit, and uploads tonight's and
   last night's tarballs as artifacts.
3. **Matrix:** about 28 jobs, each under about 15 min on a standard runner. Each restores
   its checkouts (cache key: pin plus setup-script hash, as `run.yml` already does),
   installs the packed build and runs its entries once on native-dom.
4. **Summary:** merges shards (`bench:real:merge`), checks failures and peak memory
   (`bench:real:guard --memory-only`), collects the paired ratios, writes the run summary,
   and fails the run on an alert.

### Jobs

Grouped by checkout, so a job sets up one checkout:

| Job                    | Entries                                                                                                        | Paired timing          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------- |
| tanstack-query         | tanstack-react-query, tanstack-solid-query, tanstack-lit-query, tanstack-query-core                            | tanstack-react-query   |
| tldraw                 | tldraw-editor, tldraw-ui                                                                                       | yes                    |
| vueuse                 | vueuse                                                                                                         | yes                    |
| gitbutler              | gitbutler                                                                                                      | yes                    |
| one per library suite  | nuxt-ui, element-plus, reka-ui-core, mui-material, lexical, mantine, react-hook-form, radix-ui, tiptap, svelte | no (counts and memory) |
| ariakit (2 shards)     | ariakit, `--shard=1/2`, `2/2`                                                                                  | no                     |
| directus, chatwoot     | one job each                                                                                                   | no                     |
| n8n (4 shards)         | `--shard=i/4`                                                                                                  | no                     |
| mattermost (2 shards)  | `--shard=i/2` (Jest)                                                                                           | no                     |
| element-web (2 shards) | `--shard=i/2`                                                                                                  | no                     |
| browser mode (2 jobs)  | vuetify, bits-ui, umbraco-ui, bootstrap / preact, vueuse, base-ui-solid, base-ui-solid-reuse                   | no                     |

The split comes from the budgets in `realworld-baselines.json` (4-core machine): a job's
entries sum to under about 12 min, leaving time for setup on a cache hit. Ariakit (about
11-14 min alone) gets two shards to stay under 15. The list is in the workflow's plan
(`src/nightly-plan.ts`), which checks that every suite and browser-mode project is in
exactly one job.

### Sharding

`--shard=i/n` passes the runner's own `--shard` (Vitest and Jest split by test file) and
records `shard` in the report. A shard's test counts are that part's; `bench:real:merge`
sums the n reports of one suite into a whole run's counts and refuses a missing or
repeated shard. Peak memory of a merged run is the largest shard's, close to an unsharded
run's because each shard still starts the full worker pool. A shard's wall time is not a
run's, so merged reports are checked with `--memory-only`.

### Caching

| What                            | Key                                         | Saves                                       |
| ------------------------------- | ------------------------------------------- | ------------------------------------------- |
| Packed native-dom               | `native-dom-packed-<sha>`                   | the build job on a re-run                   |
| Last night's build              | `nightly-packed-<run id>`, newest by prefix | the base of the paired timing               |
| A checkout and its dependencies | `checkout-<dir>-<setup key>-node<major>`    | clone and install, the larger part of a job |
| Cargo registry and target       | `cargo-<Cargo.lock hash>`                   | most of the native build                    |

GitHub keeps 10 GB of caches per repository and evicts the least recently used. The app
checkouts are the largest entries (several GB with dependencies), so a week without
nightly runs can evict them and the next run pays setup again.

### Signals

- **Pass counts and unexpected failures**, per suite (summed over shards) and browser-mode
  project. Any unexpected failure or crashed shard alerts.
- **Peak memory** (peak PSS of the run's process tree) against `maxNativePeakPssMB` in
  `realworld-baselines.json`, where a suite sets one. Shared runners have more memory
  noise than a quiet machine; budgets are set at about 15% above the first week's nightly
  maximum, after that week, separately from the local ones if needed.
- **Paired timing** for suites under about 2 min: tonight's build against last night's,
  interleaved in one job, with an A/A control (`bench:real:paired`). Each round runs last
  night's install, tonight's, and tonight's again in a rotating order, after a warmup
  round. Ratios are per round, so drift during the job cancels. A suite alerts when its
  median ratio is past the threshold, further from 1 than any round's A/A, and on the same
  side of 1 in every round.
- **The big apps run once**, for counts and memory only: one run of n8n or Mattermost on a
  shared runner says nothing about time.

### Paired timing

Measured with `bench:real:paired` (5 rounds after a warmup) in the container, on
release `layout` builds of `0c51efb` packed once and installed twice:

| Suite (native-dom median)    | A/A medians: base/head, rep 1 and 2 | Internal A/A medians | Largest single round |
| ---------------------------- | ----------------------------------- | -------------------- | -------------------- |
| tanstack-solid-query (2.6 s) | +4.3%, +2.1%                        | -8.6%, +1.4%         | ±22%                 |
| tanstack-react-query (8 s)   | -0.1%, +3.6%                        | -0.9%, -1.5%         | ±17%                 |
| tldraw-editor (11 s)         | +0.5%, -2.3%                        | +2.1%, -1.6%         | ±14%                 |
| vueuse (22 s)                | -2.4%, +1.6%                        | +0.1%, +0.9%         | ±6%                  |

None of the 8 suite runs flagged. Medians stayed within ±4.3%, except the 2.6 s suite's
internal A/A at -8.6%. A known small change, a 20 ms busy loop when the runtime module
loads, showed +6.0% on vueuse (4 of 5 rounds slower), which is not enough to flag. It
showed nothing on tanstack-react-query or tldraw-editor, where reused workers load the
runtime once.

Adopted: alert at a median past **10%**, further from 1 than every round's A/A, and
slower in every round. Time only suites of about 8 s or more with 5 rounds, or 3 rounds
for suites over 40 s. Suites under that (tanstack-solid-query) stay counts-only: their
A/A medians reach 9%. The rule resolves regressions of about 10% or more on these
suites, not 5%; smaller changes are tier 3's. Shared runners are noisier than the
container, so the first week of nightly runs re-checks these A/A numbers.

### Alerts

The summary job fails when a suite has an unexpected failure or a crashed shard, a peak over
its budget, or a paired ratio past the threshold that its A/A doesn't show. A failing
scheduled run notifies by GitHub's own workflow-failure email to whoever last changed the
schedule; the summary job also opens or comments on one tracking issue in monitor-native-dom
(`GITHUB_TOKEN` with `issues: write`), so no other secret is needed.

### Runner cost

On public repositories standard runners are free (4 vCPU, 16 GB). One nightly run is about
28 matrix jobs of 5-15 min plus a 10-15 min build: about 3-4 runner-hours, about 15-20 min
wall when the matrix runs in parallel (20 concurrent jobs on the free plan). Paired timing
adds 3 runs per round to the fast suites' jobs, which stay under 15 min.

## Adopted thresholds

Adopted on 2026-12-09, as proposed above:

- **Screen:** it blocks on a counter row CHANGED by more than 2% at `--runs=3`. Time rows
  never block. A counter that flakes on the runners goes in `--ignore`, rather than a
  higher threshold for every counter.
- **Paired timing:** a suite alerts on a median slowdown over 10% that is outside every
  round's A/A and slower in every round, and only suites of about 8 s or more are timed.
- **Memory budgets:** about 15% over the first week's nightly maximum, set after that week.

Each is revisited with the data its section names: the first weeks of CI runs for the
screen, the first week of nightly runs for paired timing and memory.

## Tier 3: weekly or before a release

By hand, on a quiet machine (a dedicated cloud container or a local machine with nothing
else running), not automated:

1. Rebuild the release binding and install it (`build:native`, `bench:real:install`).
2. Time every suite warmed, with `--compare --runs=3 --warmup=1`, as AGENTS.md's
   "Real-world harness" describes, and run `bench:real:guard`.
3. Recalibrate `benchmarks/realworld-baselines.json` from the medians, in its own commit,
   and record the run in the shared baselines (`packages/bench/README.md`, "Shared
   baselines").
4. Run browser mode against Chromium (`bench:browser --mode=native-dom,chromium`).
5. Run the screen A/A on the machine (5 runs) and the paired A/A on the fast suites, and
   update the thresholds here if their noise moved.

## Enabling

Nothing here runs yet. What each tier needs:

- **Tier 1:** native-dom's CI turned back on (Actions enabled for the repository), and the
  `screen` job from branch `wip/regression-ci` merged into `ci.yml`. It needs no secret:
  the cache is the repository's. Its first push builds both sides (no cached base); after
  that the base comes from the cache. CodSpeed already runs when CI does.
- **Tier 2:** native-dom public (decision 6 in `ecosystem-harness.md`: the workflow can't
  check out a private native-dom without a token, and public runs would publish builds
  first), then `nightly.yml` from monitor-native-dom's `wip/nightly` merged to its `main`.
  Scheduled workflows run only from the default branch. No secret: `GITHUB_TOKEN` covers
  the caches, artifacts and the tracking issue. The first night has no base for paired
  timing and runs the rest; the memory budgets for CI come from its first week.
- **Tier 3:** nothing to enable.

Until then, the same commands run locally (`pnpm monitor` in monitor-native-dom, the
screen with `screen:side` for each side).
