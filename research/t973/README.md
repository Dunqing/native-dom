# t973: is "type 22 characters into an input" slower on 18024db than on 1950207?

No. Bindings: release builds, a target dir per side. Base 1950207 is md5 c7d4cbc1 (19,418,624 B), head 18024db is md5 da3ed7d6 (19,426,624 B). `min_width_plan` exists only in head.
Machine: Intel Xeon @ 2.30GHz, 4 vCPU, Node 24.24.0 (/opt/node24/bin/node).

- cg-summary.tsv: callgrind Ir of the measured call (dump before instrument_hooks_stop_benchmark). Run with `scripts/cg.sh`, interleaved head, base, head, base.
- cg-cache-summary.txt: the same with --cache-sim=yes, plus estimated cycles (Ir + 10*L1m + 100*LLm).
- wall.tsv / wall-summary.txt: `scripts/wall-all.sh 20 20000 2000`, 20 rounds of head, base and head2 (A/A, a byte copy of head) in rotated order, 20,000 timed calls per process. Analysis: `scripts/analyze-wall.py`.
- codspeed-history*.tsv: CodSpeed's value for this benchmark on main (gql.codspeed.io, run ids from the check runs' compare URLs) and the Azure region of each CodSpeed job.
- ci-logs/: job logs of CodSpeed runs 51073463413 (1950207) and 51176721408 (18024db).
