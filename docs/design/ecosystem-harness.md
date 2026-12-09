# Ecosystem harness: moving the real-world suites out

Status (2026-12-03): design A chosen; the new repository is `monitor-native-dom`, public.
Phase 1 is in native-dom except the split of `realworld.ts`; phase 2 has started (see
Decisions). The inventory below was measured on `c67ea09` (main, 2026-12-03). Sources for
other projects are shallow clones of the public repositories made on that day:
monitor-oxc `6788dbb`, oxc `a029d8b`, oxc-ecosystem-ci `5ee95b5`, vite-ecosystem-ci
`a576e80`, vite `c126c33`, rolldown `cabdc77`.

## 1. What the harness is today

| Part                         | Where                                                                                                                                                       | Size                                                    |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Runner                       | `packages/bench/src/realworld.ts`                                                                                                                           | 2740 lines; 19 suite definitions (14 libraries, 5 apps) |
| Install of packed native-dom | `realworld-install.ts`, `realworld-native-dom.ts`                                                                                                           | 440 lines                                               |
| Own cost (CPU profiles)      | `realworld-own-cost.ts` + `.test.ts`, `realworld-cpu-prof-exit.cjs`                                                                                         | 670 lines; the test runs in the gate                    |
| Usage counting, phases       | `realworld-usage-{hook,shim}.mjs`, `realworld-phase-reporter.ts`                                                                                            |                                                         |
| Baseline guard               | `scripts/check-realworld-baseline.mjs`, `benchmarks/realworld-baselines.json`                                                                               | 390 lines; 16 suites budgeted                           |
| Known failures               | `benchmarks/realworld-known-failures/*.json` + inline in `realworld.ts`                                                                                     | 15 files, 460 KB, about 3900 tests or patterns          |
| Suite configs                | `benchmarks/realworld-configs/<suite>/`                                                                                                                     | 7 suites                                                |
| Pins and installs            | library pins only in `packages/bench/README.md` clone lines; apps in `packages/bench/scripts/realworld-apps-install.sh` (patches by `sed`, git deps cloned) |                                                         |
| Browser-mode suites          | research branch only: `research/browser-mode/scripts/perf/t58`, `t146`, `t155`, and about 15 `setup*`/`install*` copies (t174 to t265)                      | not in the harness at all                               |

Not part of the harness and independent of it: the screen (`src/screen`), the WPT runner
(`src/wpt`), the happy-dom upstream comparison, microbenchmarks and CodSpeed. A split along
the coordinator's line (move the suites, keep these) is clean at the file level.

### Coupling to native-dom internals

What a move cuts, and what has to change for it:

1. **Install from the workspace.** `realworld-install.ts` packs `packages/*` and copies
   `packages/native-core/*.node` in. Must take a directory of tarballs (or a native-dom
   checkout it builds and packs) instead.
2. **Staleness check.** `staleInstalledFiles` compares the install with `packages/*/dist`
   and the workspace binding. Becomes "the install matches the tarballs it came from"
   (hashes recorded at install time).
3. **happy-dom version.** Comes from native-dom's pnpm catalog. The harness needs its
   own pin, which can then drift from the version native-dom's compat suite uses.
4. **Binding features.** Detected from `NativeDocument` methods the layout and stylo
   builds add (runtime API introspection). Works on any installed build; it is a
   contract to keep stable or replace with an exported feature list.
5. **Own cost** keys on package names (`@native-dom/*`) and Vitest/Jest frame names; no
   workspace paths. Moves as is.
6. **Docs** that cite the harness: `docs/migration.md` (built from the known-failure
   lists), `docs/design/defaults.md` (the 4x own-cost target over
   `realworld-baselines.json`), `docs/contributing.md`, `docs/options.md`
   (`NATIVE_DOM_REALWORLD_ROOT`), `code-structure.md`, `stylo-servo-gaps.md`, AGENTS.md
   (expensive suites, about 25 gotchas), `vite.config.ts` (ignore of
   `benchmarks/realworld-configs/**`).
