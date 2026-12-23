# t974: forks-pool slowdown between be9a13d and 18024db

## Finding

The cause is the code-cache loader's WebAssembly digest (f6c91c1, with 6f2c277, d8aba9d and
6c4fb25 on top). On GitHub's ubuntu-latest runners (Linux 7.0.0-1024-azure, Xeon Platinum 8573C
and EPYC 9V45/9V74), a process that keeps any `WebAssembly.Memory` runs slower afterwards. Every
forked Vitest worker loads the runtime and keeps the digest's memory, so the forks pool pays it per
test file. A Firecracker VM with Linux 6.18 (Claude Code cloud) shows none of it, which is why no
local run reproduces it.

TipTap, forks pool, Node 26.15.0, harness 76cb650 (`bench:real:raw`, native-dom only), sides
rotated, medians of 4-5 rounds after a warmup, wall s:

| Runner (run, job)           | be9a13d | 18024db | 18024db A/A | 18024db + be9a13d loader | huge pages back | fix 6d6a46d |
| --------------------------- | ------: | ------: | ----------: | -----------------------: | --------------: | ----------: |
| Xeon 8573C (51229132076, 1) |    42.4 |    50.4 |        50.1 |                     42.3 |       50.5/50.3 |             |
| Xeon 8573C (51229132076, 2) |    44.8 |    53.1 |        53.2 |                     44.6 |       53.5/53.1 |             |
| EPYC 9V45 (51235979936, 1)  |    29.7 |    34.8 |        36.3 |                     29.6 |                 |        29.4 |
| EPYC 9V45 (51235979936, 2)  |    31.2 |    37.1 |        36.9 |                     31.2 |                 |        30.9 |

"Huge pages back" is 18024db with 42e2450 and 2f40a78 reverted, then 18024db with
`MIMALLOC_ALLOW_THP=1`: no change. The phase split matches the monitor's run 51205746467: Vitest's
`import` +33% (26 -> 34-37 s summed), `env` +20%, `tests` +5%.

A bare Node process (`ci/micro.mjs`, 40 interleaved processes per mode, runs 51235056960 and
51235359220): keeping a 1.1 MB WebAssembly memory, plain or memory64, costs 13-15 ms per process,
and compiling a 1 MB script afterwards takes 16-20% longer. Compiling the module alone costs
nothing. node:zlib's CRC-32 or a JS digest over the same bytes costs 2.0-2.7 ms (with filling the
buffer) and nothing afterwards.

## Not the cause

- A per-process start or exit cost in general: 48 trivial files, forks pool, local: 2.658 s
  (be9a13d), 2.657 s (18024db), 2.655 s (A/A).
- The mimalloc huge-page change (42e2450, 2f40a78): see the table.
- A rejected code cache: forcing the cache off locally raises `env` by 12 s with `import` flat,
  not the runners' pattern.
- Freeing a closed window's trees (980d1ac and follow-ups): Vitest's `_closeBeforeExit()` skips it.

## Files

- `ci/`: the runner probe (`.github/workflows/t974-probe.yml`, push-triggered on this branch only):
  `run.sh` builds the sides as the monitor does and rotates them, `micro.mjs`/`micro.py` the bare
  process probe. Results in `ci-run1/`, `ci-run3/`, `ci-micro1/`, `ci-micro2/`.
- `ci-phases-<job>.txt`: phase lines from the monitor's Benchmark jobs (tiptap 157286755150 at
  be9a13d, 158160992498 at 18024db; gitbutler 157286755437, 158160992563).
- Local runs (4 vCPU Firecracker VM, Linux 6.18, Xeon @ 2.30GHz, no reproduction): `probe.py` with
  `probe-forks-*.txt`; `paired-*` (`bench:real:paired`, 6 rounds; tiptap head/base -1.2%, A/A
  -1.7%; gitbutler +0.5%; the vueuse half overlapped other runs and doesn't count); `phases.sh`
  with `phases-tiptap-1.txt` (rounds r0-r2 overlapped other runs; `bnc` is 18024db without a
  cache); `faults.py` with `faults-tiptap-1.txt` (wall, CPU and page faults: all sides equal).
