# t962 probe (fixes on wip/perf-2-t962, base 8aaa612 = 091d3c8 rebased on main 1950207)

`probe.rs` is t961's `zz_probe` test (append to `packages/native-core/src/layout/tests.rs`, run with
`PROBE=<cases> PROBE_OUT=<out> cargo test -p native_dom_native_core --lib zz_probe -- --ignored`).
`chromium.js` runs Chromium 159 (`*.chrome`). `k`, `m`, `p`: baseline cells whose first line
overflows a fixed-height block (`*.fix` native after the fix; m and p match Chromium exactly, k's
1px offsets also show without the fixed height, so they are text metrics). `n`, `n2`: attempts at
the review's measure-then-cached-layout scenario (no failure on b7fada1 either).

`callgrind.txt`: inclusive instructions, `time.mjs <side> table 3` (plain 1,000-row table, 9
layouts) under `valgrind --tool=callgrind /opt/node22/bin/node`, release bindings:
cg.base.2 = 8aaa612, cg.a = 420e2f6, cg.head.2 = ce8782a, cg.head3 = 816f250 (pre-amend),
cg.head5 = 48ba911.
