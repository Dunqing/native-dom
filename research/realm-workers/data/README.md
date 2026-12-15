# Data

All rows come from `scripts/table.py` over the lab's raw run files. `wall` is
`/usr/bin/time -l` real time; `tree_cpu` and `instructions_G` / `cycles_G` are the
`rwobs` totals for the whole process tree; `peak_footprint_MiB` and `peak_rss_MiB`
are the sampled tree sums of `ri_phys_footprint` and RSS (20 ms interval);
`foreign_mean` and `foreign_max` are the summed %CPU of node/python processes
outside this lab sampled every 2 s (`scripts/foreign.sh`); `leak_warnings` is
Vitest's `NATIVE_DOM_REALM_LEAK` count from the harness JSON.

- `runs-scaling.csv`: Step 0 scaling, native-dom 54d80d6f3 (control install).
  Preact and Element Web at default (15), 8, 12 and 16 workers and A/A runs
  (default repeated), rounds 1 and 2 in opposite order.
- `runs-step1.csv`: Step 1 fixed counts on Directus, n8n (shard 1/8), Vuetify
  browser mode, Preact 4/12 and Element Web 4.
- `runs-prototypes.csv`: interleaved control, `hints-in-managed` (proto-a),
  `hints-and-memory-saver` (proto-c) and A/A, two rounds.
- `runs-rule.csv`: `proto-b` (worker-count rule, commit 4b5e90430; Element Web/Directus/Vuetify
  and Preact runs used packages built from the same source on the 54d80d6f3 base). `r.ew.16` passes `--maxWorkers=16` explicitly.
- `runs-t640.csv`: n8n shard 1/8 with main at 537cb8824 (includes t640's realm
  `fetch` TypeError fix, 762597689, and 44c1d2ad8).
- `probe-summary.txt`: worker-side probe aggregates (`scripts/probe-summary.py`)
  for the Element Web 15/8-worker probe runs, the proto-a probe and Preact.
- `heap-snapshot-ew-file10.txt`, `heap-snapshot-preact-file7.txt`:
  `scripts/snapcat.py` self-size categories of forced-GC heap snapshots taken at
  file 10 (Element Web) and file 7 (Preact) of a worker.
- `vmmap-summary.txt`: selected `vmmap --summary` lines from the same snapshots.
- `cpu-phases-preact.txt`, `cpu-phases-element-web.txt`: `scripts/prof3.py`
  phase classification of `--cpu-prof` worker profiles.
- `environment.json`: machine, commits, Node/V8 and suite Vitest/Vite versions
  (`scripts/versions.cjs`).

Not included: heap snapshots (~60-150 MB each), `--cpu-prof` profiles, and the
raw `rwobs` CSVs from the lab machine (`/private/tmp/nd-realm-workers.bQ4RBv`).
The snapshot category sums and profile phase tables above are reproducible from
the scripts.
