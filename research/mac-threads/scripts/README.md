# Reproduce the Mac measurements

Use the commits and versions in [environment.json](../data/environment.json). This requires macOS, Xcode's command line tools, Node, pnpm, Corepack, Rust and Python 3. The sampler uses Darwin's libproc. Use a scratch directory outside both repositories.

1. Build the native-dom checkout at the measured revision. Install the dependencies of [monitor-native-dom](https://github.com/Dunqing/monitor-native-dom/blob/dd9e11962b8720ac57df7cebc60b7f7e56b95733/docs/harness.md) with `pnpm install --frozen-lockfile`. Use its pinned suites, setup scripts, packed install and release check. The setup scripts expect GNU `sed -i` and `grep -Z`. Supply GNU tools on PATH or use BSD `sed -i ''` and `grep --null` for those calls.
2. Set `scripts` to the absolute path to this directory, `native` to the measured native-dom checkout and `monitor` to the monitor checkout. A separate checkout of the research branch keeps scripts available when switching revisions.
3. Finish all builds and plug the machine in before measuring. Close unrelated apps. Keep the same Node executable on PATH across both repos and the suites. Start without thread or Vitest overrides.

```sh
export work=$(mktemp -d)
export NATIVE_DOM_REALWORLD_ROOT="$work/suites"
export PATH="$work:$PATH"
mkdir -p "$work/raw" "$work/data"
clang -O2 -Wall -Wextra -Werror "$scripts/observe.c" -o "$work/observe"

cd "$native"
vp install
pnpm --filter @native-dom/native-core build:native
pnpm exec vp run --filter './packages/*' --filter '!@native-dom/native-core' build

cd "$monitor"
NX_DAEMON=false pnpm bench:real:setup preact directus element-web vuetify
pnpm bench:real:install --native-dom="$native"
node "$scripts/versions.cjs" > "$work/data/environment.json"
```

The Mac run reused APFS copies of prepared Directus and Preact checkouts at the pins. The Directus install includes the harness's Vitest upgrade. Element Web and Vuetify ran setup from scratch. Verify the resolved versions after setup since some of the suite installs update lockfiles.

```sh
cd "$monitor"
for suite in preact directus element-web vuetify; do
  "$scripts/one.sh" "$suite" diag "$work/raw/$suite.diag" > "$work/raw/$suite.diag.log" 2>&1
done
caffeinate -i "$scripts/matrix.sh" "$work/raw" preact directus element-web vuetify
caffeinate -i "$scripts/followup.sh" "$work/raw"
python3 "$scripts/probes.py" "$work/data"
python3 "$scripts/summarize.py" "$work/raw" "$work/data"
```

On this machine, the last two Preact follow-up blocks and the Element Web follow-ups overlapped external jobs. `recheck.sh "$work/raw"` repeated those blocks and added a Vuetify pair. The rerun also overlapped other work. The `clean` prefix names that attempt. Use the `group` column to identify excluded rows. A sibling `.exclude` file with the reason marks a compromised run for the exporter. These exclusions apply only to the recorded session. Use `python3 "$scripts/tables.py" "$work/data"` to regenerate the primary comparison tables.

The diagnostic warmups can exit nonzero on test failures. Inspect their reports before proceeding. The drivers continue after a failing test run with a complete report, stop on missing reports, and resume at the first missing measurement. Keep scratch logs private. The exporter retains measurements, test counts, workload digests and failing test names, omitting local paths, environment dumps and test output.

## What the scripts measure

- `one.sh` selects monitor's native-dom realm comparison. `measure.mjs` runs in the monitor process and wraps the final Vitest command in `observe /usr/bin/time -l`. It uses the suite's actual Vitest entry with the same Node on every suite, skipping pnpm launcher cost. It retains the harness-generated flags and adds monitor's workload reporter to the two ordinary suites. Browser runs already have that reporter. The digest includes test names and result states. Harness wall times include sampler shutdown, so use the time files.
- `matrix.sh` runs two rounds, reversing side order within each suite. Both default and A/A have all three limits unset. Sides 1, 2 and 4 set `RAYON_NUM_THREADS`, `ROLLDOWN_WORKER_THREADS` and `TOKIO_WORKER_THREADS` to that value. The half side changes only Vitest's worker cap, rounding up for 15 workers. Cache paths are shared across sides within a suite. Browser mode uses the harness's realm benchmark flags, including `--no-cache`. The first diagnostic run populates caches before the timed matrix.
- `followup.sh` rotates four Preact variants and pairs an Element Web canvas limit against a fresh default. `generic` omits the Rolldown-specific override. `canvas` keeps Rolldown at 24, leaves Rayon alone and sets Tokio to one. This approximates limiting generic Tokio users in forks without changing the binding's Tokio size. It can also affect other generic Tokio users in the main process.
- The sampler starts a pass every 50 ms plus traversal and wakeup time. It sums simultaneous physical footprints for the process tree including helpers, then takes the maximum. This can miss a short peak. macOS footprint includes charges such as compressed memory. Summed RSS can double-count mappings. Neither is Linux PSS. `running` is the kernel's per-task runnable count during the walk, not simultaneous on-core execution. The first process is the Vitest CLI. The sampler, time and monitor are outside the tree.
- Diagnostic passes sample thread names every 20 ms plus overhead. `loads.cjs` records successful native loads and fork starts. `resolved.mjs` checks the resolved project settings. Later diagnostics also record binding versions and the fork assigned Directus's translations test. The Preact `diag-ps` pass counts `ps -M` rows when each binding loads, before all threads have necessarily started. These and `diag-cold` (distinct module cache) are excluded from timing comparisons.
- `probes.py` starts fresh processes for each installed binding. Each pauses before loading, after requiring the library, after a synchronous transform and after a tiny in-memory bundle. Canvas stops after require. Wall milliseconds cover the operation, CPU microseconds also include a 30 ms settling interval. Parent-side `ps -M`, libproc and `vmmap --summary` run while the child waits. Additional sides vary the knobs independently and put the two Tokio settings in conflict. These small probes measure startup and idle cost only.

## Reading the data

[Runs](../data/runs.csv) has one row per run, including the excluded diagnostics. [Processes](../data/processes.csv) lists every observed PID in diagnostics. Its peak counts are per column and can occur at different times. Thread CPU sums last observed cumulative user and system times per pthread, accounting for observed counter resets. Short-lived threads and the interval before exit can be missed. `rd_named_peak` counts Tokio scheduler and blocking threads together. Use the staged [probe](../data/probe.csv) to distinguish the fixed scheduler, unnamed Rayon threads and other threads. [vmmap](../data/vmmap.txt) retains aggregate stack and malloc rows.

[Raw traces](../data/traces.tar.xz) contains time output, process and thread CSV samples, addon loads, project settings and `checks.json` keyed by digest. Extract with `tar -xf traces.tar.xz` in an empty directory. For a given run, group its `.samples` by `ms`, sum `footprint` in bytes and divide the maximum by 1,048,576 to reproduce tree MiB. The run ID prefixes every related file. `extra` IDs are separate comparisons.
