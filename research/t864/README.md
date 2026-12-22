# t864: CodSpeed suite rework, measurement data

Local callgrind counts (valgrind 3.22, standard callgrind) of the CodSpeed suite, release binding
md5 0fe7f0f8 on be9a13d, Node 22.24.0 unless the file name says n24 (Node 24.24.0).

- `run-cg.sh`: full callgrind run; `--dump-before` the CodSpeed hooks' start/stop gives one count per benchmark. `cg-sum.py` prints them.
- `run-fast.sh`: `--instr-atstart=no`, for a wall-time estimate of an uninstrumented valgrind run.
- `counts/orig.txt`: the old 13-benchmark suite. `new2-4`: the new suite, 3 runs (repeatability).
- `counts/slow-new.txt`, `slow-old.txt`: with a temporary slowdown (never committed) in
  Element.setAttribute (20-iteration loop, 3,367 instructions/call), Document.querySelectorAll
  (10 iterations, 1,478) and EventTarget.dispatchEvent (50 iterations, 8,973). `probeK2.txt`
  calibrates those per-call costs.