7. **No CI runs it.** `.github/workflows/` has no real-world job; it is a local and
   cloud-worker tool today.

### How often a change spans both sides

Of the 31 commits since 2026-10-01 that touch the harness or `benchmarks/`, 12 also
change a published package (`packages/{runtime,native-core,vitest,...}`); 19 are
harness-only. Of the 21 that touch known failures, most are runtime fixes that drop
entries in the same commit (`fix(runtime): blur the focused element ...`,
`fix(runtime): activate one element per click ...`).

### Cost of one run

From the baseline budgets (4-core machine, native-dom only, one run, no installs):
about 48 min summed; the longest suites are Mattermost (706 s), Ariakit (640 s), Element
Web (540 s), Directus (215 s). Mattermost peaks at about 8.7 GB.

## 2. What others do

|                   | monitor-oxc / oxc-ecosystem-ci                                                                                                                                                                                              | vite-ecosystem-ci (also hosts Rolldown's)                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suite definition  | JSON list (`runtime-repos.json`: name, repo, sha, ignore, install, test, notes); matrices in `oxlint-matrix.json`                                                                                                           | one `tests/<suite>.ts` per suite calling `runInRepo({repo, branch, build, beforeTest, test, overrides})`; workflows generated from them                 |
| Trigger           | oxc `monitor-oxc.yml`: label or `/monitor-oxc run` (triage permission, refuses a push after the comment); GitHub App token for both repos; `workflow_dispatch` with `{ref: SHA, issue-number, comment-id}`. Also a 3 h cron | vite and rolldown `*-trigger.yml`: `/ecosystem-ci run [suite]`, same checks, App token, `workflow_dispatch`. Scheduled Mon/Wed/Fri (Rolldown: weekdays) |
| Build under test  | built from source at the SHA, cached by SHA, passed to the matrix as an artifact                                                                                                                                            | pkg.pr.new preview of the SHA (trigger waits up to 10 min, 60 for Rolldown's native build); source build as fallback                                    |
| Pins              | full SHAs; weekly bump workflow runs each repo's own tests at HEAD and opens a PR bumping only the green ones                                                                                                               | none: branch HEAD; `verify` runs the project's own tests first                                                                                          |
| Expected failures | per-repo `ignore` globs and notes; a red suite is rerun, then run on original sources: red/green = regression, red/red = upstream rot (warning)                                                                             | mostly disabling the suite; overrides through `pnpm.overrides`                                                                                          |
| Reporting         | edits a PR comment with a suite table (polls the run's jobs)                                                                                                                                                                | Discord per suite; PR comment comparing with the latest scheduled run; no commit status                                                                 |
| Runners           | `ubuntu-latest`, matrix per suite, 30 min timeout                                                                                                                                                                           | `ubuntu-latest`, matrix per suite, 30 min timeout, `--max-old-space-size=6144`                                                                          |
| Timing            | none (only a deterministic size diff, head vs merge-base in one run)                                                                                                                                                        | none                                                                                                                                                    |

Rolldown has no repository of its own for this; its workflows live in
vite-ecosystem-ci, and its CI also runs Vite's tests in-repo from the same run's
artifact on Namespace runners.

What none of them do: timing, baselines, own cost. They answer "did the change break a
downstream suite", pass/fail. That supports the coordinator's line: CI does pass/fail
(and pass counts); timing stays on quiet machines.

Worth borrowing: monitor-oxc's three-way classification (flake, regression, upstream
rot), its SHA pins with a green-gated weekly bump, its skip of a scheduled run whose
inputs are unchanged, Rolldown's resolution of a moving ref to a SHA before the run, and
Vite's comparison against the latest scheduled run.

## 3. Designs

### A. Separate repository, built from source (coordinator's proposal, refined)

- **Moves:** runner, install, own cost, usage hooks, baseline guard, suite pins (as data,
  one file per suite with repo, sha, install steps, patches, configs, excluded files),
  known failures, baselines, app install script, and the browser-mode setups
  consolidated from t245.
- **Stays:** gate, WPT, happy-dom upstream comparison, screen, microbenchmarks, CodSpeed.
- **Input:** a native-dom SHA. The harness checks native-dom out, builds the release
  binding (with and without `layout`), packs the packages once, and hands the tarballs
  to a matrix of one job per suite. Cached by SHA like monitor-oxc. Locally the same CLI
  takes `--native-dom=<checkout>` or `--tarballs=<dir>`.
- **Trigger:** `workflow_dispatch` in the harness (SHA, suites), a nightly schedule on
  native-dom `main` that skips unchanged inputs, and later a dispatch from native-dom's
  CI on push to `main`, using a GitHub App token.
- **Results:** JSON per run on a `data` branch of the harness repo (pass counts, failing
  tests, wall times as data, not gated); a commit status on the native-dom SHA.
- **Known failures:** no versioning needed if one ordering rule holds (see below).
- **Cost:** a public repo gets free standard runners; private needs minutes and probably
  larger runners for Mattermost.
- **Pros:** native-dom stays small and its history clean; the 60% of harness commits that
  are harness-only stop going through native-dom's gate; one harness commit runs both
  sides of an A/B, so the test lists match by construction.
- **Cons:** two repositories for workers; native-dom changes that make a new suite test
  fail need a harness commit first; docs that cite the lists point across repos.

### B. Separate runner, data stays in native-dom

The runner and installs move; pins, known failures, configs and baselines stay in
native-dom and are read at the SHA under test.

- **Pros:** a runtime fix and its known-failure removal stay one commit, as today;
  `migration.md` keeps citing local files.
- **Cons:** the coupling moves rather than going away. A pin bump changes the pin and its
  known failures together, and those are now on different sides of the boundary from the
  runner that installs them. The suite definitions mix runner logic and data (commands,
  `ownHappyDom`, Jest options), so the data format becomes an API between two
  repositories with its own versioning. Most of the churn (19 of 31) is harness-only and
  would still land in native-dom.

### C. Stay in native-dom, restructure in place

Turn `packages/bench`'s real-world part into an `ecosystem/` package in the same
repository: pins as data, one install path, browser-mode setups merged in, a scheduled or
manual workflow in native-dom, results on a data branch.

- **Pros:** no cross-repository changes, no credential, a single checkout for workers.
- **Cons:** the public repository carries the harness's churn and data, and CI minutes are
  native-dom's. The harness-only commits still go through the full gate.

### Known failures across two repositories

Known failures are skipped (`--testNamePattern`), not asserted to fail. So:

- **Adding an entry is safe before the native-dom change lands.** A skipped test that
  still passes is just not run.
- **Removing an entry is safe after the fix lands.**

The rule "add first, remove after" keeps every pair of (harness, native-dom) commits
green without per-entry version ranges. `runInPlace` groups accept failures, so they are
order-safe too.

What breaks:

- Running an older native-dom SHA (a bisect, the parent side of an A/B) against a harness
  that has dropped entries the parent still fails. Fix: `--harness-ref` (run an older
  harness commit) or a `since` field naming the native-dom commit that fixed it, checked
  with `git merge-base --is-ancestor` on the checkout the harness builds from.
- Fixed tests stay skipped until someone removes them. A scheduled `--check-known` job
  that runs the skipped tests and opens a pull request dropping the passing ones would
  find them. Nothing does this today either.

## 4. Recommendation

Design A, in two phases. The first phase is useful whatever is decided, and is reversible
to C.

**Phase 1, inside native-dom.** It doesn't conflict with the current run beyond
`packages/bench` and `benchmarks/`.

1. Done: `bench:real:install` takes `--native-dom=<checkout>`, `--pack=<dir>` and
   `--tarballs=<dir>`, and records the source commit and installed hashes in
   `native-dom-source.json`, which the staleness check reads.
2. Done: every checkout is pinned by full commit in `benchmarks/realworld-repos.json`, with
   a setup script per checkout in `benchmarks/realworld-setup/`, run by
   `bench:real:setup`. Reports record each suite's checkout and commit.
3. Done: the browser-mode projects' pins, setups and configs (from t58, t146, t155 and
   t245) are in the same files and `benchmarks/browser-mode-configs/`, run by
   `bench:browser`, which reports pass counts. The timing scripts stay on the research
   branch.
4. Done: runs report test counts (`tests` in the JSON).
5. Not yet: split `realworld.ts` (B1 in `code-structure.md`). Board tasks still edit it,
   so it waits for a gap between runs.

**Phase 2.**

1. Create the repository and copy the history of the harness paths over with
   `git filter-repo`.
2. Add its workflow: build at a SHA, a matrix per suite, the data branch and the status.
3. Delete the harness from native-dom.
4. Point the docs and AGENTS.md at the new repository.
5. Add the trigger from native-dom when its CI is turned back on.

**Timing stays off CI.** CI reports pass/fail and pass counts, and records wall times
only as data. The one exception, paired timing of the fast suites against the previous
night's build inside one job, is in [`regression-ci.md`](regression-ci.md). Budgets and own cost are checked on a quiet machine or a cloud worker, as
today. The screen stays in native-dom, which is where it compares two checkouts.

### Effect on board work and cloud workers

- **Repositories.** Workers that run suites attach the harness repository (`add_repo`)
  and run `setup-repo` on it, besides native-dom.
- **A/B runs** become one harness checkout with `--sides=base=<native-dom checkout>,head=<...>`.
  This replaces the "parent side needs its own worktree and install" gotcha, though each
  side still needs a build.
- **Briefs.** Those that say `pnpm --filter @native-dom/bench bench:real` change once, in
  phase 2.
- **In-flight tasks** that edit `benchmarks/` or `realworld*.ts` should land before the
  phase 2 cut-over. Cut over between runs.

## 5. Decisions

1. **Name:** `monitor-native-dom`, after monitor-oxc.
2. **Public.** Public repositories get free standard Linux runners. From memory, unchecked:
   GitHub documents those as 4 vCPU and 16 GB for public repositories, and 2 vCPU and 7 GB
   for private ones. Mattermost's 8.7 GB peak fits only the former without capping workers.
   Nothing in the harness vendors suite code, but the app suites' setup patches and configs
   (AGPL, FSL and Sustainable Use licensed projects) are public with it.

3. **Phase 2 starts now, cut-over later** (2026-12-03): the harness is seeded into
   `monitor-native-dom` with its history and a manual workflow, while native-dom keeps its
   copy; harness commits made in native-dom until the cut-over are re-synced. The cut-over
   deletes the harness from native-dom.
4. **Scope: everything** the harness runs moves: library suites, apps and browser-mode
   projects. native-dom keeps the gate, WPT, the happy-dom upstream comparison, the screen
   and microbenchmarks.
5. **Triggers:** manual dispatch, and every push to native-dom's `main`. The push trigger
   waits for native-dom's CI to be turned back on and for a credential.

6. **No Actions runs while native-dom is private** (2026-12-08): monitor-native-dom's
   workflow can't check out a private native-dom without a token, and its public runs would
   publish native-dom builds and logs before the release. It runs locally until native-dom
   is public; then the workflow needs no token to read it.

Still open:

1. **Credential** for the push trigger and the commit status:
   - A GitHub App installed on both repositories, with Actions write on the harness and
     commit statuses write on native-dom (monitor-oxc and Vite both use an App).
   - Or a fine-grained token with the same scopes as a secret.
2. **Runner budget:** settled by [`regression-ci.md`](regression-ci.md) (2026-12-09): the
   suites run nightly rather than per push, as about 28 jobs of under 15 min, about 3-4
   runner-hours a night; pushes to `main` run only the screen.
