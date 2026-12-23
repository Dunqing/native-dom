# t974: forks-pool slowdown between be9a13d and 18024db

Work in progress. Files:

- `probe.py`, `probe-forks-1.txt`: 48 trivial native-dom test files in Vitest 5.1.2's forks pool,
  4 workers, Node 26.15.0, sides interleaved (10 rounds after a warmup), local 4 vCPU container.
- `paired-*.json|txt`: monitor-native-dom's `bench:real:paired` (harness 76cb650), base be9a13d,
  head 18024db, A/A a second head install, 6 rounds after a warmup, local container.
- `phases.sh`, `phases-tiptap-1.txt`: rotating single runs with the harness's phase line; rounds
  r0-r2 overlapped another run and don't count. `bnc` is 18024db with the code cache turned off.
- `faults.py`, `faults-tiptap-1.txt`: the same with the run tree's CPU and page faults.
- `ci-phases-<job>.txt`: phase lines from the monitor's Benchmark jobs (tiptap 157286755150 at
  be9a13d, 158160992498 at 18024db; gitbutler 157286755437, 158160992563).
- `ci/`: the same comparison on a GitHub runner (`.github/workflows/t974-probe.yml`, this branch only).
